import 'server-only';
import type { RepoCheck, ReviewCheckResult } from '@revo/db';
import type { RepoCheckDto, ReviewCheckResultDto } from '@revo/shared';

/** `failedRecent`: failed results among the check's last results (one per review). */
export function presentCheck(c: RepoCheck, failedRecent: { failed: number; of: number }): RepoCheckDto {
  return {
    id: c.id,
    repoId: c.repoId,
    name: c.name,
    instructions: c.instructions,
    mode: c.mode,
    position: c.position,
    failedRecent,
    updatedAt: c.updatedAt.toISOString(),
  };
}

export function presentCheckResult(r: ReviewCheckResult): ReviewCheckResultDto {
  return {
    id: r.id,
    checkId: r.checkId,
    name: r.name,
    mode: r.mode,
    status: r.status,
    reason: r.reason,
    file: r.file,
    line: r.line,
  };
}
