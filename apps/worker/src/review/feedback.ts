import type { PrismaClient } from '@revo/db';
import {
  listReviewThreads,
  reactionFeedback,
  type AppIdentity,
  type GithubClient,
  type RepoRef,
  type ReviewThreadState,
} from '@revo/github';
import { canRequestReview, CategorySchema, isBotLogin, ruleFromFinding, type RuleSource } from '@revo/shared';

/** The PR whose GitHub feedback is read: its repo (rules are per repo) and author. */
export type FeedbackPull = { id: string; number: number; repoId: string; author: string };

export type FeedbackSyncOptions = {
  /** The App itself: threads it resolved are left for the review that fixed them. */
  app: Pick<AppIdentity, 'slug' | 'botLogin'>;
  now?: Date;
};

/** The App's own login, as REST (`<slug>[bot]`) or GraphQL (`<slug>`) writes it. */
export function isAppLogin(login: string, app: Pick<AppIdentity, 'slug' | 'botLogin'>): boolean {
  const lower = login.toLowerCase();
  return lower === app.botLogin.toLowerCase() || lower === app.slug.toLowerCase();
}

/**
 * How recent a user's repo access snapshot must be for their GitHub feedback
 * to teach a rule. The snapshot is refreshed when they use the dashboard
 * (hourly) and at sign-in; someone downgraded on GitHub who no longer opens
 * Revo keeps an old row, so an older snapshot counts as feedback only.
 */
export const FEEDBACK_ACCESS_MAX_AGE_MS = 3 * 86_400_000;

/**
 * A Revo user with write access or more on the repo, by GitHub user id, whose
 * access was checked in the last {@link FEEDBACK_ACCESS_MAX_AGE_MS} (null otherwise).
 */
async function writerOf(prisma: PrismaClient, repoId: string, githubUserId: number, now: Date) {
  const user = await prisma.user.findUnique({
    where: { githubId: BigInt(githubUserId) },
    select: {
      id: true,
      login: true,
      repoAccess: {
        where: { repoId, checkedAt: { gte: new Date(now.getTime() - FEEDBACK_ACCESS_MAX_AGE_MS) } },
        select: { permission: true },
      },
    },
  });
  const access = user?.repoAccess[0];
  return user && access && canRequestReview(access.permission) ? { id: user.id, login: user.login } : null;
}

type RuleFinding = { id: string; title: string; category: string; file: string };

/**
 * A rule learned from GitHub feedback on a finding (spec 4.6), unless the
 * finding (or another row of the same comment) already has one, or the repo
 * already has an enabled rule (or a rule of the same source) with the same
 * matcher. A writer's 👎 on a finding whose resolved thread left a disabled,
 * unedited suggestion turns that suggestion into their enabled rule, as a
 * Wrong vote in the dashboard does. Returns whether a rule was created or enabled.
 */
async function learnRule(
  prisma: PrismaClient,
  input: {
    pr: FeedbackPull;
    finding: RuleFinding;
    commentFindingIds: readonly string[];
    source: Extract<RuleSource, 'github_vote' | 'github_resolved'>;
    user: { id: string; login: string };
  },
): Promise<boolean> {
  const category = CategorySchema.safeParse(input.finding.category);
  if (!category.success) return false;
  const rule = ruleFromFinding({
    title: input.finding.title,
    category: category.data,
    file: input.finding.file,
  });
  const existing = await prisma.repoRule.findFirst({
    where: {
      repoId: input.pr.repoId,
      OR: [
        { sourceFindingId: { in: [...input.commentFindingIds] } },
        // The same matcher already in force, or already suggested from another resolved thread.
        {
          category: rule.category,
          pathGlob: rule.pathGlob,
          titleKey: rule.titleKey,
          OR: [{ enabled: true }, { source: input.source }],
        },
      ],
    },
    // An enabled rule first: a suggestion is only turned on when nothing already covers the finding.
    orderBy: [{ enabled: 'desc' }, { createdAt: 'asc' }],
    select: { id: true, enabled: true, source: true, editedAt: true, sourceFindingId: true },
  });
  if (existing) {
    const suggestion =
      input.source === 'github_vote' &&
      existing.source === 'github_resolved' &&
      !existing.enabled &&
      existing.editedAt === null &&
      existing.sourceFindingId !== null &&
      input.commentFindingIds.includes(existing.sourceFindingId);
    if (!suggestion) return false;
    await prisma.repoRule.update({
      where: { id: existing.id },
      data: {
        enabled: true,
        source: 'github_vote',
        createdByUserId: input.user.id,
        createdByLogin: input.user.login,
      },
    });
    return true;
  }
  const created = await prisma.repoRule.createMany({
    data: [
      {
        repoId: input.pr.repoId,
        ...rule,
        // A resolved thread is not proof of a false alarm: only a suggestion a maintainer turns on.
        enabled: input.source === 'github_vote',
        source: input.source,
        sourceFindingId: input.finding.id,
        sourcePullRequestId: input.pr.id,
        sourceTitle: input.finding.title,
        createdByUserId: input.user.id,
        createdByLogin: input.user.login,
      },
    ],
    skipDuplicates: true,
  });
  return created.count > 0;
}

