import { z } from 'zod';
import { INSIGHT_RANGES } from '@revo/shared';

/** The trends page's default window. */
export const TRENDS_DEFAULT_RANGE = '30d' as const;

/** Query of `GET /api/trends`. */
export const TrendsQuerySchema = z.object({
  range: z.enum(INSIGHT_RANGES).default(TRENDS_DEFAULT_RANGE),
  repo: z.string().min(1).max(64).optional(),
});
export type TrendsQuery = z.infer<typeof TrendsQuerySchema>;
