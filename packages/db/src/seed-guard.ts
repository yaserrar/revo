/**
 * The seed wipes Revo's tables, so it only runs on scratch databases
 * (spec §0). An allowlist, not a blocklist: `revo_rate`, `revo_test`,
 * `revo_shots`, or the one name in `REVO_SEED_ALLOW` (a newcomer's own fresh
 * database). `scripts/migrate-scratch.mjs` keeps an equal copy of the list
 * (checked in test/seed-guard.test.ts) and never honours REVO_SEED_ALLOW.
 */

export const SCRATCH_DATABASES = ['revo_rate', 'revo_test', 'revo_shots'] as const;

/** Database name of a Postgres URL ("revo_rate"), or null when it has none or is not a URL. */
export function databaseName(databaseUrl: string | undefined): string | null {
  if (!databaseUrl) return null;
  try {
    const name = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, ''));
    return name === '' ? null : name;
  } catch {
    return null;
  }
}

/** Why the seed must not run on this database, or null when it may. Pure. */
export function seedRefusal(databaseUrl: string | undefined, allow: string | undefined): string | null {
  const name = databaseName(databaseUrl);
  if (
    name !== null &&
    ((SCRATCH_DATABASES as readonly string[]).includes(name) ||
      (allow !== undefined && allow !== '' && name === allow))
  ) {
    return null;
  }
  const shown = name ?? '(no database name)';
  return `Refusing to seed ${shown}: it is not a scratch database. If it holds nothing you need, run again with REVO_SEED_ALLOW=${shown}.`;
}

/** Exits with status 1 (and says why) unless the seed may run on `databaseUrl`. */
export function assertSeedTarget(
  databaseUrl: string | undefined,
  allow: string | undefined = process.env.REVO_SEED_ALLOW,
): void {
  const refusal = seedRefusal(databaseUrl, allow);
  if (refusal === null) return;
  console.error(refusal);
  process.exit(1);
}
