/**
 * Clone of a repo for a scan (spec 4.3): the size gate (`getRepository`), then a
 * shallow clone of the default branch into a temp dir with a contents:read
 * installation token passed through git's environment config (never argv, the
 * URL, logs or .git/config). `cleanup()` removes the temp dir; a failed
 * checkout removes it itself, also on timeout and abort. `fixtureDir`
 * (SCAN_FIXTURE_DIR, tests only) copies a local repository instead of cloning
 * from GitHub, still after the size gate.
 */
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { getRepository, repoRef, type GithubApp } from '@revo/github';
import type { Logger } from '../logger';
import {
  GIT_COMMAND_TIMEOUT_MS,
  GitError,
  gitEnv,
  gitStderrLine,
  runGit,
  SAFE_GIT_CONFIG,
  safeGitArgs,
  type GitRunner,
} from './git';

export type CheckoutResult = {
  dir: string;
  headSha: string;
  defaultBranch: string;
  cleanup: () => Promise<void>;
};

export type RepoCheckout = (input: {
  repoFullName: string;
  installationGithubId: number;
  repoGithubId: number;
  since: Date;
  signal: AbortSignal;
}) => Promise<CheckoutResult>;

/** Scan settings from the worker environment (`scanEnv(env)` in env.ts). */
export type ScanEnv = {
  maxRepoMb: number;
  timeoutMs: number;
  osvApiUrl: string;
  npmRegistryUrl: string;
  pypiUrl: string;
};

export type GitCheckoutDeps = {
  github: GithubApp;
  apiUrl: string;
  maxRepoMb: number;
  timeoutMs: number;
  log: Logger;
  /** SCAN_FIXTURE_DIR: copy this local repo instead of cloning (tests only). */
  fixtureDir?: string;
  /** Runs git; tests wrap the real runner to watch argv and env. */
  git?: GitRunner;
};

/**
 * A scan that cannot succeed by trying again (repo too large, gone, empty,
 * clone refused or too slow). Its message is shown on the Code health tab.
 */
export class ScanRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScanRefusedError';
  }
}

/**
 * Where repos are cloned from, derived from the API URL: api.github.com →
 * https://github.com, GitHub Enterprise `https://host/api/v3` → `https://host`,
 * anything else (the mock, a local test server) as given.
 */
export function cloneBaseUrl(apiUrl: string): string {
  const url = apiUrl.replace(/\/+$/, '');
  if (/^https:\/\/api\.github\.com$/i.test(url)) return 'https://github.com';
  return url.replace(/\/api\/v3$/i, '');
}

/** `Authorization: Basic …` for git over HTTPS with an installation token. */
export function basicAuthHeader(token: string): string {
  return `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`;
}

/** git's answer when `--shallow-since` selects no commit (no push in the window). */
export function isEmptyShallowWindow(err: unknown): boolean {
  return (
    err instanceof GitError &&
    /no commits selected for shallow requests|error processing shallow info/i.test(err.details.stderr)
  );
}

/** git could not reach the server (worth a retry), as opposed to a refusal. */
export function isGitNetworkError(err: unknown): boolean {
  return (
    err instanceof GitError &&
    !err.details.timedOut &&
    !err.details.aborted &&
    /could not resolve host|failed to connect|connection (?:timed out|reset|refused)|early eof|the remote end hung up unexpectedly|returned error: 5\d\d|ssl_connect|gnutls|tls connection|unable to access/i.test(
      err.details.stderr,
    ) &&
    !/returned error: 4\d\d|authentication failed|not found|repository .* does not exist/i.test(
      err.details.stderr,
    )
  );
}

function tooLargeMessage(maxRepoMb: number): string {
  return `This repo is larger than ${maxRepoMb} MB, so Revo does not scan it.`;
}

