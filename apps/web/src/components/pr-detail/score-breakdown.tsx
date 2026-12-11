import { MINOR_POINTS_CAP, SEVERITY_LABELS, type ScoreBreakdownRow } from '@revo/shared';
import { SeverityChip } from '~/components/revo/chips';
import { SEVERITY_CLASSES } from '~/components/revo/tone';
import { cn } from '~/lib/utils';

const PLURAL = { blocker: 'blockers', major: 'majors', minor: 'minors' } as const;

const countText = (r: ScoreBreakdownRow) => `${r.count} ${r.count === 1 ? r.severity : PLURAL[r.severity]}`;

/**
 * The explainable score as one equation row (100 − 30 − 8 = 62), each lost
 * term a severity chip with its count, and the PR comment's table folded away
 * (spec 10, F16), so the first finding stays near the top of the page.
 */
export function ScoreBreakdown({ rows, score }: { rows: ScoreBreakdownRow[]; score: number }) {
  const lost = rows.filter((r) => r.points !== 0);
  const capped = rows.some((r) => r.severity === 'minor' && r.points !== 0 && r.count * 4 > -r.points);
  return (
    <div className="space-y-4">
      <p className="flex flex-wrap items-center gap-x-2.5 gap-y-3">
        <span className="sr-only">
          {`100 ${lost.map((r) => `minus ${-r.points} for ${countText(r)}`).join(' ')} equals ${score}`}
        </span>
        <Term value="100" />
        {lost.map((r) => (
          <span key={r.severity} className="contents" aria-hidden="true">
            <Operator>−</Operator>
            <span
              className={cn(
                'inline-flex items-center gap-2 rounded-full border px-3 py-1.5',
                SEVERITY_CLASSES[r.severity].soft,
                SEVERITY_CLASSES[r.severity].border,
              )}
            >
              <span className={cn('text-xs font-medium', SEVERITY_CLASSES[r.severity].ink)}>
                {countText(r)}
              </span>
              <span className={cn('display tabular text-2xl leading-none', SEVERITY_CLASSES[r.severity].ink)}>
                {-r.points}
              </span>
            </span>
          </span>
        ))}
        <Operator>=</Operator>
        <Term value={String(score)} strong />
      </p>
      <details className="group">
        <summary className="hit-area w-fit cursor-pointer rounded-md py-1 text-sm text-ink-soft outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <span className="group-open:hidden">Show the table</span>
          <span className="hidden group-open:inline">Hide the table</span>
        </summary>
        <table className="mt-3 w-full text-sm">
          <caption className="sr-only">Score breakdown</caption>
          <thead>
            <tr className="border-b border-border text-xs text-ink-soft">
              <th scope="col" className="pb-2.5 text-left font-medium">
                Severity
              </th>
              <th scope="col" className="pb-2.5 text-right font-medium">
                Count
              </th>
              <th scope="col" className="pb-2.5 text-right font-medium">
                Points
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.severity} className="border-b border-border last:border-0">
                <th scope="row" className="py-2.5 text-left font-normal">
                  <SeverityChip severity={r.severity} />
                  <span className="sr-only">{SEVERITY_LABELS[r.severity]}</span>
                </th>
                <td className="tabular py-2.5 text-right font-mono text-xs">{r.count}</td>
                <td
                  className={cn(
                    'tabular py-2.5 text-right font-mono text-xs',
                    r.points < 0 ? 'text-bad-ink' : 'text-ink-soft',
                  )}
                >
                  {r.points < 0 ? `−${-r.points}` : '0'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {capped ? (
          <p className="mt-2 text-xs text-ink-soft">
            Minors cost {MINOR_POINTS_CAP} points at most in total.
          </p>
        ) : null}
      </details>
    </div>
  );
}

function Operator({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className="display text-2xl text-muted-foreground">
      {children}
    </span>
  );
}

function Term({ value, strong = false }: { value: string; strong?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'display tabular text-[2rem] leading-none',
        strong && 'underline decoration-accent-brand decoration-2 underline-offset-[6px]',
      )}
    >
      {value}
    </span>
  );
}
