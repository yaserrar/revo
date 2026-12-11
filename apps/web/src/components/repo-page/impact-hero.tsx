import Link from 'next/link';
import type { ReactNode } from 'react';
import { METRICS, RANGE_LABELS, type ImpactKind, type InsightRange } from '@revo/shared';
import type { ImpactNumbers } from '@revo/db/insights';
import { formatInt } from '~/lib/format';
import { cn } from '~/lib/utils';
import { fixRateText, IMPACT_FOOTNOTE, noReviewsText } from './insight-text';

type Part = { kind: ImpactKind | 'raised'; value: number; word: string };

const linkClass =
  'group/count inline-flex items-baseline gap-2 rounded-md outline-none hit-area focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-foreground dark:focus-visible:ring-offset-card';

/**
 * Revo impact (spec 4.1) as an equation in the score's style:
 * "48 raised · 31 fixed · 9 dismissed · 8 open", then "65% fixed · 31 of 48"
 * and what the words mean (a 2 × 2 grid without the dots on phones, so no
 * line starts with a dot). Each count links to its list on Review quality:
 * `href` gives a full URL (Summary, through the router) or `#fixed` (on the
 * Review quality tab itself, a plain in-page link).
 */
export function ImpactHero({
  impact,
  range,
  prsReviewed,
  href,
  id,
  className,
}: {
  impact: ImpactNumbers;
  range: InsightRange;
  prsReviewed: number;
  href: (kind: ImpactKind | 'raised') => string;
  id?: string;
  className?: string;
}) {
  const parts: Part[] = [
    { kind: 'raised', value: impact.found, word: 'raised' },
    { kind: 'fixed', value: impact.fixed, word: 'fixed' },
    { kind: 'dismissed', value: impact.dismissed, word: 'dismissed' },
    { kind: 'open', value: impact.open, word: 'open' },
  ];
  const rate = fixRateText(impact);
  return (
    <section
      id={id}
      aria-labelledby="impact-title"
      className={cn(
        'scroll-mt-28 rounded-3xl border border-transparent bg-foreground p-5 text-background sm:p-6 dark:border-accent-brand/50 dark:bg-card dark:text-foreground dark:shadow-elevated',
        className,
      )}
    >
      <h3
        id="impact-title"
        className="text-[13px] leading-snug font-medium text-background/75 dark:text-ink-soft"
        title={METRICS.fixRate.definition}
      >
        Revo impact · {RANGE_LABELS[range]}
      </h3>
      {prsReviewed === 0 ? (
        <p className="mt-6 max-w-xl text-base text-background/85 dark:text-ink-soft">
          {noReviewsText(range)}
        </p>
      ) : (
        <>
          <p className="mt-6 grid grid-cols-2 items-baseline gap-x-4 gap-y-3 sm:flex sm:flex-wrap">
            {parts.map((p, i) => (
              <span key={p.kind} className="inline-flex items-baseline gap-x-4">
                {i > 0 ? (
                  <span
                    aria-hidden="true"
                    className="display text-4xl text-background/45 max-sm:hidden dark:text-muted-foreground"
                  >
                    ·
                  </span>
                ) : null}
                <CountLink href={href(p.kind)} className={linkClass}>
                  <span className="display tabular text-6xl leading-[0.9] sm:text-7xl">
                    {formatInt(p.value)}
                  </span>{' '}
                  <span className="text-sm font-medium text-background/80 underline-offset-4 group-hover/count:underline dark:text-ink-soft">
                    {p.word}
                  </span>
                </CountLink>
              </span>
            ))}
          </p>
          <p className="mt-4 font-mono text-sm text-background dark:text-foreground">
            {rate ?? `No problems raised in the last ${RANGE_LABELS[range]}`}
          </p>
        </>
      )}
      <p className="mt-4 max-w-3xl border-t border-background/15 pt-3 text-xs leading-relaxed text-background/75 dark:border-border dark:text-muted-foreground">
        {IMPACT_FOOTNOTE}
      </p>
    </section>
  );
}

/** An in-page `#` link stays a plain anchor (it fires `hashchange`); others go through the router. */
function CountLink({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  if (href.startsWith('#'))
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}
