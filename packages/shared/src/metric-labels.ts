/**
 * Metric glossary (spec D2): one label, one unit and one definition per metric.
 * The UI uses `label` for headings, `unit` after numbers and `definition` for
 * the footnote or tooltip; the digest uses the same strings.
 * "Precision" always means votes; "Fix rate" always means pushes.
 */
import { RANGE_LABELS, type InsightRange } from './windows';

export type MetricDefinition = { label: string; unit: string; definition: string };

export const METRICS = {
  avgScore: {
    label: 'Average score',
    unit: '/ 100',
    definition: 'Mean score of finished reviews in the window, one value per review.',
  },
  prsReviewed: {
    label: 'PRs reviewed',
    unit: 'PRs',
    definition: 'Pull requests with at least one finished review in the window.',
  },
  reviewRuns: {
    label: 'Review runs',
    unit: 'runs',
    definition: 'Finished reviews in the window. A PR reviewed after 3 pushes counts 3.',
  },
  precision: {
    label: 'Precision',
    unit: '% voted useful',
    definition: 'Useful votes ÷ (useful + wrong votes) in the window, from the dashboard and GitHub 👍/👎.',
  },
  costPerPr: {
    label: 'Cost per PR',
    unit: 'USD',
    definition: 'Money spent in the window ÷ PRs reviewed in the window.',
  },
  spentMonth: {
    label: 'Spent this month',
    unit: 'USD',
    definition: 'Money spent since the 1st of the month (UTC), against the monthly budget.',
  },
  fixRate: {
    label: 'Fix rate',
    unit: '% fixed',
    definition:
      'Problems fixed by a later push ÷ problems Revo raised, for PRs reviewed in the window. Problems still open on open PRs count as raised, not fixed.',
  },
  costPerMergedPr: {
    label: 'Cost per merged PR',
    unit: 'USD',
    definition: 'All money spent on PRs merged in the window that Revo reviewed ÷ the number of those PRs.',
  },
  timeToFirstReview: {
    label: 'Time to first human review',
    unit: 'hours',
    definition: 'From PR opened to the first review by a person other than the author or a bot.',
  },
  timeToMerge: {
    label: 'Time to merge',
    unit: 'hours',
    definition: 'From PR opened to merge, for PRs merged in the window.',
  },
  stalePrs: {
    label: 'Stale PRs',
    unit: 'PRs',
    definition: 'Open, non-draft PRs with no activity on GitHub and no Revo review for 7 days or more.',
  },
} as const satisfies Record<string, MetricDefinition>;

export type MetricKey = keyof typeof METRICS;

/** Tile label with its window: "Average score · 30 days". */
export function windowedLabel(key: MetricKey, range: InsightRange): string {
  return `${METRICS[key].label} · ${RANGE_LABELS[range]}`;
}
