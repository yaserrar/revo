import { modelName, SKIP_REASON_LABELS, type ReviewDto } from '@revo/shared';
import { formatDateTime, formatDuration, formatMoney, formatTokens, shortSha } from '~/lib/format';
import { paidBy } from './paid-by';

/** Why a run has nothing to show, or null when it ran (spec F9: no grid of zeros). */
export function emptyRunText(review: ReviewDto): string | null {
  const ran =
    review.inputTokens + review.outputTokens + review.cachedTokens + review.cacheWriteTokens > 0 ||
    review.costUsd > 0 ||
    review.durationMs !== null;
  if (ran) return null;
  switch (review.status) {
    case 'skipped':
      return review.skipReason
        ? `No run details: this review was skipped (${SKIP_REASON_LABELS[review.skipReason].toLowerCase()}).`
        : 'No run details: this review was skipped.';
    case 'queued':
    case 'running':
      return 'No run details: this review has not run yet.';
    case 'failed':
      return 'No run details: this review stopped before the model answered.';
    case 'done':
      return null;
  }
}

/**
 * Spec 11.4 "Run details": model, tokens, cost, duration, files. "Tokens in"
 * is the whole prompt: plain input plus what was written to and read from the
 * prompt cache (each billed at its own rate), so it reconciles with the cost.
 */
export function RunDetails({ review }: { review: ReviewDto }) {
  const empty = emptyRunText(review);
  if (empty) return <p className="text-sm text-ink-soft">{empty}</p>;

  const promptTokens = review.inputTokens + review.cacheWriteTokens + review.cachedTokens;
  const rows: { label: string; value: string; title?: string; wide?: boolean }[] = [
    { label: 'Model', value: modelName(review.model), wide: true },
    { label: 'Paid by', value: paidBy(review), wide: true },
    { label: 'Commit', value: shortSha(review.headSha) },
    { label: 'Trigger', value: review.trigger === 'manual' ? 'Review again' : 'Automatic' },
    { label: 'Tokens in', value: formatTokens(promptTokens) },
    { label: 'Tokens out', value: formatTokens(review.outputTokens) },
    { label: 'Cache write', value: formatTokens(review.cacheWriteTokens) },
    { label: 'Cache read', value: formatTokens(review.cachedTokens) },
    { label: 'Cost', value: formatMoney(review.costUsd), title: `$${review.costUsd.toFixed(6)}` },
    { label: 'Duration', value: review.durationMs === null ? '—' : formatDuration(review.durationMs) },
    { label: 'Files reviewed', value: String(review.filesReviewed) },
    { label: 'Files skipped', value: String(review.filesSkipped) },
    { label: 'Started', value: formatDateTime(review.createdAt), wide: true },
  ];
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        {rows.map((row) => (
          <div key={row.label} className={row.wide ? 'col-span-2 min-w-0' : 'min-w-0'}>
            <dt className="text-xs text-ink-soft">{row.label}</dt>
            <dd className="tabular mt-1 truncate font-mono text-[13px] text-foreground" title={row.title}>
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      {review.notes.length > 0 ? (
        <ul className="space-y-1.5">
          {review.notes.map((n) => (
            <li key={n} className="rounded-xl bg-warn-soft px-3 py-2 text-xs text-warn-ink">
              {n}
            </li>
          ))}
        </ul>
      ) : null}
      {review.skippedFiles.length > 0 ? (
        <details className="group">
          <summary className="cursor-pointer rounded-md py-1 text-sm text-ink-soft outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Skipped files ({review.skippedFiles.length})
          </summary>
          <ul className="mt-2 space-y-1">
            {review.skippedFiles.map((f) => (
              <li key={f} className="truncate font-mono text-xs text-ink-soft" title={f}>
                {f}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
