/** Reading and printing chart values. */

/** The point's number under `key`, or null (no data). */
export function pointValue(point: Record<string, unknown>, key: string): number | null {
  const v = point[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** 84 → "84", 80.67 → "80.7". */
export function formatScoreValue(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
