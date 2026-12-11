import type { Queue } from 'bullmq';
import type { PrismaClient } from '@revo/db';
import type { GithubApp } from '@revo/github';
import type { DigestDeps } from '../digest/send';
import type { Logger } from '../logger';
import type { RepoCheckout, ScanEnv } from '../scan/checkout';

/** Everything the insights jobs need (injected, so tests run them against revo_test and the mock). */
export type InsightsDeps = {
  prisma: PrismaClient;
  github: GithubApp;
  /** The insights queue itself: the ticks add repo jobs to it (and clear a finished weekly digest job). */
  queue: Pick<Queue, 'addBulk' | 'getJobState' | 'remove'>;
  checkout: RepoCheckout;
  /** fetch for OSV, the package registries and Slack (injected in tests). */
  http: typeof fetch;
  scanEnv: ScanEnv;
  digest: DigestDeps;
  log: Logger;
  /** Links in digests: `${appUrl}/prs/<id>`, `/repos/<id>`, unsubscribe. */
  appUrl: string;
};
