/** Labels for "YYYY-MM-DD" bucket keys (UTC), as the chart primitives show them. */
export type ChartBucket = 'day' | 'week';

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

const at = (key: string) => new Date(`${key}T00:00:00Z`);

/** Axis tick: "Dec 9" (a day) or "Nov 24" (the Monday of a week). */
export function tickDate(key: string): string {
  return monthDay.format(at(key));
}

/** Tooltip and table: "Tue Dec 9" or "Week of Nov 24". */
export function pointDate(key: string, bucket: ChartBucket): string {
  const d = at(key);
  return bucket === 'day' ? `${weekday.format(d)} ${monthDay.format(d)}` : `Week of ${monthDay.format(d)}`;
}

/** Bar label under a narrow bar: "Fri 5" (a day) or "Nov 24" (a week). */
export function barDate(key: string, bucket: ChartBucket): string {
  const d = at(key);
  return bucket === 'day' ? `${weekday.format(d)} ${d.getUTCDate()}` : monthDay.format(d);
}