export type FeedbackSync = {
  /** Every review thread of the PR, by the id of its first comment (Revo's inline comment). */
  threads: Map<number, ReviewThreadState>;
  /** GitHub feedback rows written or moved, and removed. */
  saved: number;
  removed: number;
  /** Rules created: enabled ones from 👎 by writers, disabled suggestions from resolved threads. */
  rules: number;
};

/**
 * Reads the 👍/👎 on Revo's inline comments and the resolved state of their
 * threads, and stores them (no webhook exists for reactions):
 *
 * - each reaction becomes one feedback row (source `github`) on the newest
 *   finding shown by that comment (a comment follows its problem across
 *   reviews), kept when it moves so its date stays; a reaction taken back is
 *   removed. A Revo user who already answered in the dashboard is counted once.
 * - a new 👎 by someone who is a Revo user with write access or more on the
 *   repo (checked recently) also teaches Revo a rule (enabled, source
 *   `github_vote`; spec 4.6). A 👎 that only moves to a newer finding row
 *   teaches nothing, so a rule a maintainer deleted stays deleted.
 * - a thread a person resolved while the finding was still open marks it
 *   `dismissed` (a later review neither carries it nor posts it again); a
 *   thread opened again clears that. A thread the App resolved itself (a fix
 *   it saw) is left for the review that marks the finding fixed, and so is a
 *   thread whose resolver GitHub does not name. When the resolver is not the
 *   PR author and is a Revo user with write access or more, a disabled rule
 *   suggestion is created (resolving is not proof of a false alarm).
 */
