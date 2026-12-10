import { describe, expect, it } from 'vitest';
import { commandMatch } from './match';

describe('commandMatch', () => {
  it('matches when every word is a substring, in any order and case', () => {
    expect(commandMatch('repo northwind-labs/storefront', 'STORE northwind')).toBe(1);
    expect(commandMatch('pr #234 Persist cart northwind-labs/storefront maya-chen', 'cart 234')).toBe(1);
  });

  it('never matches a scattered subsequence', () => {
    expect(commandMatch('repo northwind-labs/mobile pull requests', 'promo')).toBe(0);
  });

  it('needs every word', () => {
    expect(commandMatch('go Trends', 'go overview')).toBe(0);
  });

  it('searches the keywords too', () => {
    expect(commandMatch('repo-id-1', 'storefront', ['northwind-labs/storefront'])).toBe(1);
  });

  it('matches everything on an empty or blank search', () => {
    expect(commandMatch('go Trends', '')).toBe(1);
    expect(commandMatch('go Trends', '   ')).toBe(1);
  });
});
