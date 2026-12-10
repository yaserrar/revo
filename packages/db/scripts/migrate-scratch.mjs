// Applies the migrations to a scratch database (spec §0): E2E_DATABASE_URL must name
// revo_rate, revo_test or revo_shots. Anything else is refused before any Prisma call
// (REVO_SEED_ALLOW is not honoured here). Prints `prisma migrate status`, the database
// name, then runs `prisma migrate deploy`, both with DATABASE_URL set to that URL.
//
//   E2E_DATABASE_URL=postgresql://user@localhost:5433/revo_rate node packages/db/scripts/migrate-scratch.mjs
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

/** Same list as `SCRATCH_DATABASES` in src/seed-guard.ts (test/seed-guard.test.ts checks they match). */
export const SCRATCH_DATABASES = ['revo_rate', 'revo_test', 'revo_shots'];

function databaseName(url) {
  try {
    const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
    return name === '' ? null : name;
  } catch {
    return null;
  }
}

function main() {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) {
    console.error('E2E_DATABASE_URL is not set (e.g. postgresql://user@localhost:5433/revo_rate).');
    process.exit(1);
  }
  const name = databaseName(url);
  if (name === null || !SCRATCH_DATABASES.includes(name)) {
    console.error(
      `Refusing to migrate ${name ?? '(no database name)'}: only ${SCRATCH_DATABASES.join(', ')} are scratch databases.`,
    );
    process.exit(1);
  }
  const dbDir = resolve(import.meta.dirname, '..');
  const prisma = resolve(dbDir, 'node_modules/.bin/prisma');
  const run = (args) =>
    spawnSync(prisma, args, {
      cwd: dbDir,
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: url },
      shell: process.platform === 'win32',
    });
  // `migrate status` exits 1 while migrations are pending: that is information, not a failure.
  run(['migrate', 'status']);
  console.log(`\nDeploying migrations to database "${name}".`);
  const deploy = run(['migrate', 'deploy']);
  process.exit(deploy.status ?? 1);
}

const invoked = process.argv[1] ? realpathSync(resolve(process.argv[1])) : '';
if (invoked === realpathSync(import.meta.filename)) main();
