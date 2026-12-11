'use client';

import { INSIGHT_RANGES, RANGE_LABELS, type InsightRange } from '@revo/shared';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { cn } from '~/lib/utils';
import { OVERVIEW_DEFAULT_RANGE } from '~/schemas/overview';

/** `?range=7d|30d|90d`; default 7 days (left out of the URL), replaced in history. */
const overviewRange = parseAsStringLiteral(INSIGHT_RANGES)
  .withDefault(OVERVIEW_DEFAULT_RANGE)
  .withOptions({ history: 'replace' });

/** The overview's page-level window (spec F4), shared by the header toggle and the view. */
export function useOverviewRange() {
  return useQueryState('range', overviewRange);
}

/**
 * The window control for Overview and Trends: three pills ("7d", read as
 * "7 days"), 44 px hit areas on touch screens.
 */
export function RangeToggle({
  value,
  onChange,
  className,
}: {
  value: InsightRange;
  onChange: (range: InsightRange) => void;
  className?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(v) => {
        const next = INSIGHT_RANGES.find((r) => r === v);
        if (next) onChange(next);
      }}
      size="sm"
      spacing={0.5}
      aria-label="Time window"
      className={cn('rounded-full border border-border bg-card p-0.5', className)}
    >
      {INSIGHT_RANGES.map((r) => (
        <ToggleGroupItem
          key={r}
          value={r}
          aria-label={RANGE_LABELS[r]}
          className="h-7 rounded-full px-3 font-mono text-xs data-[state=on]:bg-foreground data-[state=on]:text-background"
        >
          {r}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** The overview header's window control, bound to `?range`. */
export function OverviewRangeToggle() {
  const [range, setRange] = useOverviewRange();
  return <RangeToggle value={range} onChange={(r) => void setRange(r)} />;
}
