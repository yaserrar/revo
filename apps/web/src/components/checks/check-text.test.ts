import { describe, expect, it } from 'vitest';
import { checkLocationUrl, checkRecentText, checkTallyText, sortCheckResults } from './check-text';

describe('check texts', () => {
  it('counts recent failures', () => {
    expect(checkRecentText({ mode: 'error', failedRecent: { failed: 2, of: 20 } })).toBe(
      'Failed in 2 of the last 20 reviews',
    );
    expect(checkRecentText({ mode: 'warning', failedRecent: { failed: 0, of: 1 } })).toBe(
      'Failed in 0 of the last 1 review',
    );
    expect(checkRecentText({ mode: 'warning', failedRecent: { failed: 0, of: 0 } })).toBe(
      'Not run in a review yet',
    );
    expect(checkRecentText({ mode: 'off', failedRecent: { failed: 0, of: 0 } })).toBe('Off: not evaluated');
  });

  it('tallies a review', () => {
    expect(
      checkTallyText([
        { status: 'pass', mode: 'error' },
        { status: 'pass', mode: 'warning' },
        { status: 'pass', mode: 'warning' },
        { status: 'fail', mode: 'error' },
        { status: 'fail', mode: 'warning' },
      ]),
    ).toBe('3 passed · 1 failed (error) · 1 warning');
    expect(checkTallyText([{ status: 'not_applicable', mode: 'error' }])).toBe('1 not applicable');
  });

  it('puts failures first and keeps the order inside a group', () => {
    const rows = [
      { id: 'a', status: 'pass', mode: 'error' },
      { id: 'b', status: 'fail', mode: 'warning' },
      { id: 'c', status: 'not_applicable', mode: 'error' },
      { id: 'd', status: 'fail', mode: 'error' },
      { id: 'e', status: 'pass', mode: 'warning' },
    ] as const;
    expect(sortCheckResults(rows).map((r) => r.id)).toEqual(['d', 'b', 'a', 'e', 'c']);
  });

  it('links to the line at the reviewed commit', () => {
    expect(checkLocationUrl('https://github.com/o/r', 'abc', 'src/app/[id]/route.ts', 34)).toBe(
      'https://github.com/o/r/blob/abc/src/app/%5Bid%5D/route.ts#L34',
    );
    expect(checkLocationUrl('https://github.com/o/r', 'abc', 'README.md', null)).toBe(
      'https://github.com/o/r/blob/abc/README.md',
    );
  });
});
