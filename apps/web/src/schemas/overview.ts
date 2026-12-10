import { z } from 'zod';
import { INSIGHT_RANGES } from '@revo/shared';

/** The overview's default window (spec D1, open question 4). */
export const OVERVIEW_DEFAULT_RANGE = '7d' as const;

/** Query of `GET /api/overview`. */
export const OverviewQuerySchema = z.object({
  range: z.enum(INSIGHT_RANGES).default(OVERVIEW_DEFAULT_RANGE),
});
export type OverviewQuery = z.infer<typeof OverviewQuerySchema>;
