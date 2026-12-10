import type { InstallationDto, RepoPermission } from '@revo/shared';
import type { RepoRowDto } from './repo';

/** The repo page shell (GET /api/repos/[id]). */
export type RepoPageDto = {
  /** Same shape and numbers as a GET /api/repos row, so the page and the table always agree. */
  repo: RepoRowDto;
  installation: InstallationDto;
  /** The user's GitHub role on the repo. */
  permission: RepoPermission;
  /** The user may change the settings (Maintain or Admin). */
  canEdit: boolean;
  /** The score under which the GitHub check fails (RepoSettings.threshold). */
  threshold: number;
  /** Who pays for Claude, worded like the settings page meta. */
  paidBy: string;
};

/** Enough to name the repo page before its data loads (from the server page). */
export type RepoHead = { id: string; fullName: string; owner: string; name: string };
