'use client';

import { motion, useReducedMotion } from 'motion/react';
import { NO_SCORE_TEXT } from '@revo/shared';
import { SM_UP, useMediaQuery } from '~/hooks/use-media-query';
import { cn } from '~/lib/utils';
import { scoreVisual, TONE_CLASSES, type ScoreVerdictProps } from './tone';

const SIZES = {
  sm: { ticks: 0, numeral: 'text-[1.35rem]', label: false },
  md: { ticks: 48, numeral: 'text-5xl', label: true },
  lg: { ticks: 60, numeral: 'text-[5.5rem]', label: true },
  xl: { ticks: 72, numeral: 'text-[7.5rem]', label: true },
} as const;

export type ScoreDialSize = keyof typeof SIZES;

/** Tailwind needs literal class names: the box per size, and the same from `sm:` up. */
const BOX: Record<ScoreDialSize, string> = {
  sm: 'size-14',
  md: 'size-[132px]',
  lg: 'size-[208px]',
  xl: 'size-[280px]',
};
const BOX_SM: Record<ScoreDialSize, string> = {
  sm: 'sm:size-14',
  md: 'sm:size-[132px]',
  lg: 'sm:size-[208px]',
  xl: 'sm:size-[280px]',
};

type Face = {
  score: number | null;
  fraction: number;
  text: string;
  toneText: string | undefined;
  labelClass: string;
  animate: boolean;
  instant: boolean;
};

/**
 * Revo's signature: a watch-dial of hairline ticks filled up to the score in
 * its tone, with the number set large in the serif. `score: null` draws an
 * empty dial for reviews without a score (running, skipped, failed).
 * Pass `passed` (+ `blockers`, `threshold`, `checkPassed`) so a failed check is
 * red and the label names the reason (spec D3). `responsiveSize` switches the
 * size at the `sm` breakpoint inside one dial: the box resizes in CSS (no
 * layout shift), and one face is drawn for the size that matches (spec F16).
 */
export function ScoreDial({
  score,
  size = 'md',
  responsiveSize,
  label,
  animate = true,
  className,
  ...verdict
}: {
  score: number | null;
  size?: ScoreDialSize;
  /** `base` below 640 px, `sm` from 640 px; replaces `size`. */
  responsiveSize?: { base: ScoreDialSize; sm: ScoreDialSize };
  /** Overrides the label under the number (e.g. "Skipped"). */
  label?: string;
  animate?: boolean;
  className?: string;
} & ScoreVerdictProps) {
  // The first render must not depend on reduced motion: the server cannot know it, and a
  // mismatched start style is never patched (the ticks stayed invisible). Reduced motion
  // only makes the animation instant.
  const instant = Boolean(useReducedMotion());
  const smUp = useMediaQuery(SM_UP);
  const { base, sm } = responsiveSize ?? { base: size, sm: size };
  const visual = score === null ? null : scoreVisual(score, verdict);
  const text = label ?? visual?.label ?? NO_SCORE_TEXT;
  const face: Face = {
    score,
    fraction: score === null ? 0 : Math.max(0, Math.min(100, score)) / 100,
    text,
    toneText: visual ? TONE_CLASSES[visual.tone].text : undefined,
    labelClass: !visual
      ? 'text-muted-foreground'
      : visual.failed
        ? 'text-bad-ink'
        : TONE_CLASSES[visual.tone].ink,
    animate,
    instant,
  };

  return (
    <div
      role="img"
      aria-label={visual ? visual.description : text}
      className={cn(
        'relative inline-grid shrink-0 place-items-center',
        BOX[base],
        base !== sm && BOX_SM[sm],
        className,
      )}
    >
      <DialFace size={smUp ? sm : base} {...face} />
    </div>
  );
}

function DialFace({
  size,
  score,
  fraction,
  text,
  toneText,
  labelClass,
  animate,
  instant,
}: Face & { size: ScoreDialSize }) {
  const cfg = SIZES[size];
  return (
    <div className="absolute inset-0 grid place-items-center">
      <svg viewBox="0 0 200 200" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
        {cfg.ticks === 0 ? (
          <>
            <circle
              cx="100"
              cy="100"
              r="88"
              fill="none"
              stroke="var(--border)"
              strokeWidth="10"
              strokeDasharray={score === null ? '6 10' : undefined}
            />
            {score !== null ? (
              <motion.circle
                cx="100"
                cy="100"
                r="88"
                fill="none"
                stroke="currentColor"
                strokeWidth="10"
                strokeLinecap="round"
                className={toneText}
                initial={animate ? { pathLength: 0 } : false}
                animate={{ pathLength: fraction }}
                transition={{ duration: instant ? 0 : 0.9, ease: [0.22, 1, 0.36, 1] }}
              />
            ) : null}
          </>
        ) : (
          <Ticks
            count={cfg.ticks}
            fraction={fraction}
            toneClass={toneText}
            animate={animate}
            instant={instant}
            dashed={score === null}
          />
        )}
      </svg>
      <div className="relative flex flex-col items-center leading-none">
        <span
          className={cn(
            'display tabular leading-[0.85]',
            cfg.numeral,
            score === null && 'text-muted-foreground',
          )}
        >
          {score === null ? '—' : score}
        </span>
        {cfg.label ? (
          <span
            className={cn(
              'mt-2 max-w-[9.5rem] text-center text-xs leading-tight font-medium text-balance',
              size === 'md' && 'mt-1.5 max-w-[6.5rem]',
              labelClass,
            )}
          >
            {/* "Check failed · 1 blocker": the reason gets its own line instead of wrapping at the dot. */}
            {text.split(' · ').map((part, i) => (
              <span key={i} className="block">
                {part}
              </span>
            ))}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Rounded so server and browser print the same SVG numbers (Math.sin/cos can differ in the last digit). */
const round = (n: number) => Math.round(n * 1000) / 1000;

function Ticks({
  count,
  fraction,
  toneClass,
  animate,
  instant,
  dashed,
}: {
  count: number;
  fraction: number;
  toneClass?: string;
  animate: boolean;
  instant: boolean;
  dashed: boolean;
}) {
  const filled = Math.round(fraction * count);
  return (
    <g>
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2;
        const major = i % (count / 12) === 0;
        const outer = 97;
        const inner = major ? 80 : 86;
        const on = i < filled;
        const line = {
          x1: round(100 + Math.cos(angle) * inner),
          y1: round(100 + Math.sin(angle) * inner),
          x2: round(100 + Math.cos(angle) * outer),
          y2: round(100 + Math.sin(angle) * outer),
        };
        if (!on) {
          return (
            <line
              key={i}
              {...line}
              stroke="var(--border)"
              strokeWidth={major ? 2.4 : 1.6}
              strokeLinecap="round"
              opacity={dashed && i % 2 === 1 ? 0 : 1}
            />
          );
        }
        return (
          <motion.line
            key={i}
            {...line}
            stroke="currentColor"
            className={toneClass}
            strokeWidth={major ? 3.2 : 2.4}
            strokeLinecap="round"
            initial={animate ? { opacity: 0 } : false}
            animate={{ opacity: 1 }}
            transition={instant ? { duration: 0 } : { delay: animate ? 0.15 + i * 0.012 : 0, duration: 0.2 }}
          />
        );
      })}
    </g>
  );
}
