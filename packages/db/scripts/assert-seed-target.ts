/**
 * Stops `db:reset` before `prisma migrate reset` wipes a database the seed
 * would refuse (spec §0): the reset drops every table first, so the seed's own
 * guard would run too late.
 */
import { assertSeedTarget } from '../src/seed-guard';

assertSeedTarget(process.env.DATABASE_URL);
