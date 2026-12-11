'use client';

import type { ReviewDto } from '@revo/shared';
import { CheckMark, ReviewStatusChip } from '~/components/revo/chips';
import { ScoreBadge, ScoreDelta } from '~/components/revo/score-badge';
import { formatRelative, shortSha } from '~/lib/format';
import { cn } from '~/lib/utils';

/**
 * Every review of the PR, newest first; selecting one opens it. The shown row
 * is a raised ink row (a raised card with an accent border in dark, like the
 * hero tile); the latest row carries a "Latest" chip, so while an earlier
 * result is shown both rows stand out.
 */
export function ReviewHistory({
  reviews,
  selectedId,
  blockersByReview,
  onSelect,
}: {
  reviews: ReviewDto[];
  selectedId: string | null;
  blockersByReview: Record<string, number>;
  onSelect: (id: string) => void;
}) {
  const now = new Date();
  return (
    <ol className="relative space-y-1">
      {/* Through the dots' centres: button pl-2 (0.5rem) + dot ml (0.625rem) + half the dot (0.4375rem). */}
      <span
        aria-hidden="true"
        className="absolute top-4 bottom-4 left-[calc(1.5625rem-0.5px)] w-px bg-border"
      />
      {reviews.map((r, i) => {
        const older = reviews.slice(i + 1).find((x) => x.status === 'done' && x.score !== null);
        const selected = r.id === selectedId;
        const soft = selected ? 'text-background/75 dark:text-ink-soft' : 'text-ink-soft';
        return (
          <li key={r.id} className="relative">
            <button
              type="button"
              onClick={() => onSelect(r.id)}
              aria-current={selected ? 'true' : undefined}
              className={cn(
                'flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl py-2.5 pr-3 pl-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                selected
                  ? 'bg-foreground text-background dark:bg-card dark:text-foreground dark:shadow-elevated dark:ring-1 dark:ring-accent-brand/50'
                  : 'hover:bg-paper-sunken',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'relative z-10 ml-[0.625rem] size-[0.875rem] shrink-0 rounded-full border-2',
                  selected ? 'border-background bg-accent-brand dark:border-card' : 'border-border bg-card',
                )}
              />
              <span className="min-w-0 flex-1 basis-32">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-mono text-xs">{shortSha(r.headSha)}</span>
                  {i === 0 ? (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-px text-xs leading-tight whitespace-nowrap',
                        selected
                          ? 'bg-background/15 text-background dark:bg-accent-brand-soft dark:text-accent-brand-ink'
                          : 'bg-accent-brand-soft text-accent-brand-ink',
                      )}
                    >
                      Latest
                    </span>
                  ) : null}
                  {r.trigger === 'manual' ? <span className={cn('text-xs', soft)}>Manual</span> : null}
                </span>
                <span className={cn('mt-1 block text-xs', soft)}>
                  {formatRelative(r.createdAt, now)}
                  {r.status === 'done' && older?.score != null && r.score !== null ? (
                    <>
                      {' · '}
                      <ScoreDelta
                        from={older.score}
                        to={r.score}
                        className={cn(selected && '[&_span]:text-background/80 dark:[&_span]:text-ink-soft')}
                      />
                    </>
                  ) : null}
                </span>
              </span>
              {r.status === 'done' ? (
                <span className="ml-auto inline-flex shrink-0 items-center gap-2">
                  {/* A failed custom check keeps the score's ring colour; this mark shows the fail (D3). */}
                  {r.passed && r.checkPassed === false ? (
                    <span aria-hidden="true" className="inline-flex">
                      <CheckMark passed={false} className={cn(selected && 'text-bad dark:text-bad-ink')} />
                    </span>
                  ) : null}
                  <ScoreBadge
                    score={r.score}
                    passed={r.passed}
                    checkPassed={r.checkPassed}
                    blockers={blockersByReview[r.id]}
                  />
                </span>
              ) : (
                <ReviewStatusChip
                  status={r.status}
                  skipReason={r.skipReason}
                  stale={r.stale}
                  className="ml-auto shrink-0"
                />
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
