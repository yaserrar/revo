import { describe, expect, it } from 'vitest';
import type { CodeHealthDto, ScanStateDto } from '~/types/code-health';
import { refreshProgress } from './refresh-progress';

const REQUESTED = '2026-12-10T10:00:00.000Z';
const BEFORE = '2026-12-10T03:00:00.000Z';
const LATER = '2026-12-10T10:01:00.000Z';

const scan = (over: Partial<ScanStateDto<never>>): ScanStateDto<never> => ({
  status: 'done',
  trigger: 'schedule',
  headSha: 'abc',
  defaultBranch: 'main',
  startedAt: BEFORE,
  finishedAt: BEFORE,
  dataAt: BEFORE,
  error: null,
  data: null,
  ...over,
});
const health = (code: ScanStateDto<never>, dependencies: ScanStateDto<never>) =>
  ({ code, dependencies }) as Pick<CodeHealthDto, 'code' | 'dependencies'>;

describe('refreshProgress', () => {
  it('waits while both rows are from before the request (the worker has not picked it up)', () => {
    expect(refreshProgress(health(scan({}), scan({ status: 'never' })), REQUESTED)).toBe('waiting');
  });

  it('runs once a scan started after the request', () => {
    expect(refreshProgress(health(scan({ status: 'running', startedAt: LATER }), scan({})), REQUESTED)).toBe(
      'running',
    );
  });

  it('is done when both scans finished after the request', () => {
    const finished = scan({ startedAt: LATER, finishedAt: LATER });
    expect(refreshProgress(health(finished, scan({})), REQUESTED)).toBe('running');
    expect(refreshProgress(health(finished, finished), REQUESTED)).toBe('done');
  });

  it('fails when one scan failed after the request, not for an older failure', () => {
    expect(
      refreshProgress(
        health(scan({ status: 'failed', finishedAt: LATER, startedAt: LATER }), scan({})),
        REQUESTED,
      ),
    ).toBe('failed');
    expect(refreshProgress(health(scan({ status: 'failed' }), scan({})), REQUESTED)).toBe('waiting');
  });
});
