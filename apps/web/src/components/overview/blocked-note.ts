import { splitFullName } from '@revo/shared';
import type { BlockedReasonDto } from '~/types/status';

type RepoRef = { id: string; fullName: string };

const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayOfMonth = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDate();

/** "Dec 10", "Dec 9–10" or "Nov 30–Dec 1" for two `YYYY-MM-DD` keys. */
function dayRange(first: string, last: string): string {
  if (first === last) return monthDay.format(new Date(`${first}T00:00:00Z`));
  const from = monthDay.format(new Date(`${first}T00:00:00Z`));
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  return `${from}–${sameMonth ? dayOfMonth(last) : monthDay.format(new Date(`${last}T00:00:00Z`))}`;
}

/**
 * Why new pull requests are not reviewed, in chart-summary words; null when no
 * block concerns these repos (`repos` undefined = every repo the user sees).
 */
function blockReason(blocked: BlockedReasonDto[], repos: RepoRef[] | undefined): string | null {
  const ownedBy = (login: string) => !repos || repos.some((r) => splitFullName(r.fullName).owner === login);
  for (const b of blocked) {
    if (b.kind === 'free_limit' && ownedBy(b.accountLogin))
      return `free reviews for ${b.accountLogin} are used up`;
    if (b.kind === 'free_paused') return 'free reviews are paused';
    if (b.kind === 'suspended' && ownedBy(b.accountLogin)) return `Revo is suspended on ${b.accountLogin}`;
    if (b.kind === 'budget') {
      const hit = repos ? b.repos.filter((r) => repos.some((x) => x.id === r.id)) : b.repos;
      if (hit.length > 0) {
        const names = hit.map((r) => splitFullName(r.fullName).name).join(', ');
        return `${names} reached ${hit.length === 1 ? 'its' : 'their'} monthly budget`;
      }
    }
  }
  return null;
}

/**
 * The chart annotation for blocked days (spec F15): when reviews are blocked
 * now and the window ends with days without a review, "No reviews on Dec 9–10.
 * Reviews are blocked now: free reviews for acme are used up." The status says
 * that reviews are blocked, not since when, so the two sentences stay apart:
 * a quiet weekend before today's block is not put down to it. Null otherwise,
 * so the summary stays as it is.
 */
export function blockedDaysNote(
  blocked: BlockedReasonDto[] | undefined,
  days: { date: string; reviews: number }[],
  repos?: RepoRef[],
): string | null {
  if (!blocked || blocked.length === 0 || days.length === 0) return null;
  let first = days.length;
  while (first > 0 && days[first - 1]!.reviews === 0) first -= 1;
  if (first === days.length) return null;
  const reason = blockReason(blocked, repos);
  if (reason === null) return null;
  return `No reviews on ${dayRange(days[first]!.date, days[days.length - 1]!.date)}. Reviews are blocked now: ${reason}.`;
}
