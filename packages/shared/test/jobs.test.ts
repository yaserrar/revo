import { describe, expect, it } from 'vitest';
import {
  InsightsJobPayloadSchema,
  insightsJobId,
  insightsJobIdPrefix,
  INSIGHTS_JOB_OPTIONS,
  isoWeek,
} from '../src';

const now = new Date('2026-12-10T09:15:00Z');
const repo = { repoId: 'r1', repoGithubId: 51_000_001 };
const scan = { ...repo, installationGithubId: 41, repoFullName: 'o/r' };

describe('insightsJobId', () => {
  it('is deterministic per day and per week, with no ":"', () => {
    const ids = [
      insightsJobId({ kind: 'snapshot', ...repo, day: '2026-12-09' }, undefined, now),
      insightsJobId({ kind: 'scan', ...scan, trigger: 'schedule' }, undefined, now),
      insightsJobId({ kind: 'flow-sync', ...scan }, undefined, now),
      insightsJobId({ kind: 'digest', ...repo, week: '2026-W50' }, undefined, now),
    ];
    expect(ids).toEqual([
      'insights-51000001-snapshot-20261209',
      'insights-51000001-scan-20261210',
      'insights-51000001-flow-20261210',
      'insights-51000001-digest-2026-W50',
    ]);
    expect(
      insightsJobId({ kind: 'digest', ...repo, week: '2026-W50' }, undefined, new Date('2026-12-11')),
    ).toBe(ids[3]);
    for (const id of ids) {
      expect(id).not.toContain(':');
      expect(id.startsWith(insightsJobIdPrefix(repo.repoGithubId))).toBe(true);
    }
  });

  it('adds the nonce for Refresh now and digest tests', () => {
    expect(insightsJobId({ kind: 'snapshot', ...repo, day: '2026-12-10' }, 'ab12', now)).toBe(
      'insights-51000001-snapshot-20261210-manual-ab12',
    );
    expect(insightsJobId({ kind: 'scan', ...scan, trigger: 'manual' }, 'ab12', now)).toBe(
      'insights-51000001-scan-20261210-manual-ab12',
    );
    expect(
      insightsJobId(
        { kind: 'digest', ...repo, week: '2026-W50', test: { requestedByUserId: 'u' } },
        'ab12',
        now,
      ),
    ).toBe('insights-51000001-digesttest-ab12');
  });
});

describe('InsightsJobPayloadSchema', () => {
  it('accepts every kind and refuses unknown ones', () => {
    expect(InsightsJobPayloadSchema.parse({ kind: 'daily-tick' })).toEqual({ kind: 'daily-tick' });
    expect(
      InsightsJobPayloadSchema.parse({
        kind: 'digest',
        ...repo,
        week: '2026-W50',
        test: { email: 'a@b.co', requestedByUserId: 'u' },
      }),
    ).toMatchObject({ test: { email: 'a@b.co' } });
    expect(InsightsJobPayloadSchema.safeParse({ kind: 'scan', ...repo }).success).toBe(false);
    expect(InsightsJobPayloadSchema.safeParse({ kind: 'nope' }).success).toBe(false);
  });

  it('retries three times with backoff', () => {
    expect(INSIGHTS_JOB_OPTIONS).toMatchObject({
      attempts: 3,
      backoff: { type: 'exponential', delay: 30_000 },
    });
  });
});

describe('isoWeek', () => {
  it('follows ISO 8601 across year ends', () => {
    expect(isoWeek(new Date('2026-12-10T12:00:00Z'))).toBe('2026-W50');
    expect(isoWeek(new Date('2026-12-07T00:00:00Z'))).toBe('2026-W50');
    expect(isoWeek(new Date('2026-12-06T23:59:59Z'))).toBe('2026-W49');
    expect(isoWeek(new Date('2027-01-01T00:00:00Z'))).toBe('2026-W53');
    expect(isoWeek(new Date('2024-12-30T00:00:00Z'))).toBe('2025-W01');
  });
});
