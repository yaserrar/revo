import type { DeliveryStatus, DigestChannel } from '@revo/shared';

/** GET|PUT /api/repos/[id]/digest. The Slack webhook URL never leaves the server. */
export type DigestSettingsDto = {
  enabled: boolean;
  channel: DigestChannel;
  recipients: string[];
  /** ISO weekday, 1 = Monday. */
  weekday: number;
  /** Digests go out at this hour (UTC) on `weekday`. */
  hourUtc: number;
  slack: { saved: boolean; hint: string | null };
  lastSentAt: string | null;
  lastError: string | null;
  /** The latest "Send a test". */
  lastTest: { status: DeliveryStatus; at: string; error: string | null } | null;
  /** Maintain or Admin: may change the settings and send tests. */
  canEdit: boolean;
  /** True once the settings were saved (a test digest needs them). */
  saved: boolean;
};

/** GET /api/repos/[id]/digest/preview: this week's digest as the email reads. */
export type DigestPreviewDto = { subject: string; html: string; text: string };

/** POST /api/repos/[id]/digest/test (202). */
export type DigestTestQueuedDto = { jobId: string };
