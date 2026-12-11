/**
 * Reading files of a cloned repo as plain text only (spec 4.3): regular files
 * inside the clone (no symlink anywhere on the path), under a size limit.
 */
import { lstat, readFile, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';

/** Source files are read up to this size. */
export const MAX_SOURCE_BYTES = 512 * 1024;

/** The clone's real path (symlinks in the temp dir path resolved, e.g. /var → /private/var on macOS). */
export function repoRoot(dir: string): Promise<string> {
  return realpath(dir);
}

/**
 * The file's text, or null when it is missing, not a regular file, a symlink
 * (or under a symlinked folder), or larger than `maxBytes`. `root` comes from
 * `repoRoot()`.
 */
export async function readRepoText(root: string, path: string, maxBytes: number): Promise<string | null> {
  const full = join(root, path);
  try {
    const stat = await lstat(full);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    const real = await realpath(full);
    if (real !== full || !real.startsWith(root + sep)) return null;
    return await readFile(real, 'utf8');
  } catch {
    return null;
  }
}
