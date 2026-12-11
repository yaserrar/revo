'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '~/lib/utils';

export type ChartColumn = {
  key: string;
  label: string;
  /** Say the column label before its value in the live line ("storefront 84"). */
  named?: boolean;
};

/** The chart's data as text: a visually hidden table, one row per data point (same order as the chart). */
export type ChartTable = {
  caption: string;
  columns: ChartColumn[];
  rows: Record<string, string>[];
};

/** "Tue Dec 9 · 80.7 · 3 reviews": one table row as the live region reads it. */
export function rowText(table: ChartTable, index: number): string {
  const row = table.rows[index];
  if (!row) return '';
  return table.columns
    .map((c) => (c.named ? `${c.label} ${row[c.key] ?? ''}` : (row[c.key] ?? '')))
    .filter((part) => part !== '')
    .join(' · ');
}

/**
 * Accessible frame around a chart (spec F1). One tab stop per chart: a
 * focusable group named `label` and described by the visible `summary`;
 * everything focusable inside the chart is taken out of the tab order. With
 * the group focused, ArrowLeft/ArrowRight (Home/End) move over the points,
 * the chart shows that point's tooltip (`children` receives the active index)
 * and a polite live region reads it; Escape clears it. `table` is the same
 * data as a visually hidden table.
 */
export function ChartFrame({
  label,
  summary,
  table,
  height,
  legend,
  className,
  summaryClassName,
  children,
}: {
  label: string;
  summary: ReactNode;
  table: ChartTable;
  /** Height of the chart area in px. */
  height: number;
  /** Shown under the chart, outside the tab stop (legend links stay tabbable). */
  legend?: ReactNode;
  className?: string;
  /** Text colour of the summary on a dark tile. */
  summaryClassName?: string;
  children: (activeIndex: number | null) => ReactNode;
}) {
  const [active, setActive] = useState<number | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const summaryId = useId();
  const count = table.rows.length;

  // Recharts marks its surface and points focusable; keep them out of the tab order.
  // Its z-index layers are React portal containers: React's focus listeners on them
  // make Chrome stop Tab on those <g>s even without a tabindex attribute.
  useEffect(() => {
    const root = surface.current;
    if (!root) return;
    const neutralise = () => {
      for (const el of root.querySelectorAll('[tabindex], g[class*="recharts-zIndex-layer"]')) {
        if (el.getAttribute('tabindex') !== '-1') el.setAttribute('tabindex', '-1');
      }
    };
    neutralise();
    const observer = new MutationObserver(neutralise);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['tabindex'],
    });
    return () => observer.disconnect();
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (count === 0) return;
    const last = count - 1;
    const moves: Record<string, () => number | null> = {
      ArrowRight: () => (active === null ? 0 : Math.min(last, active + 1)),
      ArrowLeft: () => (active === null ? last : Math.max(0, active - 1)),
      Home: () => 0,
      End: () => last,
    };
    const move = moves[e.key];
    if (move) {
      e.preventDefault();
      setActive(move());
    } else if (e.key === 'Escape' && active !== null) {
      e.preventDefault();
      setActive(null);
    }
  };

  return (
    <figure className={cn('min-w-0', className)}>
      <div
        ref={surface}
        tabIndex={0}
        role="group"
        aria-label={label}
        aria-describedby={summaryId}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setActive(null);
        }}
        className="rounded-xl"
        style={{ height }}
      >
        {children(active)}
      </div>
      {legend ? <div className="mt-4">{legend}</div> : null}
      <p id={summaryId} className={cn('mt-3 text-[13px] text-ink-soft', summaryClassName)}>
        {summary}
      </p>
      <p className="sr-only" aria-live="polite">
        {active === null ? '' : rowText(table, active)}
      </p>
      {/* sr-only on the wrapper: a table box does not clip itself to 1 px. */}
      <div className="sr-only">
        <table>
          <caption>{table.caption}</caption>
          <thead>
            <tr>
              {table.columns.map((c) => (
                <th key={c.key} scope="col">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, i) => (
              <tr key={i}>
                {table.columns.map((c) => (
                  <td key={c.key}>{row[c.key] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
