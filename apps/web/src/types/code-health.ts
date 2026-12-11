import type {
  CodeScanData,
  DependencyScanData,
  HotspotFile,
  OwnershipFolder,
  ScanStatus,
} from '@revo/shared';

/**
 * One stored scan (RepoScan row) as the Code health tab reads it. `never` = no
 * scan yet. `data` keeps the last good result while a scan runs or after one
 * fails (spec 4.3).
 */
export type ScanStateDto<T> = {
  status: ScanStatus | 'never';
  /** 'schedule' or 'manual'; null when never scanned. */
  trigger: string | null;
  headSha: string | null;
  defaultBranch: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** When `data` was produced. */
  dataAt: string | null;
  error: string | null;
  data: T | null;
};

/** Confirmed Revo findings on a hotspot file in the last 90 days. */
export type HotspotFindingsDto = {
  /** Distinct problems (one per PR and title). */
  count: number;
  /** Up to 3 PRs with them, most recent first. */
  prs: { id: string; number: number; title: string }[];
};

export type HotspotDto = HotspotFile & { findings: HotspotFindingsDto };

/** The code scan for the tab: hotspots with their findings, and the ownership folders at one depth. */
export type CodeScanViewDto = Pick<CodeScanData, 'thresholds' | 'commits' | 'truncated' | 'since'> & {
  hotspots: HotspotDto[];
  /** Folders at the requested depth (`?depth=`), risk order, untouched folders left out. */
  folders: OwnershipFolder[];
  /** GitHub avatars of the owners' logins, from the repo's pull requests. */
  avatars: Record<string, string>;
};

export type ReviewBalanceDto = { login: string; given: number; received: number };

/** GET /api/repos/[id]/health?depth= */
export type CodeHealthDto = {
  /** Maintain or Admin: may press "Refresh now". */
  canEdit: boolean;
  code: ScanStateDto<CodeScanViewDto>;
  dependencies: ScanStateDto<DependencyScanData>;
  /** Fixed 30-day window (Code health is not windowed). Alphabetical. */
  reviewBalance: ReviewBalanceDto[];
};

/** POST /api/repos/[id]/refresh (202). */
export type RefreshQueuedDto = {
  queued: { kind: 'snapshot' | 'scan'; jobId: string }[];
  /** Server time of the request: a scan that starts after it is this refresh's. */
  requestedAt: string;
};
