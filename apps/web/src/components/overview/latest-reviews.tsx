import { CloseCircle } from 'iconsax-react';
import Link from 'next/link';
import { splitFullName, type InsightRange } from '@revo/shared';
import { repoPageHref } from '~/components/repo-page/repo-href';
import { ReviewStatusChip } from '~/components/revo/chips';
import { ScoreBadge, ScoreDelta } from '~/components/revo/score-badge';
import { UserAvatar } from '~/components/shared/user-avatar';
import { formatMoney, formatRelative } from '~/lib/format';
import type { ReviewFeedItemDto } from '~/types/overview';

/** The score passed but an error-mode custom check failed the GitHub check (spec D3): red text, not a red ring. */
function CustomCheckFailed() {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap text-bad-ink">
      <CloseCircle className="size-4" aria-hidden="true" />
      Check failed · custom check
    </span>
  );
}

/**
 * The most recently reviewed PRs, one row per PR: its latest score (red when
 * the GitHub check failed) with the change since its previous review, repo,
 * commit, status, cost and time. The title link covers the row and opens the
 * PR without pinning a review: the row is its latest review, and the PR page
 * keeps the previous result on screen while that one is queued, running or
 * stalled (spec F9). The repo name is its own link to the repo page, keeping
 * the overview's window.
 */
export function LatestReviews({
  items,
  now,
  range,
}: {
  items: ReviewFeedItemDto[];
  now: Date;
  range: InsightRange;
}) {
  return (
    <ol className="divide-y divide-border">
      {items.map((r) => {
        const done = r.status === 'done';
        return (
          <li
            key={r.id}
            className="relative grid grid-cols-[3.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 px-5 py-3.5 transition-colors hover:bg-paper-sunken has-[[data-row-link]:focus-visible]:bg-paper-sunken sm:grid-cols-[4.25rem_minmax(0,1fr)_auto_auto] sm:gap-x-5 sm:px-6"
          >
            <ScoreBadge
              score={done ? r.score : null}
              passed={done ? r.passed : null}
              checkPassed={done ? r.checkPassed : null}
            />
            <div className="min-w-0">
              <Link
                href={`/prs/${r.pullRequestId}`}
                data-row-link
                className="block text-[15px] font-medium outline-none after:absolute after:inset-0 after:content-[''] hover:underline hover:decoration-border hover:underline-offset-4 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset max-sm:line-clamp-2 sm:truncate"
              >
                {r.prTitle}
              </Link>
              {/* Wraps on phones instead of cutting the commit and author off. */}
              <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-muted-foreground">
                <UserAvatar login={r.author} src={r.authorAvatarUrl} size="sm" className="size-4" />
                <Link
                  href={repoPageHref(r.repoId, { range })}
                  className="hit-area relative z-10 rounded-sm text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {splitFullName(r.repoFullName).name}
                </Link>
                <span>#{r.prNumber}</span>
                <span className="min-w-0 truncate">{r.author}</span>
                <span title={`Commit ${r.headSha}`}>{r.headSha.slice(0, 7)}</span>
                <time dateTime={r.createdAt} className="whitespace-nowrap sm:hidden">
                  {formatRelative(r.createdAt, now)}
                </time>
              </p>
            </div>
            <div className="col-start-2 flex flex-wrap items-center gap-x-3 gap-y-1 sm:col-start-auto sm:flex-nowrap sm:justify-end">
              {!done ? (
                <ReviewStatusChip status={r.status} skipReason={r.skipReason} stale={r.stale} />
              ) : null}
              {done && r.passed === true && r.checkPassed === false ? <CustomCheckFailed /> : null}
              {done && r.score !== null && r.previousScore !== null ? (
                <ScoreDelta from={r.previousScore} to={r.score} className="sm:w-24 sm:justify-end" />
              ) : null}
              {done ? (
                <span className="tabular font-mono text-xs text-muted-foreground sm:w-16 sm:text-right">
                  {formatMoney(r.costUsd)}
                </span>
              ) : null}
            </div>
            <time
              dateTime={r.createdAt}
              className="hidden text-right font-mono text-xs whitespace-nowrap text-muted-foreground sm:block sm:w-28"
            >
              {formatRelative(r.createdAt, now)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}
