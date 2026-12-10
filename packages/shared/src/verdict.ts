/**
 * Pass/fail colour model (spec D3). The GitHub check decides red: a failed
 * check is always red, a passing PR is at worst amber, and the words under the
 * number are the same as in the GitHub comment.
 */
import { SCORE_LABEL_TEXT, scoreLabel, scoreTone, type Tone } from './constants';

export type VerdictInput = {
  score: number | null;
  /** Review.passed: no blocker and score >= threshold. */
  passed: boolean | null;
  /** Wave 2: false when an error-mode custom check failed. Undefined = no custom checks. */
  checkPassed?: boolean | null;
  /** Optional, to name the reason: blocker count of the review and the repo threshold. */
  blockers?: number;
  threshold?: number | null;
};

export type Verdict = {
  /** Ring and number colour. 'none' when there is no score. */
  tone: Tone | 'none';
  /** The GitHub check failed (score verdict or an error-mode check). */
  failed: boolean;
  /** Why it failed; null when it passed, or when the inputs cannot tell. */
  reason: 'blocker' | 'score' | 'custom_check' | null;
  /** Text under the number: "Check failed · 1 blocker", "Needs a look", … */
  label: string;
};

export const CHECK_FAILED_TEXT = 'Check failed';
export const NO_SCORE_TEXT = 'No score';

export function verdictOf(input: VerdictInput): Verdict {
  const { score, passed, checkPassed, blockers, threshold } = input;
  if (score === null) return { tone: 'none', failed: false, reason: null, label: NO_SCORE_TEXT };

  if (passed === false) {
    if (blockers !== undefined && blockers > 0) {
      return {
        tone: 'bad',
        failed: true,
        reason: 'blocker',
        label: `${CHECK_FAILED_TEXT} · ${blockers} ${blockers === 1 ? 'blocker' : 'blockers'}`,
      };
    }
    if (threshold !== undefined && threshold !== null) {
      // At or above the threshold the only way to fail is a blocker.
      return score < threshold
        ? { tone: 'bad', failed: true, reason: 'score', label: `${CHECK_FAILED_TEXT} · below ${threshold}` }
        : { tone: 'bad', failed: true, reason: 'blocker', label: CHECK_FAILED_TEXT };
    }
    return { tone: 'bad', failed: true, reason: null, label: CHECK_FAILED_TEXT };
  }

  const tone = scoreTone(score);
  // A passing PR is at worst amber; without a verdict (`null`) the score alone decides.
  const shown: Tone = passed === true && tone === 'bad' ? 'warn' : tone;
  if (checkPassed === false) {
    return {
      tone: shown,
      failed: true,
      reason: 'custom_check',
      label: `${CHECK_FAILED_TEXT} · custom check`,
    };
  }
  return { tone: shown, failed: false, reason: null, label: SCORE_LABEL_TEXT[scoreLabel(score)] };
}
