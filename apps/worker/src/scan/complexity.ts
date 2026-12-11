/**
 * A language-agnostic measure of how hard a file is to read (spec 4.3): depth
 * of indentation plus branching, per line. Pure.
 */

/** Indentation depth counted per line at most (a deeply nested line is not worth more than 10). */
const MAX_LEVEL = 10;
/** Points per branching token. */
const BRANCH_POINTS = 2;

/** Whole-word keywords and operators that branch; a `?` counts only when a space follows (ternary). */
const BRANCHING = /\b(?:if|else|elif|for|while|case|catch|except|when|match|switch)\b|&&|\|\||\?\?|\?(?= )/g;

/** Lines that read like a comment in the common languages. */
const COMMENT = /^(?:\/\/|\/\*|\*|#|--|<!--|;)/;

/** Leading whitespace width (a tab counts as one, like a space). */
function indentOf(line: string): number {
  const match = /^[ \t]*/.exec(line);
  return match ? match[0].length : 0;
}

/** The most common positive difference between consecutive indents, 2 when there is none. */
export function indentUnit(lines: readonly string[]): number {
  const counts = new Map<number, number>();
  let previous = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const indent = indentOf(line);
    const step = indent - previous;
    if (step > 0) counts.set(step, (counts.get(step) ?? 0) + 1);
    previous = indent;
  }
  let unit = 2;
  let best = 0;
  for (const [step, count] of counts) {
    if (count > best || (count === best && step < unit)) {
      unit = step;
      best = count;
    }
  }
  return unit;
}

/** Sum of indentation levels and branching points over the file, ÷ 10, one decimal. */
export function complexityOf(content: string): number {
  const lines = content.split(/\r?\n/);
  const unit = indentUnit(lines);
  let total = 0;
  for (const line of lines) {
    const text = line.trim();
    if (!text || COMMENT.test(text)) continue;
    total += Math.min(indentOf(line) / unit, MAX_LEVEL);
    total += (text.match(BRANCHING)?.length ?? 0) * BRANCH_POINTS;
  }
  return Math.round(total) / 10;
}
