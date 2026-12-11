import { describe, expect, it } from 'vitest';
import { formatHours, formatMoney, formatPercentValue, METRICS, windowedLabel } from '../src';

describe('formatMoney', () => {
  it('shows zero, sub-cent and normal amounts', () => {
    expect(formatMoney(0)).toBe('$0.00');
    expect(formatMoney(0.0042)).toBe('<$0.01');
    expect(formatMoney(0.01)).toBe('$0.01');
    expect(formatMoney(0.18)).toBe('$0.18');
    expect(formatMoney(1204.5)).toBe('$1,204.50');
  });
});

describe('formatPercentValue', () => {
  it('rounds to an integer without the sign', () => {
    expect(formatPercentValue(0.873)).toBe('87');
    expect(formatPercentValue(0.8889)).toBe('89');
    expect(formatPercentValue(1)).toBe('100');
    expect(formatPercentValue(0)).toBe('0');
  });
});

describe('formatHours', () => {
  it('uses hours below two days and days from 48 h', () => {
    expect(formatHours(0.4)).toBe('<1 h');
    expect(formatHours(5)).toBe('5 h');
    expect(formatHours(5.4)).toBe('5 h');
    expect(formatHours(47.4)).toBe('47 h');
    expect(formatHours(47.6)).toBe('2.0 d');
    expect(formatHours(60)).toBe('2.5 d');
  });
});

describe('metric glossary', () => {
  it('labels a tile with its window', () => {
    expect(windowedLabel('avgScore', '30d')).toBe('Average score · 30 days');
    expect(METRICS.precision.unit).toBe('% voted useful');
  });
});
