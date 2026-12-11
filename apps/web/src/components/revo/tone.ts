import {
  SCORE_LABEL_TEXT,
  scoreLabel,
  scoreTone,
  verdictOf,
  type Severity,
  type Tone,
  type VerdictInput,
} from '@revo/shared';

/** Static class maps (Tailwind needs literal class names). */
export const TONE_CLASSES: Record<
  Tone,
  { text: string; ink: string; soft: string; dot: string; border: string }
> = {
  good: {
    text: 'text-good',
    ink: 'text-good-ink',
    soft: 'bg-good-soft',
    dot: 'bg-good',
    border: 'border-good/30',
  },
  warn: {
    text: 'text-warn',
    ink: 'text-warn-ink',
    soft: 'bg-warn-soft',
    dot: 'bg-warn',
    border: 'border-warn/30',
  },
  bad: { text: 'text-bad', ink: 'text-bad-ink', soft: 'bg-bad-soft', dot: 'bg-bad', border: 'border-bad/30' },
};

export const SEVERITY_CLASSES: Record<Severity, { ink: string; soft: string; dot: string; border: string }> =
  {
    blocker: {
      ink: 'text-sev-blocker-ink',
      soft: 'bg-sev-blocker-soft',
      dot: 'bg-sev-blocker',
      border: 'border-sev-blocker/30',
    },
    major: {
      ink: 'text-sev-major-ink',
      soft: 'bg-sev-major-soft',
      dot: 'bg-sev-major',
      border: 'border-sev-major/30',
    },
    minor: {
      ink: 'text-sev-minor-ink',
      soft: 'bg-sev-minor-soft',
      dot: 'bg-sev-minor',
      border: 'border-sev-minor/30',
    },
  };

/** CSS colour of a tone, for SVG strokes and charts. */
export const TONE_VAR: Record<Tone, string> = { good: 'var(--good)', warn: 'var(--warn)', bad: 'var(--bad)' };

export function scoreDescription(score: number): string {
  return `Score ${score} out of 100, ${SCORE_LABEL_TEXT[scoreLabel(score)].toLowerCase()}`;
}

/** What a score surface shows: the check verdict when given, else the score alone. */
export type ScoreVerdictProps = Partial<Pick<VerdictInput, 'checkPassed' | 'blockers' | 'threshold'>> & {
  /** Review.passed. Undefined: the score alone decides (legacy look); false: red, "Check failed". */
  passed?: boolean | null;
};

/**
 * Tone, label and accessible name of a score (spec D3). Without `passed` it
 * keeps the score-only look; with it, a failed check is red and says why.
 */
export function scoreVisual(
  score: number,
  { passed, checkPassed, blockers, threshold }: ScoreVerdictProps,
): { tone: Tone; label: string; description: string; failed: boolean } {
  if (passed === undefined && checkPassed === undefined) {
    return {
      tone: scoreTone(score),
      label: SCORE_LABEL_TEXT[scoreLabel(score)],
      description: scoreDescription(score),
      failed: false,
    };
  }
  const v = verdictOf({ score, passed: passed ?? null, checkPassed, blockers, threshold });
  const tone = v.tone === 'none' ? scoreTone(score) : v.tone;
  const description =
    v.reason === 'custom_check'
      ? `${scoreDescription(score)}, custom check failed`
      : v.failed
        ? `Score ${score} out of 100, ${v.label.toLowerCase()}`
        : scoreDescription(score);
  return { tone, label: v.label, description, failed: v.failed };
}

export { scoreTone };
