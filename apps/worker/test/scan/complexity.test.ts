import { describe, expect, it } from 'vitest';
import { complexityOf, indentUnit } from '../../src/scan/complexity';

describe('indentUnit', () => {
  it('finds the most common indent step', () => {
    expect(indentUnit(['a', '    b', '        c', '    d', '        e'])).toBe(4);
    expect(indentUnit(['a', '  b', '    c', '  d'])).toBe(2);
    expect(indentUnit(['a', '\tb', '\t\tc'])).toBe(1);
  });

  it('defaults to 2 without indentation', () => {
    expect(indentUnit(['a', 'b', ''])).toBe(2);
    expect(indentUnit([])).toBe(2);
  });
});

describe('complexityOf', () => {
  it('adds indentation levels and 2 per branching token, ÷ 10', () => {
    const code = [
      'function f(a, b) {',
      '  if (a && b) {',
      '    return a ? b : 0;',
      '  }',
      '  return 1;',
      '}',
    ].join('\n');
    // Levels: 0 + 1 + 2 + 1 + 1 + 0 = 5. Branching: if, &&, "? " = 3 × 2 = 6. (5 + 6) / 10.
    expect(complexityOf(code)).toBe(1.1);
  });

  it('matches whole words only and skips comments and blank lines', () => {
    const code = ['const ifx = 1;', '// if (a) {', '# else', '', 'const elsewhere = whiled;'].join('\n');
    expect(complexityOf(code)).toBe(0);
  });

  it('counts ?? once and ignores optional chaining and optional fields', () => {
    expect(complexityOf('const a = b ?? c;')).toBe(0.2);
    expect(complexityOf('const a = b?.c; type T = { x?: string };')).toBe(0);
  });

  it('caps a line at 10 levels', () => {
    const deep = ['a', ...Array.from({ length: 14 }, (_, i) => `${'  '.repeat(i + 1)}x`)].join('\n');
    // Levels 1..10 then 10 × 4: 55 + 40 = 95.
    expect(complexityOf(deep)).toBe(9.5);
  });

  it('knows Python and Ruby branching words', () => {
    const py = [
      'def f(x):',
      '    if x:',
      '        return 1',
      '    elif x is None:',
      '        return 2',
      '    try:',
      '        pass',
      '    except E:',
      '        pass',
    ].join('\n');
    // Levels: 0+1+2+1+2+1+2+1+2 = 12; if, elif, except = 6.
    expect(complexityOf(py)).toBe(1.8);
  });
});
