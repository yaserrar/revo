import type { PrismaClient } from './generated/prisma/client';

/** Webhook log rows are kept this long (idempotency and debugging need days, not months). */
export const WEBHOOK_DELIVERY_RETENTION_DAYS = 30;

/** Deletes webhook log rows older than the retention period. Returns how many went. */
export async function pruneWebhookDeliveries(
  prisma: Pick<PrismaClient, 'webhookDelivery'>,
  now = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - WEBHOOK_DELIVERY_RETENTION_DAYS * 24 * 3600_000);
  const { count } = await prisma.webhookDelivery.deleteMany({ where: { receivedAt: { lt: cutoff } } });
  return count;
}

/** Daily repo snapshots are kept this long (sparklines need at most 90 days; a year shows history). */
export const REPO_SNAPSHOT_RETENTION_DAYS = 400;

/** Deletes snapshots older than the retention period (by their day). Returns how many went. */
export async function pruneRepoSnapshots(
  prisma: Pick<PrismaClient, 'repoSnapshot'>,
  now = new Date(),
): Promise<number> {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const cutoff = new Date(today - REPO_SNAPSHOT_RETENTION_DAYS * 24 * 3600_000);
  const { count } = await prisma.repoSnapshot.deleteMany({ where: { day: { lt: cutoff } } });
  return count;
}
