/**
 * Command list matching (cmdk `filter`): 1 when every whitespace-separated
 * word of the search is a substring of the item's value or keywords, ignoring
 * case, else 0. No fuzzy subsequences, so "promo" never matches "mobile pull requests".
 * Every match scores the same, so items keep their order (server-searched PRs stay ranked).
 */
export function commandMatch(value: string, search: string, keywords: readonly string[] = []): number {
  const haystack = [value, ...keywords].join(' ').toLowerCase();
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((word) => haystack.includes(word)) ? 1 : 0;
}
