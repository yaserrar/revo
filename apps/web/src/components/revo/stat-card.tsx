import type { ReactNode } from 'react';
import { cn } from '~/lib/utils';

/**
 * Bento tile: a sentence-case label, big serif figure, an optional delta, and
 * a slot for a sparkline, meter or note. Size it with grid spans from the page.
 * The `emphasis` tile is ink on paper in light and a raised card in dark.
 */
export function StatCard({
  label,
  definition,
  value,
  unit,
  unitSize = 'small',
  delta,
  icon,
  footnote,
  children,
  emphasis = false,
  className,
}: {
  /** States its window: "Average score · 7 days". */
  label: string;
  /** The metric's definition (`METRICS[key].definition`), shown as the label's tooltip. */
  definition?: string;
  value: ReactNode;
  /** Suffix after the number (e.g. "/ 100", "%"). */
  unit?: string;
  /** `full` sets the unit at the number's size ("89%"); `small` is the mono suffix ("/ 100"). */
  unitSize?: 'small' | 'full';
  delta?: ReactNode;
  icon?: ReactNode;
  footnote?: ReactNode;
  children?: ReactNode;
  /** Ink-filled variant for the one tile that leads the grid. */
  emphasis?: boolean;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'group relative flex min-w-0 flex-col overflow-hidden rounded-3xl border p-5 sm:p-6',
        emphasis
          ? 'border-transparent bg-foreground text-background dark:border-accent-brand/50 dark:bg-card dark:text-foreground dark:shadow-elevated'
          : 'border-border bg-card text-card-foreground shadow-card',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        {/* The label may wrap (it names its window); the icon gives way on phones. */}
        <h3
          className={cn(
            'min-w-0 text-[13px] leading-snug font-medium text-ink-soft',
            emphasis && 'text-background/75 dark:text-ink-soft',
          )}
          title={definition}
        >
          {label}
        </h3>
        {icon ? (
          <span
            className={cn(
              'icon-crisp text-muted-foreground max-sm:hidden',
              emphasis && 'text-background/70 dark:text-muted-foreground',
            )}
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div className="mt-6 flex items-baseline gap-2">
        <span
          className={cn(
            'display tabular leading-[0.9]',
            emphasis ? 'text-7xl sm:text-[7.5rem]' : 'text-6xl sm:text-[4.25rem]',
          )}
        >
          {value}
          {unitSize === 'full' ? unit : null}
        </span>
        {unit && unitSize === 'small' ? (
          <span
            className={cn(
              'font-mono text-sm text-muted-foreground',
              emphasis && 'text-background/70 dark:text-muted-foreground',
            )}
          >
            {unit}
          </span>
        ) : null}
      </div>
      {delta ? <div className="mt-2">{delta}</div> : null}
      {children ? <div className="mt-auto pt-5">{children}</div> : null}
      {footnote ? (
        <p
          className={cn(
            'mt-4 border-t pt-3 font-mono text-xs text-muted-foreground',
            emphasis
              ? 'border-background/15 text-background/70 dark:border-border dark:text-muted-foreground'
              : 'border-border',
          )}
        >
          {footnote}
        </p>
      ) : null}
    </section>
  );
}

/**
 * "+4 vs last week" with an arrow, toned by whether up is good. `format`
 * writes the size of the change (money: `formatMoney`); the sign stays here.
 */
export function Delta({
  value,
  suffix = '',
  caption,
  upIsGood = true,
  format = String,
  className,
}: {
  value: number;
  suffix?: string;
  caption?: string;
  upIsGood?: boolean;
  format?: (abs: number) => string;
  className?: string;
}) {
  const good = value === 0 ? null : value > 0 === upIsGood;
  return (
    <span className={cn('inline-flex flex-wrap items-baseline gap-x-1.5 font-mono text-xs', className)}>
      <span
        className={cn(
          'whitespace-nowrap',
          good === null ? 'text-muted-foreground' : good ? 'text-good-ink' : 'text-bad-ink',
        )}
      >
        {value > 0 ? '↑' : value < 0 ? '↓' : '→'} {value > 0 ? '+' : value < 0 ? '−' : ''}
        {format(Math.abs(value))}
        {suffix}
      </span>
      {caption ? <span className="text-muted-foreground">{caption}</span> : null}
    </span>
  );
}

/**
 * Thin meter. `kind="budget"` turns warn from 80% and bad at 100% (spend
 * against a limit); `kind="rate"` stays in the accent (a ratio like precision).
 */
export function Meter({
  value,
  max,
  label,
  kind = 'rate',
  className,
}: {
  value: number;
  max: number;
  label: string;
  kind?: 'rate' | 'budget';
  className?: string;
}) {
  const ratio = max > 0 ? Math.min(1, value / max) : 1;
  const tone =
    kind === 'rate'
      ? 'bg-accent-brand'
      : ratio >= 1
        ? 'bg-bad'
        : ratio >= 0.8
          ? 'bg-warn'
          : 'bg-accent-brand';
  return (
    <div className={cn('space-y-2', className)}>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn('h-full rounded-full transition-[width] duration-700 ease-out', tone)}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
    </div>
  );
}
