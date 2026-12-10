import type { Category, InsightRange, RepoDto } from '@revo/shared';

export type TrendSeriesRepo = Pick<RepoDto, 'id' | 'fullName' | 'name'>;

/** Per day: `date` plus one number (or null) per repo id. */
export type RepoDayPoint = { date: string } & Record<string, number | null | string>;

export type TrendsDto = {
  range: InsightRange;
  from: string;
  to: string;
  /** Bucket size of the category and precision charts. */
  bucket: 'day' | 'week';
  repos: TrendSeriesRepo[];
  /** Fail threshold shared by the repos in scope (the selected one's), null when they differ. */
  threshold: number | null;
  /** Glossary metrics (spec D2) over the window. */
  totals: {
    /** Finished reviews: a PR reviewed after 3 pushes counts 3. */
    reviewRuns: number;
    /** Pull requests with at least one finished review. */
    prsReviewed: number;
    findings: number;
    costUsd: number;
    costPerPrUsd: number | null;
    avgScore: number | null;
    useful: number;
    wrong: number;
    precision: number | null;
  };
  /** Per day: the average score of each repo id (null when no review). */
  scoreByRepo: RepoDayPoint[];
  /** Per day: the number of scored reviews behind each repo's average (0 when none). */
  scoreByRepoReviews: RepoDayPoint[];
  /** Per bucket: confirmed findings per category. */
  findingsByCategory: ({ date: string } & Record<Category, number>)[];
  /** Per bucket: feedback counts and the rate (null without feedback). */
  precision: { date: string; useful: number; wrong: number; rate: number | null }[];
  /** Per day: money spent and the finished reviews of that day. */
  costByDay: { date: string; costUsd: number; reviews: number }[];
  /** The files with the most confirmed findings ("Most flagged files"). */
  topFiles: {
    file: string;
    repoId: string;
    repoFullName: string;
    findings: number;
    blockers: number;
    majors: number;
  }[];
};
