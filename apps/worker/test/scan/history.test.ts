import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gitEnv, runGit, safeGitArgs } from '../../src/scan/git';
import {
  fileHistories,
  historyArgs,
  MAX_HISTORY_COMMITS,
  parseHistory,
  readShallowHashes,
  unquoteGitPath,
} from '../../src/scan/history';
import { buildGitFixture, fixtureBaseDate, fixtureCommitDate } from '../support/git-fixture';

const R = '\x1e';
const F = '\x1f';
const record = (hash: string, name: string, email: string, iso: string, files: string[]) =>
  `${R}${hash}${F}${name}${F}${email}${F}${iso}\n\n${files.join('\n')}\n`;

describe('parseHistory', () => {
  const log =
    record('aaa', 'Maya Chen', 'Maya@Example.com', '2026-12-01T10:00:00+01:00', [
      '3\t1\tsrc/a.ts',
      '-\t-\tlogo.png',
      '2\t0\t"src/caf\\303\\251 \\"x\\".ts"',
    ]) + record('bbb', 'Sam', 'sam@x.dev', '2026-11-20T08:00:00Z', ['10\t0\tsrc/a.ts', '5\t5\tREADME.md']);

  it('reads commits, numstat lines, binaries and quoted paths', () => {
    const { commits, truncated } = parseHistory(log);
    expect(truncated).toBe(false);
    expect(commits).toHaveLength(2);
    expect(commits[0]).toMatchObject({ hash: 'aaa', name: 'Maya Chen', email: 'maya@example.com' });
    expect(commits[0]!.date.toISOString()).toBe('2026-12-01T09:00:00.000Z');
    expect(commits[0]!.files).toEqual([
      { path: 'src/a.ts', added: 3, deleted: 1 },
      { path: 'logo.png', added: 0, deleted: 0 },
      { path: 'src/café "x".ts', added: 2, deleted: 0 },
    ]);
  });

  it('drops shallow boundary commits entirely', () => {
    const { commits } = parseHistory(log, new Set(['bbb']));
    expect(commits.map((c) => c.hash)).toEqual(['aaa']);
    const files = fileHistories(commits);
    expect(files.get('src/a.ts')).toMatchObject({ commits: 1, lines: 4 });
    expect(files.has('README.md')).toBe(false);
  });

  it('aggregates commits, lines, authors and the newest change per file', () => {
    const files = fileHistories(parseHistory(log).commits);
    const a = files.get('src/a.ts')!;
    expect(a).toMatchObject({ commits: 2, lines: 14 });
    expect([...a.authors].sort()).toEqual(['maya@example.com', 'sam@x.dev']);
    expect(a.lastChanged.toISOString()).toBe('2026-12-01T09:00:00.000Z');
  });

  it('flags a history cut at the commit cap', () => {
    const many = Array.from({ length: MAX_HISTORY_COMMITS }, (_, i) =>
      record(`h${i}`, 'A', 'a@x', '2026-12-01T00:00:00Z', []),
    ).join('');
    expect(parseHistory(many).truncated).toBe(true);
  });

  it('unquotes C-style paths and leaves plain ones', () => {
    expect(unquoteGitPath('src/a b.ts')).toBe('src/a b.ts');
    expect(unquoteGitPath('"tab\\there.ts"')).toBe('tab\there.ts');
    expect(unquoteGitPath('"back\\\\slash.ts"')).toBe('back\\slash.ts');
  });

  it('asks git for 90 days of non-merge commits with numstat, capped', () => {
    const args = historyArgs(new Date('2026-09-11T00:00:00Z'));
    expect(args).toEqual(
      expect.arrayContaining([
        '--since=2026-09-11T00:00:00.000Z',
        '--no-merges',
        '--no-renames',
        '--numstat',
        '--max-count=10000',
        '--format=%x1e%H%x1f%aN%x1f%aE%x1f%aI',
      ]),
    );
  });
});

describe('a shallow clone of the fixture', () => {
  let root = '';
  const base = fixtureBaseDate(new Date('2026-12-10T09:00:00Z'));

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'revo-history-test-'));
    await buildGitFixture(join(root, 'fixture'), { baseDate: base });
    // Cut between the commits of 60 and 45 days ago: the 45-day commit becomes the boundary.
    const since = new Date(base.getTime() - 50 * 86_400_000);
    await runGit(
      safeGitArgs(
        [
          'clone',
          '--no-local',
          '--single-branch',
          `--shallow-since=${since.toISOString()}`,
          join(root, 'fixture'),
          join(root, 'clone'),
        ],
        ['protocol.file.allow=always'],
      ),
      { cwd: root, env: gitEnv(), timeoutMs: 30_000 },
    );
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('lists the boundary in .git/shallow and gives it nothing', async () => {
    const dir = join(root, 'clone');
    const shallow = await readShallowHashes(dir);
    expect(shallow.size).toBe(1);
    const { stdout } = await runGit(safeGitArgs(historyArgs(new Date(base.getTime() - 90 * 86_400_000))), {
      cwd: dir,
      env: gitEnv(),
      timeoutMs: 30_000,
    });
    // Without the shallow list, git reports the boundary commit as adding the whole tree.
    const raw = parseHistory(stdout);
    const boundary = raw.commits.find((c) => shallow.has(c.hash))!;
    expect(boundary.date.toISOString()).toBe(fixtureCommitDate(45, base).toISOString());
    expect(boundary.files.map((f) => f.path)).toContain('src/lib/cart.ts');

    const { commits } = parseHistory(stdout, shallow);
    expect(commits.some((c) => shallow.has(c.hash))).toBe(false);
    expect(commits.some((c) => c.name === 'jonas-weber' && c.date < fixtureCommitDate(40, base))).toBe(false);
    const files = fileHistories(commits);
    // cart.ts: only the 30- and 5-day commits; page.tsx and README.md: nothing after the boundary.
    expect(files.get('src/lib/cart.ts')?.commits).toBe(2);
    expect(files.has('src/app/page.tsx')).toBe(false);
    expect(files.has('README.md')).toBe(false);
  });

  it('reads no shallow list from a full repository', async () => {
    expect((await readShallowHashes(join(root, 'fixture'))).size).toBe(0);
  });
});
