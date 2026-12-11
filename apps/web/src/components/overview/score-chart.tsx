'use client';

import { scoreBarsSummary, TimeSeriesChart } from '~/components/revo/charts';
import type { ScoreBucketDto } from '~/types/overview';
import type { BlockedReasonDto } from '~/types/status';
import { blockedDaysNote } from './blocked-note';

/**
 * Average score per day over the overview window: straight lines, a gap on
 * days without a review, faded dots under 3 reviews, the "Fails below N" line
 * when the repos share a threshold. While reviews are blocked, the summary
 * names the days at the end of the window that got none, and why.
 */
export function ScoreChart({
  days,
  threshold,
  blocked,
}: {
  days: ScoreBucketDto[];
  threshold: number | null;
  blocked?: BlockedReasonDto[];
}) {
  const note = blockedDaysNote(blocked, days);
  const summary = scoreBarsSummary(days, 'day');
  return (
    <TimeSeriesChart
      label="Average score per day"
      summary={note === null ? summary : `${summary} ${note}`}
      data={days}
      series={[{ key: 'avgScore', label: 'Average score', countKey: 'reviews' }]}
      yAxis="score"
      threshold={threshold}
      area
      height={240}
      emptyText="no reviews"
    />
  );
}
