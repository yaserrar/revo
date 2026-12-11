/**
 * Where a "Refresh now" stands (spec 4.5), from the two scan rows and the
 * server time of the request. Pure (refresh-progress.test.ts).
 */
import type { CodeHealthDto } from '~/types/code-health';

/** Without a started scan after this long, the button stops waiting. */
export const REFRESH_START_WAIT_MS = 30_000;
/** Polling stops after this long whatever happens. */
export const REFRESH_MAX_WAIT_MS = 180_000;

export const REFRESH_QUEUED_TEXT =
  'Queued. The scan starts when the worker is free; this page shows it on your next visit.';
export const REFRESH_SLOW_TEXT = 'The scan is still running. This page shows the result on your next visit.';

export type RefreshProgress = 'waiting' | 'running' | 'done' | 'failed';

const after = (iso: string | null, requestedAt: string) =>
  iso !== null && new Date(iso).getTime() >= new Date(requestedAt).getTime();

/**
 * `waiting`: no scan has started since the request; `running`: one started;
 * `failed`: one failed after the request; `done`: both finished after it.
 */
export function refreshProgress(
  health: Pick<CodeHealthDto, 'code' | 'dependencies'>,
  requestedAt: string,
): RefreshProgress {
  const scans = [health.code, health.dependencies];
  if (scans.some((s) => s.status === 'failed' && after(s.finishedAt, requestedAt))) return 'failed';
  if (scans.every((s) => s.status === 'done' && after(s.finishedAt, requestedAt))) return 'done';
  if (scans.some((s) => after(s.startedAt, requestedAt))) return 'running';
  return 'waiting';
}
