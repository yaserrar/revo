/**
 * Mock package registries (spec 4.8): npm `GET /npm/:name/latest` (scoped
 * names arrive as `@scope%2Fname`) and PyPI `GET /pypi/pypi/:name/json`; an
 * unknown package answers 404. Point the worker at them with
 * `NPM_REGISTRY_URL=http://localhost:4830/npm PYPI_URL=http://localhost:4830/pypi`.
 *
 * `POST /__mock/registry {latest?: {name: version | null}, pypi?: {name:
 * version | null}, reset?: true}` changes the answers (null removes a package,
 * `reset` restores the defaults first).
 */
import type { MockRoute } from '../router';

/** Latest npm versions known by default: the seed's vulnerable pins and the scan fixture's packages. */
export const DEFAULT_NPM_LATEST: Readonly<Record<string, string>> = {
  lodash: '4.17.21',
  jsonwebtoken: '9.0.2',
  express: '5.1.0',
  zod: '4.6.5',
  react: '19.2.8',
  'react-dom': '19.2.8',
  next: '16.3.8',
  typescript: '5.9.3',
  vitest: '5.1.1',
  '@types/node': '24.19.2',
  '@types/lodash': '4.17.20',
};

/** Latest PyPI versions known by default. */
export const DEFAULT_PYPI_LATEST: Readonly<Record<string, string>> = {
  requests: '2.32.5',
  django: '5.2.8',
  flask: '3.1.2',
};

type Answers = Map<string, string>;

/** `{name: version | null}` (or absent) as entries; null when the body is not that shape. */
function changesOf(changes: unknown): [string, string | null][] | null {
  if (changes === undefined) return [];
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return null;
  const entries = Object.entries(changes);
  return entries.every(([, v]) => v === null || (typeof v === 'string' && v.length > 0))
    ? (entries as [string, string | null][])
    : null;
}

function apply(answers: Answers, changes: [string, string | null][], normalise: (name: string) => string) {
  for (const [name, version] of changes) {
    if (version === null) answers.delete(normalise(name));
    else answers.set(normalise(name), version);
  }
}

/** PyPI names compare case-insensitively, with `-`, `_` and `.` alike (PEP 503). */
const pypiName = (name: string) => name.toLowerCase().replace(/[-_.]+/g, '-');

export function registryRoutes(): MockRoute[] {
  const npm: Answers = new Map(Object.entries(DEFAULT_NPM_LATEST));
  const pypi: Answers = new Map(Object.entries(DEFAULT_PYPI_LATEST).map(([n, v]) => [pypiName(n), v]));
  return [
    {
      method: 'POST',
      path: '/__mock/registry',
      handler: ({ body }) => {
        const b = body as unknown as { latest?: unknown; pypi?: unknown; reset?: unknown };
        const npmChanges = changesOf(b.latest);
        const pypiChanges = changesOf(b.pypi);
        if (!npmChanges || !pypiChanges)
          return {
            status: 422,
            json: { message: 'latest and pypi must map package names to versions or null' },
          };
        if (b.reset === true || b.reset === 'true') {
          npm.clear();
          for (const [n, v] of Object.entries(DEFAULT_NPM_LATEST)) npm.set(n, v);
          pypi.clear();
          for (const [n, v] of Object.entries(DEFAULT_PYPI_LATEST)) pypi.set(pypiName(n), v);
        }
        apply(npm, npmChanges, (n) => n);
        apply(pypi, pypiChanges, pypiName);
        return { json: { npm: Object.fromEntries(npm), pypi: Object.fromEntries(pypi) } };
      },
    },
    {
      method: 'GET',
      path: '/npm/:name/latest',
      handler: ({ params }) => {
        const version = npm.get(params.name!);
        return version
          ? { json: { name: params.name, version } }
          : { status: 404, json: { error: 'Not found' } };
      },
    },
    {
      method: 'GET',
      path: '/pypi/pypi/:name/json',
      handler: ({ params }) => {
        const version = pypi.get(pypiName(params.name!));
        return version
          ? { json: { info: { name: params.name, version } } }
          : { status: 404, json: { message: 'Not Found' } };
      },
    },
  ];
}
