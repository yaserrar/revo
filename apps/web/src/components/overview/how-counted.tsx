import { METRICS, type MetricKey } from '@revo/shared';
import { cn } from '~/lib/utils';

export type CountedRow = { label: string; unit?: string; definition: string };

/** The glossary rows (spec D2) a page uses, plus page-specific ones. */
export function metricRows(keys: readonly MetricKey[]): CountedRow[] {
  return keys.map((k) => METRICS[k]);
}

/**
 * "How these are counted": a closed `<details>` at the bottom of Overview and
 * Trends listing the definition of every number on the page (spec F5).
 */
export function HowCounted({
  rows,
  note,
  className,
}: {
  rows: CountedRow[];
  /** One line about the window ("Days are UTC …"). */
  note?: string;
  className?: string;
}) {
  return (
    <details className={cn('group rounded-3xl border border-border bg-card px-5 py-4 sm:px-6', className)}>
      <summary className="hit-area cursor-pointer rounded-sm text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card">
        How these are counted
      </summary>
      <dl className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.label} className="min-w-0">
            <dt className="text-[13px] font-medium text-foreground">
              {r.label}
              {r.unit ? <span className="ml-2 font-mono text-xs text-muted-foreground">{r.unit}</span> : null}
            </dt>
            <dd className="mt-1 text-[13px] leading-relaxed text-ink-soft">{r.definition}</dd>
          </div>
        ))}
      </dl>
      {note ? <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">{note}</p> : null}
    </details>
  );
}
