import { describe, expect, it } from 'vitest';
import { labelledMarkers } from './precision-chart';

const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);

describe('labelledMarkers', () => {
  it('labels every marker when the plot is wide', () => {
    const markers = ['2026-11-05', '2026-11-11', '2026-11-15', '2026-11-27'];
    expect([...labelledMarkers(days, markers, 1100)]).toEqual(markers);
  });

  it('drops a label that would print over the last one on a narrow plot', () => {
    // 300 px over 30 days: 10 px a day, so labels need 5 days between them.
    const labelled = labelledMarkers(days, ['2026-11-15', '2026-11-05', '2026-11-11', '2026-11-27'], 300);
    expect([...labelled]).toEqual(['2026-11-05', '2026-11-11', '2026-11-27']);
  });

  it('labels only the oldest marker before the width is known', () => {
    expect([...labelledMarkers(days, ['2026-11-02', '2026-11-20'], 0)]).toEqual(['2026-11-02']);
  });
});
