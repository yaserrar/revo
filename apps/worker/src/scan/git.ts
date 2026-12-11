/**
 * Runs git for repo scans (spec 4.3): never through a shell, with a minimal
 * environment (no inherited config, no prompts, no LFS), flags that keep repo
 * content from running anything (hooks, fsmonitor, filters), a timeout and an
 * abort signal that kill git and its helpers together.
 */
import { spawn } from 'node:child_process';
import { devNull } from 'node:os';

/** Later git commands (log, rev-parse) get this long each; the clone has SCAN_TIMEOUT_MS. */
export const GIT_COMMAND_TIMEOUT_MS = 60_000;

/** Output kept from one git command (a 10,000-commit `git log --numstat` stays well under it). */
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

/**
 * Config for every scan command: no hooks, no fsmonitor, no file:// transport,
 * no LFS filters. Passed with `-c` (never written to .git/config).
 */
export const SAFE_GIT_CONFIG = [
  'core.hooksPath=/dev/null',
  'core.fsmonitor=false',
  'protocol.file.allow=never',
  'filter.lfs.smudge=',
  'filter.lfs.process=',
  'filter.lfs.required=false',
  // Paths in `git log --numstat` stay readable (only tabs, newlines, quotes and backslashes get quoted).
  'core.quotePath=false',
] as const;

/** `git -c k=v … <args>`: the safe config in front of a command's own arguments. */
export function safeGitArgs(args: readonly string[], config: readonly string[] = SAFE_GIT_CONFIG): string[] {
  return [...config.flatMap((c) => ['-c', c]), ...args];
}

/**
 * The whole environment of a git process: nothing inherited but PATH, so no
 * user or system config, credential helper or askpass can take part.
 * `extraHeader` (the clone's `Authorization` header) goes through git's
 * environment config, never argv, the URL or .git/config, and is scoped to
 * `extraHeader.baseUrl` (`http.<baseUrl>/.extraHeader`), so a redirect to
 * another host never receives it.
 */
export function gitEnv(
  input: { home?: string; extraHeader?: { baseUrl: string; value: string } } = {},
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    HOME: input.home ?? devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: devNull,
    GIT_TERMINAL_PROMPT: '0',
    GIT_LFS_SKIP_SMUDGE: '1',
    LC_ALL: 'C',
  };
  if (input.extraHeader) {
    env.GIT_CONFIG_COUNT = '1';
    env.GIT_CONFIG_KEY_0 = `http.${input.extraHeader.baseUrl.replace(/\/+$/, '')}/.extraHeader`;
    env.GIT_CONFIG_VALUE_0 = input.extraHeader.value;
  }
  return env;
}

export type GitRunOptions = {
  cwd?: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type GitResult = { stdout: string; stderr: string };

/** Spawns git (`args` without the leading `git`). Injected in tests to watch argv and env. */
export type GitRunner = (args: string[], options: GitRunOptions) => Promise<GitResult>;

/** A git command that failed, timed out or was aborted. `stderr` is git's own text (no code, no token). */
export class GitError extends Error {
  constructor(
    message: string,
    readonly details: { exitCode: number | null; stderr: string; timedOut: boolean; aborted: boolean },
  ) {
    super(message);
    this.name = 'GitError';
  }
}

/**
 * The real runner: `spawn('git', args)` without a shell, in its own process
 * group so a timeout or an abort also stops git's helpers (remote-https,
 * index-pack) before the temp dir is removed.
 */
export const runGit: GitRunner = (args, { cwd, env, timeoutMs, signal }) =>
  new Promise<GitResult>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new GitError('git was aborted', { exitCode: null, stderr: '', timedOut: false, aborted: true }));
      return;
    }
    const child = spawn('git', args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let outBytes = 0;
    let timedOut = false;
    let aborted = false;
    let tooLarge = false;

    const killGroup = () => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup();
    }, timeoutMs);
    const onAbort = () => {
      aborted = true;
      killGroup();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > MAX_OUTPUT_BYTES) {
        tooLarge = true;
        killGroup();
        return;
      }
      out.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (err.length < 64) err.push(chunk);
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(
        new GitError(`git could not start: ${e.message}`, { exitCode: null, stderr: '', timedOut, aborted }),
      );
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      const stderr = Buffer.concat(err).toString('utf8');
      if (code === 0 && !timedOut && !aborted && !tooLarge) {
        resolve({ stdout: Buffer.concat(out).toString('utf8'), stderr });
        return;
      }
      const reason = timedOut
        ? `git timed out after ${Math.round(timeoutMs / 1000)} s`
        : aborted
          ? 'git was aborted'
          : tooLarge
            ? 'git printed more than the scan reads'
            : `git exited with code ${code}`;
      reject(new GitError(reason, { exitCode: code, stderr, timedOut, aborted }));
    });
  });

/** First meaningful line of git's stderr, for logs (never stored for users). */
export function gitStderrLine(err: unknown): string | null {
  if (!(err instanceof GitError)) return null;
  const line = err.details.stderr
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith('Cloning into'));
  return line ? line.slice(0, 300) : null;
}
