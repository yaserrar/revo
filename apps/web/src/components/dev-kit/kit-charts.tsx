'use client';

import { CATEGORIES, CATEGORY_LABELS, formatMoney } from '@revo/shared';
import { CATEGORY_COLORS } from '~/components/revo/chart-theme';
import { BarSeriesChart, TimeSeriesChart } from '~/components/revo/charts';
import { COST_DAYS, FINDINGS_BY_WEEK, PRECISION_WEEKS, SCORE_BY_REPO, SCORE_DAYS } from './kit-data';

/** Average score per day over 30 days: gaps on days without a review, faded dots for small samples. */
export function ScoreTrendChart() {
  return (
    <TimeSeriesChart
      label="Average score per day · 30 days"
      summary="Average 88.3 over 30 days, lowest 79 on Mon Nov 2, 72 reviews. Faded dots: fewer than 3 reviews."
      data={SCORE_DAYS}
      series={[{ key: 'avgScore', label: 'Average score', countKey: 'reviews' }]}
      yAxis="score"
      threshold={70}
      area
      height={224}
    />
  );
}

/** One line per repo, legend items link to the repo page. */
export function ScoreByRepoChart() {
  return (
    <TimeSeriesChart
      label="Average score per repo per week"
      summary="Average over 5 weeks: storefront 85.6, api 92.4, mobile 75.5."
      data={SCORE_BY_REPO}
      bucket="week"
      series={[
        { key: 'storefront', label: 'storefront', countKey: 'storefrontReviews', href: '/dev/kit#charts' },
        { key: 'api', label: 'api', countKey: 'apiReviews', href: '/dev/kit#charts' },
        { key: 'mobile', label: 'mobile', countKey: 'mobileReviews', href: '/dev/kit#charts' },
      ]}
      yAxis="score"
      threshold={70}
      height={224}
    />
  );
}

/** Precision per week: ratios, votes in the tooltip, a gap for a week without votes. */
export function PrecisionChart() {
  return (
    <TimeSeriesChart
      label="Precision per week"
      summary="25 of 30 votes useful over 5 weeks (83%). No votes in the week of Nov 9."
      data={PRECISION_WEEKS}
      bucket="week"
      series={[{ key: 'rate', label: 'Precision', countKey: 'votes' }]}
      countLabel={(votes, point) =>
        `${String(point.useful)} useful of ${votes} ${votes === 1 ? 'vote' : 'votes'}`
      }
      yAxis="percent"
      height={200}
    />
  );
}

/** Findings by category per week: stacked from 0, totals on top, categories keep their colour. */
export function FindingsByCategoryChart() {
  return (
    <BarSeriesChart
      label="Findings by category per week"
      summary="57 findings over 4 weeks; bugs lead with 18."
      data={FINDINGS_BY_WEEK}
      bucket="week"
      bars={CATEGORIES.map((c) => ({
        key: c,
        label: CATEGORY_LABELS[c],
        color: CATEGORY_COLORS[c],
        stackId: 'findings',
      }))}
      labels
      height={224}
    />
  );
}

/** Spend per day from 0, with the done reviews behind each bar. */
export function CostChart() {
  return (
    <BarSeriesChart
      label="Spend per day · 7 days"
      summary={`${formatMoney(1.86)} over 7 days, nothing on Nov 17.`}
      data={COST_DAYS}
      bars={[{ key: 'usd', label: 'Spent' }]}
      valueFormat={(v) => formatMoney(v)}
      countKey="reviews"
      labels
      height={200}
    />
  );
}
