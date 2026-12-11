/** Axis ticks for the chart primitives: evenly spaced, round numbers. Pure (tested in ticks.test.ts). */
import { scoreAxisFloor } from '~/lib/metrics';

/** Step multipliers per power of ten, smallest first. */
const STEPS = [1, 2, 2.5, 5, 10, 20, 25, 50];

/**
 * At most `maxTicks` evenly spaced ticks from a nice step (1, 2, 2.5 or 5 × 10ⁿ)
 * covering [min, max]; the first and last ticks are the ends of the nice domain.
 * `integer` keeps whole-number steps only (counts: never 0.5 PRs).
 */
export function niceTicks(
  min: number,
  max: number,
  maxTicks = 5,
  { integer = false }: { integer?: boolean } = {},
): number[] {
  let lo = Math.min(min, max);
  let hi = Math.max(min, max);
  if (lo === hi) {
    lo = Math.min(0, lo);
    hi = Math.max(0, hi);
    if (lo === hi) hi = 1;
  }
  const intervals = Math.max(1, maxTicks - 1);
  const magnitude = 10 ** Math.floor(Math.log10((hi - lo) / intervals));
  for (const m of STEPS) {
    const raw = m * magnitude;
    const step = integer ? Math.round(raw) : raw;
    if (integer && (step < 1 || Math.abs(step - raw) > 1e-9)) continue;
    const start = Math.floor(lo / step) * step;
    const count = Math.round((Math.ceil(hi / step) * step - start) / step);
    if (count <= intervals) {
      const decimals = Math.max(0, 1 - Math.floor(Math.log10(step)));
      return Array.from({ length: count + 1 }, (_, i) => Number((start + i * step).toFixed(decimals)));
    }
  }
  return [lo, hi];
}

/**
 * Score axis: from a floor under the lowest value and the threshold (multiple
 * of 10) up to 100, ticks every 10 (span ≤ 50) or every 20, ending on 100.
 */
export function scoreAxis(
  values: readonly (number | null)[],
  threshold: number | null,
): { domain: [number, 100]; ticks: number[] } {
  let floor = scoreAxisFloor(values, threshold);
  const step = 100 - floor > 50 ? 20 : 10;
  if ((100 - floor) % step !== 0) floor -= 10;
  const ticks: number[] = [];
  for (let t = floor; t <= 100; t += step) ticks.push(t);
  return { domain: [floor, 100], ticks };
}

/**
 * Label every `step`-th bar so labels about `slot` px wide never touch, counted
 * back from the last bar (the newest one is always labelled). 1 = every bar; an
 * unknown width (0, before the first measure) labels every bar too.
 */
export function labelStep(plotWidth: number, count: number, slot: number): number {
  if (plotWidth <= 0 || count <= 1) return 1;
  return Math.max(1, Math.ceil(slot / (plotWidth / count)));
}

/** Whether bar `index` of `count` gets a label with `labelStep`'s step. */
export const isLabelled = (index: number, count: number, step: number): boolean =>
  (count - 1 - index) % step === 0;
