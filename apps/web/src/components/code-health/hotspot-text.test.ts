import { describe, expect, it } from 'vitest';
import { basename, churnText, dirname, findingsText } from './hotspot-text';

describe('hotspot text', () => {
  it('splits a path for middle truncation', () => {
    expect(basename('src/lib/cart.ts')).toBe('cart.ts');
    expect(dirname('src/lib/cart.ts')).toBe('src/lib/');
    expect(basename('README.md')).toBe('README.md');
    expect(dirname('README.md')).toBe('');
  });

  it('words counts', () => {
    expect(findingsText(0)).toBe('No Revo findings');
    expect(findingsText(1)).toBe('1 Revo finding');
    expect(findingsText(5)).toBe('5 Revo findings');
    expect(churnText(1, 3)).toBe('1 commit · complexity 3');
    expect(churnText(24, 38.5)).toBe('24 commits · complexity 38.5');
  });
});