export async function syncPullRequestFeedback(
  prisma: PrismaClient,
  octokit: GithubClient,
  ref: RepoRef,
  pr: FeedbackPull,
  opts: FeedbackSyncOptions,
): Promise<FeedbackSync> {
  const now = opts.now ?? new Date();
  const threads = new Map((await listReviewThreads(octokit, ref, pr.number)).map((t) => [t.commentId, t]));
  const findings = await prisma.finding.findMany({
    where: { verified: true, githubCommentId: { not: null }, review: { pullRequestId: pr.id } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, githubCommentId: true, resolution: true, title: true, category: true, file: true },
  });
  // The newest finding of each comment: findings are written per review, newest first here.
  const latest = new Map<number, (typeof findings)[number]>();
  const byComment = new Map<number, string[]>();
  for (const f of findings) {
    const commentId = Number(f.githubCommentId);
    if (!latest.has(commentId)) latest.set(commentId, f);
    byComment.set(commentId, [...(byComment.get(commentId) ?? []), f.id]);
  }

  let saved = 0;
  let removed = 0;
  let rules = 0;
  for (const [commentId, finding] of latest) {
    const thread = threads.get(commentId);
    const ids = byComment.get(commentId) ?? [];
    const wanted = thread ? reactionFeedback(thread) : [];
    const existing = await prisma.feedback.findMany({
      where: { findingId: { in: ids }, source: 'github' },
      select: { id: true, githubUserId: true, outcome: true, findingId: true },
    });
    // People who answered in the dashboard on this finding: their reaction would count them twice.
    const answered = new Set(
      (
        await prisma.feedback.findMany({
          where: { findingId: finding.id, source: 'dashboard', user: { isNot: null } },
          select: { user: { select: { githubId: true } } },
        })
      ).map((r) => Number(r.user!.githubId)),
    );
    const keep = wanted.filter((w) => !answered.has(w.userId));
    const keepIds = new Set(keep.map((w) => w.userId));

    const stale = existing.filter((e) => e.githubUserId === null || !keepIds.has(Number(e.githubUserId)));
    if (stale.length > 0) {
      await prisma.feedback.deleteMany({ where: { id: { in: stale.map((e) => e.id) } } });
      removed += stale.length;
    }
    for (const w of keep) {
      const row = existing.find((e) => Number(e.githubUserId) === w.userId);
      if (row && row.findingId === finding.id && row.outcome === w.outcome) continue;
      // Only a new 👎 teaches: a reaction that follows its problem to a newer finding row
      // must not bring back a rule a maintainer deleted.
      const newWrong = w.outcome === 'wrong' && row?.outcome !== 'wrong';
      if (row) {
        await prisma.feedback.update({
          where: { id: row.id },
          data: { findingId: finding.id, outcome: w.outcome, githubLogin: w.login },
        });
      } else {
        await prisma.feedback.create({
          data: {
            findingId: finding.id,
            source: 'github',
            outcome: w.outcome,
            githubUserId: BigInt(w.userId),
            githubLogin: w.login,
          },
        });
      }
      saved++;
      if (!newWrong) continue;
      const writer = await writerOf(prisma, pr.repoId, w.userId, now);
      if (
        writer &&
        (await learnRule(prisma, {
          pr,
          finding,
          commentFindingIds: ids,
          source: 'github_vote',
          user: writer,
        }))
      )
        rules++;
    }

    const resolver = thread?.isResolved ? thread.resolvedBy : null;
    if (resolver && finding.resolution === null && !isAppLogin(resolver.login, opts.app)) {
      await prisma.finding.update({
        where: { id: finding.id },
        data: { resolution: 'dismissed', resolvedAt: now },
      });
      const person =
        resolver.login.toLowerCase() !== pr.author.toLowerCase() &&
        !isBotLogin(resolver.login) &&
        resolver.databaseId !== null;
      const writer = person ? await writerOf(prisma, pr.repoId, resolver.databaseId!, now) : null;
      if (
        writer &&
        (await learnRule(prisma, {
          pr,
          finding,
          commentFindingIds: ids,
          source: 'github_resolved',
          user: writer,
        }))
      )
        rules++;
    } else if (thread && !thread.isResolved && finding.resolution === 'dismissed') {
      await prisma.finding.update({
        where: { id: finding.id },
        data: { resolution: null, resolvedAt: null },
      });
    }
  }

  await prisma.pullRequest.update({ where: { id: pr.id }, data: { feedbackSyncedAt: now } });
  return { threads, saved, removed, rules };
}

/** How often the sweep runs, and how recently a PR's feedback must have been read to be skipped. */
export const FEEDBACK_SWEEP_EVERY_MS = 10 * 60_000;
/** PRs read per sweep; the rest wait for the next one. */
const SWEEP_BATCH = 50;
/** Closed and merged PRs are still read for this long (reactions often come after the merge). */
const CLOSED_GRACE_MS = 3 * 86_400_000;
/** PRs Revo has not reviewed for this long are left alone. */
const ACTIVE_WINDOW_MS = 30 * 86_400_000;

/**
 * PRs whose GitHub feedback is due: Revo posted inline comments, the PR was
 * reviewed in the last 30 days, is open or closed in the last 3 days, and was
 * not read in the last 10 minutes. Least recently read first.
 */
export function feedbackDue(prisma: PrismaClient, now = new Date()) {
  return prisma.pullRequest.findMany({
    where: {
      lastReviewedAt: { gte: new Date(now.getTime() - ACTIVE_WINDOW_MS) },
      OR: [{ state: 'open' }, { closedAt: { gte: new Date(now.getTime() - CLOSED_GRACE_MS) } }],
      AND: [
        {
          OR: [
            { feedbackSyncedAt: null },
            { feedbackSyncedAt: { lt: new Date(now.getTime() - FEEDBACK_SWEEP_EVERY_MS) } },
          ],
        },
      ],
      reviews: { some: { findings: { some: { posted: true } } } },
      repo: { installation: { suspendedAt: null } },
    },
    orderBy: [{ feedbackSyncedAt: { sort: 'asc', nulls: 'first' } }],
    take: SWEEP_BATCH,
    select: {
      id: true,
      number: true,
      repoId: true,
      author: true,
      repo: { select: { fullName: true, installation: { select: { githubId: true } } } },
    },
  });
}
