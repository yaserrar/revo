import { SCORE_BANDS } from '@revo/shared';

/** Where "Changes needed" ends (70). */
const NEEDS_A_LOOK_MIN = SCORE_BANDS.find((b) => b.label === 'needs_a_look')?.min ?? 70;

/** Spoken value of the threshold slider: the number, or what 0 means. */
export function thresholdValueText(threshold: number): string {
  return threshold === 0 ? '0, only blockers fail the check' : String(threshold);
}

/**
 * Helper under the threshold slider (spec F7). The labels never move with the
 * threshold, so below 70 a passing PR can still read "Changes needed".
 */
export function thresholdHelp(threshold: number): string {
  const base =
    'Any blocker also fails the check. Labels stay the same on every repo: 90+ good to merge, 70–89 needs a look, below 70 changes needed.';
  return threshold < NEEDS_A_LOOK_MIN
    ? `${base} Below 70 a passing PR can read "Changes needed" in amber.`
    : base;
}
