import { describe, expect, it } from 'vitest';
import type { Commit } from '../../src/scan/history';
import { buildOwnership, foldersOf, isBotAuthor, loginOf, personKey } from '../../src/scan/ownership';

let n = 0;
const commit = (name: string, email: string, daysAgo: number, files: [string, number][]): Commit => ({
  hash: `c${++n}`,
  name,
  email,
  date: new Date(Date.UTC(2026, 11, 10) - daysAgo * 86_400_000),
  files: files.map(([path, lines]) => ({ path, added: lines, deleted: 0 })),
});

const MAYA = ['Maya Chen', '12345+maya-chen@users.noreply.github.com'] as const;
const MAYA_WORK = ['maya-chen', 'maya@northwind.example'] as const;
const JONAS = ['jonas-weber', 'jonas@northwind.example'] as const;
const SAM = ['Sam Ortiz', 'sam@contractor.example'] as const;

describe('author identity', () => {
  it('maps noreply emails and PR author names to logins', () => {
    const known = new Map([['jonas-weber', 'jonas-weber']]);
    expect(loginOf(...MAYA, known)).toBe('maya-chen');
    expect(loginOf('Maya', 'maya-chen@users.noreply.github.com', known)).toBe('maya-chen');
    expect(loginOf('JONAS-WEBER', 'j@x.dev', known)).toBe('jonas-weber');
    expect(loginOf(...SAM, known)).toBeNull();
  });

  it('knows bots', () => {
    expect(isBotAuthor('dependabot[bot]', '49699333+dependabot[bot]@users.noreply.github.com')).toBe(true);
    expect(isBotAuthor('GitHub', 'noreply@github.com')).toBe(true);
    expect(isBotAuthor('renovate', 'bot@renovateapp.com')).toBe(true);
    expect(isBotAuthor('Renovate Bot', '2938+renovate@users.noreply.github.com')).toBe(true);
    expect(isBotAuthor(...MAYA)).toBe(false);
  });

  it('puts root files under / and nests folders to depth 3', () => {
    expect(foldersOf('README.md')).toEqual([{ path: '/', depth: 1 }]);
    expect(foldersOf('a/b/c/d/e.ts').map((f) => f.path)).toEqual(['a', 'a/b', 'a/b/c']);
  });
});

describe('buildOwnership', () => {
  const commits: Commit[] = [
    commit(...MAYA, 1, [
      ['src/lib/cart.ts', 50],
      ['README.md', 2],
    ]),
    commit(...MAYA_WORK, 3, [['src/lib/cart.ts', 30]]),
    commit(...JONAS, 4, [['src/app/page.tsx', 10]]),
    commit(...SAM, 5, [['src/api/orders.ts', 40]]),
    commit(...SAM, 6, [['src/api/orders.ts', 1]]),
    commit(...SAM, 7, [['src/api/orders.ts', 1]]),
    commit('dependabot[bot]', '49699333+dependabot[bot]@users.noreply.github.com', 2, [
      ['src/lib/cart.ts', 500],
    ]),
    commit(...JONAS, 8, [['package-lock.json', 900]]),
  ];
  const paths = new Set(['src/lib/cart.ts', 'README.md', 'src/app/page.tsx', 'src/api/orders.ts']);
  const result = buildOwnership(commits, paths, ['jonas-weber', 'maya-chen', 'dependabot[bot]']);
  const folder = (p: string) => result.folders.find((f) => f.path === p)!;

  it('merges one login across emails and leaves bots and other files out', () => {
    const lib = folder('src/lib');
    expect(lib).toMatchObject({ depth: 2, files: 1, commits: 2, lines: 80, knownBy: 1 });
    expect(lib.owners).toEqual([
      { key: personKey(MAYA[1]), login: 'maya-chen', name: 'Maya Chen', share: 1 },
    ]);
    expect(result.folders.some((f) => f.path === 'package-lock.json')).toBe(false);
  });

  it('counts knownBy by share or by three commits', () => {
    const src = folder('src');
    // Lines: maya 80, sam 42, jonas 10 of 132. Sam also has 3 commits; jonas has 7.6%.
    expect(src.knownBy).toBe(2);
    expect(src.owners.map((o) => [o.login ?? o.name, o.share])).toEqual([
      ['maya-chen', 0.61],
      ['Sam Ortiz', 0.32],
      ['jonas-weber', 0.08],
    ]);
    expect(folder('src/api')).toMatchObject({ knownBy: 1, commits: 3 });
    expect(folder('/')).toMatchObject({ depth: 1, files: 1, knownBy: 1 });
  });

  it('orders by risk: fewest people first, then most changed lines', () => {
    expect(result.folders.map((f) => f.path)).toEqual(['src/lib', 'src/api', 'src/app', '/', 'src']);
    expect(folder('src/app').lastTouched).toBe(new Date(Date.UTC(2026, 11, 6)).toISOString());
  });

  it('lists every person once, by name', () => {
    expect(result.people).toEqual([
      { key: personKey('jonas@northwind.example'), login: 'jonas-weber', name: 'jonas-weber' },
      { key: personKey(MAYA[1]), login: 'maya-chen', name: 'Maya Chen' },
      { key: personKey('sam@contractor.example'), login: null, name: 'Sam Ortiz' },
    ]);
  });

  it('never stores a commit email', () => {
    const stored = JSON.stringify(result);
    for (const email of [MAYA[1], MAYA_WORK[1], JONAS[1], SAM[1]]) expect(stored).not.toContain(email);
    expect(result.people.every((p) => /^p[0-9a-f]{16}$/.test(p.key))).toBe(true);
  });

  it('keeps at most 5 owners and puts folders nobody clearly knows last', () => {
    const crowd = Array.from({ length: 7 }, (_, i) =>
      commit(`Dev ${i}`, `dev${i}@x.dev`, i + 1, [['lib/x.ts', 10]]),
    );
    const solo = commit('Solo', 'solo@x.dev', 1, [['app/y.ts', 5]]);
    const out = buildOwnership([...crowd, solo], new Set(['lib/x.ts', 'app/y.ts']), []);
    const lib = out.folders.find((f) => f.path === 'lib')!;
    expect(lib.knownBy).toBe(0);
    expect(lib.owners).toHaveLength(5);
    expect(out.folders.map((f) => f.path)).toEqual(['app', 'lib']);
  });
});
