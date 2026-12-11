import 'server-only';
import { computeScore } from '@revo/review';
import { CategorySchema, DEFAULT_THRESHOLD } from '@revo/shared';
import type { HiddenByRulesDto, ReviewDetailDto } from '~/types/review';
import { prisma } from '../../config/prisma';
import { notFound } from '../../http/errors';
import { presentCheckResult } from '../../presenters/check.presenter';
import { presentFinding } from '../../presenters/finding.presenter';
import { presentReview } from '../../presenters/review.presenter';

const FEEDBACK_INCLUDE = { user: { select: { login: true, avatarUrl: true } } } as const;

export const reviewsService = {
  /** One review with its confirmed and rejected findings, the user's feedback and the breakdown. */
  async detail(id: string, repoIds: string[], userId: string): Promise<ReviewDetailDto> {
    const review = await prisma.review.findUnique({
      where: { id },
      include: {
        repo: { select: { settings: { select: { threshold: true } } } },
        findings: {
          orderBy: { index: 'asc' },
          include: {
            feedbacks: { include: FEEDBACK_INCLUDE },
            suppressedByRule: { select: { id: true, text: true } },
          },
        },
        checkResults: { include: { check: { select: { position: true } } } },
      },
    });
    if (!review || !repoIds.includes(review.repoId)) throw notFound('Review');

    const previous = await prisma.review.findFirst({
      where: {
        pullRequestId: review.pullRequestId,
        createdAt: { lt: review.createdAt },
        status: 'done',
      },
      orderBy: { createdAt: 'desc' },
      select: { score: true },
    });

    const fixed = await prisma.finding.findMany({
      where: {
        resolution: 'fixed',
        resolvedSha: review.headSha,
        review: { pullRequestId: review.pullRequestId },
      },
      orderBy: [{ severity: 'asc' }, { index: 'asc' }],
      select: {
        id: true,
        reviewId: true,
        category: true,
        severity: true,
        file: true,
        lineStart: true,
        lineEnd: true,
        title: true,
      },
    });

    const findings = review.findings.filter((f) => f.verified);
    const rejected = review.findings.filter((f) => !f.verified);
    const threshold = review.repo.settings?.threshold ?? DEFAULT_THRESHOLD;
    return {
      review: presentReview(review),
      threshold,
      previousScore: previous?.score ?? null,
      breakdown: computeScore(findings, threshold).breakdown,
      findings: findings.map((f) => presentFinding(f, userId)),
      rejected: rejected.map((f) => presentFinding(f, userId)),
      fixed: fixed.map((f) => ({ ...f, category: CategorySchema.catch('bug').parse(f.category) })),
      checks: [...review.checkResults].sort(byCheckOrder).map(presentCheckResult),
      hiddenByRules: hiddenByRules(rejected),
    };
  },
};

type CheckResultRow = { name: string; check: { position: number } | null };

/** The repo's check order; results of deleted checks last, by name. */
function byCheckOrder(a: CheckResultRow, b: CheckResultRow): number {
  const pa = a.check?.position ?? Number.MAX_SAFE_INTEGER;
  const pb = b.check?.position ?? Number.MAX_SAFE_INTEGER;
  return pa - pb || a.name.localeCompare(b.name);
}

/** Rejected findings per learned rule, most findings first. */
function hiddenByRules(
  rejected: readonly { suppressedByRule?: { id: string; text: string } | null }[],
): HiddenByRulesDto {
  const rules = new Map<string, { id: string; text: string; count: number }>();
  for (const f of rejected) {
    const rule = f.suppressedByRule;
    if (!rule) continue;
    const entry = rules.get(rule.id) ?? { id: rule.id, text: rule.text, count: 0 };
    entry.count++;
    rules.set(rule.id, entry);
  }
  const list = [...rules.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));
  return { count: list.reduce((sum, r) => sum + r.count, 0), rules: list };
}
