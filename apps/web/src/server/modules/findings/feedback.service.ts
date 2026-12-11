import 'server-only';
import type { Prisma } from '@revo/db';
import {
  canEditRepoSettings,
  canRequestReview,
  CategorySchema,
  ruleFromFinding,
  type FeedbackBody,
  type RepoPermission,
} from '@revo/shared';
import type { FindingFeedbackDto } from '~/types/review';
import { prisma } from '../../config/prisma';
import { notFound, unprocessable } from '../../http/errors';
import { feedbackCounts, feedbackFrom, presentFeedback } from '../../presenters/finding.presenter';
import { presentOneRule } from '../rules/rules.service';

type Voter = { id: string; login: string };
type Tx = Prisma.TransactionClient;
type VotedFinding = Awaited<ReturnType<typeof findAccessibleFinding>>;

/** The finding, if the user can access its repo (spec 14: feedback only with access). */
async function findAccessibleFinding(findingId: string, repoIds: string[]) {
  const finding = await prisma.finding.findUnique({
    where: { id: findingId },
    select: {
      id: true,
      verified: true,
      title: true,
      category: true,
      file: true,
      review: { select: { repoId: true, pullRequestId: true } },
    },
  });
  if (!finding || !repoIds.includes(finding.review.repoId)) throw notFound('Finding');
  return finding;
}

/**
 * Who is voting and their role on the finding's repo. The caller already
 * checked access with `access.repoIds()` (which refreshes the snapshot), so the
 * stored row is current; a missing row counts as read.
 */
async function voterOn(userId: string, repoId: string): Promise<Voter & { permission: RepoPermission }> {
  const [user, access] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, login: true } }),
    prisma.repoAccess.findUnique({
      where: { userId_repoId: { userId, repoId } },
      select: { permission: true },
    }),
  ]);
  return { ...user, permission: access?.permission ?? 'read' };
}

async function feedbackState(findingId: string, userId: string) {
  const rows = await prisma.feedback.findMany({
    where: { findingId },
    include: { user: { select: { login: true, avatarUrl: true } } },
  });
  const mine = rows.find((r) => r.userId === userId);
  return {
    findingId,
    myFeedback: mine ? presentFeedback(mine) : null,
    feedbackCounts: feedbackCounts(rows),
    feedbackFrom: feedbackFrom(rows),
  };
}

/**
 * Taking back a Wrong vote deletes the rule it made, unless a person edited it
 * since (`editedAt`; `updatedAt` moves on every review that applies it).
 */
async function deleteVoteRule(tx: Tx, finding: VotedFinding, userId: string) {
  await tx.repoRule.deleteMany({
    where: {
      repoId: finding.review.repoId,
      sourceFindingId: finding.id,
      source: 'vote',
      editedAt: null,
      createdByUserId: userId,
    },
  });
}

/**
 * A writer's new Wrong vote becomes an enabled rule (one per finding). A note
 * saved on that vote later refreshes the text of the voter's own unedited
 * rule, but never brings back a rule they took back with Undo. A disabled
 * suggestion from a resolved thread is turned into this vote's rule. Rules a
 * person edited, or learned from someone else, stay as they are.
 */
async function upsertVoteRule(
  tx: Tx,
  finding: VotedFinding,
  voter: Voter,
  note: string | null,
  newVote: boolean,
) {
  const repoId = finding.review.repoId;
  if (!newVote) {
    const existing = await tx.repoRule.findUnique({
      where: { repoId_sourceFindingId: { repoId, sourceFindingId: finding.id } },
      select: { id: true },
    });
    if (!existing) return null;
  }
  const learned = ruleFromFinding({
    title: finding.title,
    category: CategorySchema.catch('bug').parse(finding.category),
    file: finding.file,
    note,
  });
  const rule = await tx.repoRule.upsert({
    where: { repoId_sourceFindingId: { repoId, sourceFindingId: finding.id } },
    create: {
      repoId,
      ...learned,
      note,
      source: 'vote',
      sourceFindingId: finding.id,
      sourcePullRequestId: finding.review.pullRequestId,
      sourceTitle: finding.title,
      createdByUserId: voter.id,
      createdByLogin: voter.login,
    },
    update: {},
  });
  if (rule.editedAt !== null) return rule.id;
  const ownVote = rule.source === 'vote' && rule.createdByUserId === voter.id;
  const suggestion = rule.source === 'github_resolved' && !rule.enabled;
  if ((ownVote && (rule.text !== learned.text || rule.note !== note)) || suggestion) {
    await tx.repoRule.update({
      where: { id: rule.id },
      data: {
        text: learned.text,
        note,
        enabled: true,
        source: 'vote',
        createdByUserId: voter.id,
        createdByLogin: voter.login,
      },
    });
  }
  return rule.id;
}

export const feedbackService = {
  /**
   * Sets (or changes) the user's "Useful" / "Wrong" on a confirmed finding. A
   * Wrong vote from Write or more creates a learned rule in the same
   * transaction; read and triage votes count as feedback only.
   */
  async set(
    findingId: string,
    repoIds: string[],
    userId: string,
    body: FeedbackBody,
  ): Promise<FindingFeedbackDto> {
    const finding = await findAccessibleFinding(findingId, repoIds);
    if (!finding.verified) throw unprocessable('Feedback applies to confirmed findings only.');
    const { permission, ...voter } = await voterOn(userId, finding.review.repoId);
    const note = body.note ? body.note : null;
    const makesRule = body.outcome === 'wrong' && canRequestReview(permission);
    const ruleId = await prisma.$transaction(async (tx) => {
      const before = await tx.feedback.findUnique({
        where: { findingId_userId: { findingId, userId: voter.id } },
        select: { outcome: true },
      });
      await tx.feedback.upsert({
        where: { findingId_userId: { findingId, userId: voter.id } },
        create: { findingId, userId: voter.id, outcome: body.outcome, note },
        update: { outcome: body.outcome, note },
      });
      if (body.outcome === 'useful') await deleteVoteRule(tx, finding, voter.id);
      return makesRule ? upsertVoteRule(tx, finding, voter, note, before?.outcome !== 'wrong') : null;
    });
    return {
      ...(await feedbackState(findingId, voter.id)),
      rule: ruleId ? await presentOneRule(ruleId, finding.review.repoId) : null,
      ruleSkippedReason: body.outcome === 'wrong' && !makesRule ? 'permission' : null,
      canEditRule: canEditRepoSettings(permission),
    };
  },

  /** Removes the user's feedback (undo) and the unedited rule their Wrong vote made. */
  async clear(findingId: string, repoIds: string[], userId: string): Promise<FindingFeedbackDto> {
    const finding = await findAccessibleFinding(findingId, repoIds);
    const { permission, ...voter } = await voterOn(userId, finding.review.repoId);
    await prisma.$transaction(async (tx) => {
      await tx.feedback.deleteMany({ where: { findingId, userId: voter.id } });
      await deleteVoteRule(tx, finding, voter.id);
    });
    return {
      ...(await feedbackState(findingId, voter.id)),
      rule: null,
      ruleSkippedReason: null,
      canEditRule: canEditRepoSettings(permission),
    };
  },
};