export function createGitCheckout(deps: GitCheckoutDeps): RepoCheckout {
  const git = deps.git ?? runGit;

  return async ({ repoFullName, installationGithubId, repoGithubId, since, signal }) => {
    const ref = repoRef(repoFullName);
    const octokit = await deps.github.installation(installationGithubId);
    const info = await getRepository(octokit, ref);
    if (info.size > deps.maxRepoMb * 1024) throw new ScanRefusedError(tooLargeMessage(deps.maxRepoMb));

    const root = await mkdtemp(join(tmpdir(), 'revo-scan-'));
    const cleanup = () => rm(root, { recursive: true, force: true });
    try {
      const home = join(root, 'home');
      await mkdir(home);
      const dir = join(root, 'repo');

      let source: string;
      let config: readonly string[] = SAFE_GIT_CONFIG;
      let env: NodeJS.ProcessEnv;
      if (deps.fixtureDir) {
        // Tests only: a trusted local repository, which needs the file transport.
        source = resolve(deps.fixtureDir);
        config = SAFE_GIT_CONFIG.map((c) =>
          c.startsWith('protocol.file.allow=') ? 'protocol.file.allow=always' : c,
        );
        env = gitEnv({ home });
      } else {
        const { token } = await deps.github.installationToken(installationGithubId, {
          repositoryIds: [repoGithubId],
          permissions: { contents: 'read' },
        });
        const baseUrl = cloneBaseUrl(deps.apiUrl);
        source = `${baseUrl}/${ref.owner}/${ref.repo}.git`;
        env = gitEnv({ home, extraHeader: { baseUrl, value: basicAuthHeader(token) } });
      }

      const clone = (window: string) =>
        git(
          safeGitArgs(
            [
              'clone',
              '--no-tags',
              '--single-branch',
              '--no-recurse-submodules',
              ...(deps.fixtureDir ? ['--no-local'] : []),
              window,
              '--',
              source,
              dir,
            ],
            config,
          ),
          { cwd: root, env, timeoutMs: deps.timeoutMs, signal },
        );

      try {
        await clone(`--shallow-since=${since.toISOString()}`);
      } catch (err) {
        if (!isEmptyShallowWindow(err)) throw err;
        // Nothing was pushed since `since`: the newest commit is enough for the
        // dependency scan, and the history comes out empty.
        await rm(dir, { recursive: true, force: true });
        await clone('--depth=1');
      }

      const later = { cwd: dir, env: gitEnv({ home }), timeoutMs: GIT_COMMAND_TIMEOUT_MS, signal };
      const headSha = (await git(safeGitArgs(['rev-parse', 'HEAD']), later)).stdout.trim();
      const branch = (await git(safeGitArgs(['rev-parse', '--abbrev-ref', 'HEAD']), later)).stdout.trim();
      deps.log.debug(
        { repo: repoFullName, headSha, fixture: Boolean(deps.fixtureDir) },
        'scan checkout ready',
      );
      return { dir, headSha, defaultBranch: branch || info.defaultBranch, cleanup };
    } catch (err) {
      await cleanup();
      throw describeCloneError(err, deps, repoFullName);
    }
  };

  function describeCloneError(err: unknown, d: GitCheckoutDeps, repoFullName: string): unknown {
    if (!(err instanceof GitError) || isGitNetworkError(err)) return err;
    d.log.warn({ repo: repoFullName, stderr: gitStderrLine(err) }, 'scan clone failed');
    if (err.details.timedOut)
      return new ScanRefusedError(
        `The clone took longer than ${Math.round(d.timeoutMs / 1000)} s, so Revo stopped the scan.`,
      );
    if (err.details.aborted) return new ScanRefusedError('The scan was stopped before the clone finished.');
    if (
      /remote branch .* not found|ambiguous argument 'HEAD'|unknown revision|does not have any commits/i.test(
        err.details.stderr,
      )
    )
      return new ScanRefusedError('This repo has no commits on its default branch yet.');
    return new ScanRefusedError('Revo could not clone this repo from GitHub.');
  }
}
