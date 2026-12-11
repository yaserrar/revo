import { describe, expect, it } from 'vitest';
import {
  decodeUnsubscribeEmail,
  digestUnsubscribeUrl,
  maskEmail,
  renderDigest,
  type DigestData,
} from '../src';

const data: DigestData = {
  repo: { id: 'repo1', fullName: 'northwind-labs/storefront', name: 'storefront' },
  week: '2026-W50',
  from: '2026-12-01T00:00:00.000Z',
  to: '2026-12-07T23:59:59.999Z',
  impact: { found: 6, fixed: 4, dismissed: 1, open: 1, fixRate: 4 / 6 },
  merged: [
    {
      id: 'p1',
      number: 256,
      title: 'Persist <cart> & totals',
      score: 66,
      checkFailed: true,
      url: 'https://revo.test/prs/p1',
    },
  ],
  fixed: [{ title: 'Discount applied after tax', file: 'src/lib/pricing.ts' }],
  hotspot: { path: 'src/lib/cart.ts', commits: 24, complexity: 38.5 },
  links: {
    repoPage: 'https://revo.test/repos/repo1?range=7d',
    settings: 'https://revo.test/repos/repo1?tab=settings#digest',
  },
};

describe('renderDigest', () => {
  it('writes the subject and headline from the impact numbers', () => {
    const out = renderDigest(data);
    expect(out.subject).toBe('storefront: Revo raised 6 problems, 4 fixed by a later push (Dec 1 – Dec 7)');
    expect(out.text.split('\n')[0]).toBe('Revo raised 6 problems, 4 fixed by a later push (Dec 1 – Dec 7).');
    expect(out.text).toContain('#256 Persist <cart> & totals · 66 · check failed');
    expect(out.text).toContain('6 raised · 4 fixed · 1 dismissed · 1 open · 67% fixed');
    expect(out.text).toContain('src/lib/cart.ts · 24 commits · complexity 38.5');
  });

  it('says so when nothing was raised', () => {
    const out = renderDigest({
      ...data,
      impact: { found: 0, fixed: 0, dismissed: 0, open: 0, fixRate: null },
      merged: [],
    });
    expect(out.subject).toBe('storefront: Revo raised no problems (Dec 1 – Dec 7)');
    expect(out.text).toContain('No pull requests were merged this week.');
  });

  it('escapes HTML and Slack text', () => {
    const out = renderDigest(data);
    expect(out.html).toContain('Persist &lt;cart&gt; &amp; totals');
    expect(out.html).not.toContain('<cart>');
    const slack = JSON.stringify(out.slack);
    expect(slack).toContain('Persist &lt;cart&gt; &amp; totals');
    expect(out.html).not.toMatch(/<img|<script/);
  });

  it('never includes code: only titles, paths and counts', () => {
    const out = renderDigest(data);
    expect(out.text).not.toMatch(/```|<code/);
    expect(out.html).not.toMatch(/<pre|<code/);
  });

  it('ends emails with the unsubscribe link and Slack with the settings link', () => {
    const url = digestUnsubscribeUrl('https://revo.test', 'repo1', 'Maya@Northwind-Labs.example', 'tok');
    const out = renderDigest(data, { unsubscribeUrl: url });
    expect(out.text).toContain(
      `You get this because you are on the weekly digest for northwind-labs/storefront. Unsubscribe: ${url}`,
    );
    expect(out.html).toContain('>Unsubscribe</a>');
    expect(JSON.stringify(out.slack)).not.toContain('unsubscribe');
    expect(JSON.stringify(out.slack)).toContain('Digest settings');
    expect(renderDigest(data).text).not.toContain('Unsubscribe');
  });
});

describe('unsubscribe links', () => {
  it('round-trips the email and masks it', () => {
    const url = new URL(
      digestUnsubscribeUrl('https://revo.test', 'repo1', 'maya@northwind-labs.example', 'tok'),
    );
    expect(url.pathname).toBe('/digest/unsubscribe');
    expect(url.searchParams.get('r')).toBe('repo1');
    expect(decodeUnsubscribeEmail(url.searchParams.get('e')!)).toBe('maya@northwind-labs.example');
    expect(decodeUnsubscribeEmail('not base64!')).toBeNull();
    expect(maskEmail('maya@northwind-labs.example')).toBe('m***@northwind-labs.example');
  });
});
