/**
 * Number formatting shared by the dashboard and the digest (spec D4).
 * Re-exported by apps/web/src/lib/format.ts.
 */

const money = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "$0.00" for 0, "<$0.01" below a cent, otherwise 2 decimals with separators ("$1,204.50"). */
export function formatMoney(usd: number): string {
  if (usd > 0 && usd < 0.01) return '<$0.01';
  return money.format(usd);
}

/** 0.873 → "87": an integer percent without the sign (the UI sets "%" at the number's size). */
export function formatPercentValue(ratio: number): string {
  return String(Math.round(ratio * 100));
}

/** "<1 h", "5 h", "2.5 d" (48 h and more in days with one decimal). */
export function formatHours(hours: number): string {
  if (hours < 1) return '<1 h';
  const rounded = Math.round(hours);
  if (rounded < 48) return `${rounded} h`;
  return `${(hours / 24).toFixed(1)} d`;
}
