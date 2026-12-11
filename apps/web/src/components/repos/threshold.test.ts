import { describe, expect, it } from 'vitest';
import { thresholdHelp, thresholdValueText } from './threshold';

describe('threshold slider text', () => {
  it('reads the number, and what 0 means', () => {
    expect(thresholdValueText(75)).toBe('75');
    expect(thresholdValueText(0)).toBe('0, only blockers fail the check');
  });

  it('adds the amber note only below 70', () => {
    const note = 'Below 70 a passing PR can read "Changes needed" in amber.';
    expect(thresholdHelp(70)).not.toContain(note);
    expect(thresholdHelp(90)).toMatch(/^Any blocker also fails the check\./);
    expect(thresholdHelp(69)).toContain(note);
    expect(thresholdHelp(0)).toContain(note);
  });
});
