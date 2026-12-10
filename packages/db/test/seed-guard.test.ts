import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertSeedTarget, databaseName, SCRATCH_DATABASES, seedRefusal } from '../src/seed-guard';

const url = (name: string, query = '') => `postgresql://user@localhost:5433/${name}${query}`;

describe('seed guard', () => {
  afterEach(() => vi.restoreAllMocks());

  it('refuses revo_dev', () => {
    expect(seedRefusal(url('revo_dev'), undefined)).toBe(
      'Refusing to seed revo_dev: it is not a scratch database. If it holds nothing you need, run again with REVO_SEED_ALLOW=revo_dev.',
    );
  });

  it('allows the three scratch databases', () => {
    for (const name of ['revo_rate', 'revo_test', 'revo_shots'])
      expect(seedRefusal(url(name), undefined)).toBeNull();
  });

  it('allows the one database named by REVO_SEED_ALLOW, and only that one', () => {
    expect(seedRefusal(url('my_revo'), 'my_revo')).toBeNull();
    expect(seedRefusal(url('revo_dev'), 'my_revo')).not.toBeNull();
    expect(seedRefusal(url('revo_dev'), '')).not.toBeNull();
  });

  it('reads the name before the query string', () => {
    expect(databaseName(url('revo_rate', '?schema=public&sslmode=disable'))).toBe('revo_rate');
    expect(seedRefusal(url('revo_rate', '?schema=public'), undefined)).toBeNull();
    expect(seedRefusal(url('revo_dev', '?options=revo_rate'), undefined)).not.toBeNull();
  });

  it('refuses a URL without a database name, or no URL at all', () => {
    expect(databaseName('postgresql://user@localhost:5433/')).toBeNull();
    expect(seedRefusal('postgresql://user@localhost:5433', undefined)).toContain('(no database name)');
    expect(seedRefusal(undefined, undefined)).toContain('(no database name)');
    expect(seedRefusal('not a url', 'not a url')).not.toBeNull();
  });

  it('refuses other names, including look-alikes', () => {
    for (const name of ['postgres', 'revo', 'revo_rate_old', 'REVO_RATE', 'production']) {
      expect(seedRefusal(url(name), undefined)).not.toBeNull();
    }
  });

  it('assertSeedTarget prints the refusal and exits 1', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as typeof process.exit);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => assertSeedTarget(url('revo_dev'), undefined)).toThrow('exit 1');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Refusing to seed revo_dev'));
    expect(() => assertSeedTarget(url('revo_rate'), undefined)).not.toThrow();
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('keeps the same allowlist as scripts/migrate-scratch.mjs', async () => {
    const script = (await import(new URL('../scripts/migrate-scratch.mjs', import.meta.url).href)) as {
      SCRATCH_DATABASES: readonly string[];
    };
    expect([...script.SCRATCH_DATABASES]).toEqual([...SCRATCH_DATABASES]);
  });
});
