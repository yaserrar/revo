/**
 * Just enough semver for "how far behind" (spec 4.8): the first three numeric
 * parts, pre-releases ignored. Pure.
 */
import type { OutdatedLevel } from '@revo/shared';

export type Version = { major: number; minor: number; patch: number; prerelease: boolean };

/** `4.17.20`, `v1.2`, `2.0.0-rc.1`, `1.2.3.post1` (PyPI); null for anything else. */
export function parseVersion(raw: string): Version | null {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(.*)$/.exec(raw.trim());
  if (!match) return null;
  const rest = match[4] ?? '';
  return {
    major: Number(match[1]),
    minor: Number(match[2] ?? 0),
    patch: Number(match[3] ?? 0),
    // npm `-rc.1`, PyPI `a1`, `b2`, `rc1`, `.dev0`; `.post1` and build metadata are releases.
    prerelease: /^(?:-|\.?(?:a|b|rc|alpha|beta|pre|dev)\d*)/i.test(rest),
  };
}

/** major | minor | patch when `latest` is ahead of `installed`; null when not, unknown, or latest is a pre-release. */
export function outdatedLevel(installed: string | null, latest: string | null): OutdatedLevel | null {
  if (!installed || !latest) return null;
  const a = parseVersion(installed);
  const b = parseVersion(latest);
  if (!a || !b || b.prerelease) return null;
  if (b.major !== a.major) return b.major > a.major ? 'major' : null;
  if (b.minor !== a.minor) return b.minor > a.minor ? 'minor' : null;
  return b.patch > a.patch ? 'patch' : null;
}
