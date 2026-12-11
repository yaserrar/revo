import { SCORE_BANDS, type ScoreLabel } from '@revo/shared';
import { cn } from '~/lib/utils';

const BAND_FILL: Record<ScoreLabel, string> = {
  changes_needed: 'bg-bad-soft',
  needs_a_look: 'bg-warn-soft',
  good_to_merge: 'bg-good-soft',
};

/** Label bands from 0 to 100, lowest first: [label, from, to). */
const BANDS = [...SCORE_BANDS]
  .sort((a, b) => a.min - b.min)
  .map((band, i, all) => ({ label: band.label, from: band.min, to: all[i + 1]?.min ?? 100 }));

/**
 * The three score labels as a thin segmented bar under the threshold slider,
 * with the threshold as a marker (spec F7). Decorative: the helper text under
 * it says the same in words.
 */
export function ScoreBands({ threshold, className }: { threshold: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('relative h-3', className)}>
      <div className="absolute inset-x-0 top-1/2 flex h-1.5 -translate-y-1/2 gap-0.5 overflow-hidden rounded-full">
        {BANDS.map((band) => (
          <span
            key={band.label}
            className={cn('h-full', BAND_FILL[band.label])}
            style={{ width: `${band.to - band.from}%` }}
          />
        ))}
      </div>
      <span
        className="absolute top-0 h-3 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
        style={{ left: `${threshold}%` }}
      />
    </div>
  );
}
