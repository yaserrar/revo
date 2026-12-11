'use client';

import { Activity, Refresh2, SearchStatus } from 'iconsax-react';
import { parseAsNumberLiteral, useQueryState } from 'nuqs';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { HOTSPOT_WINDOW_DAYS, OWNERSHIP_DEPTHS, type OwnershipDepth } from '@revo/shared';
import { Panel } from '~/components/dashboard/panel';
import { EmptyState } from '~/components/shared/empty-state';
import { ErrorState } from '~/components/shared/error-state';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { useCodeHealth, useRefreshRepo } from '~/hooks/code-health';
import { formatInt, formatRelative, shortSha } from '~/lib/format';
import { ApiError } from '~/services/api/client';
import type { CodeHealthDto } from '~/types/code-health';
import { DependenciesView } from './dependencies';
import { HotspotsView } from './hotspots';
import { DepthToggle, OwnershipView } from './ownership';
import {
  REFRESH_MAX_WAIT_MS,
  REFRESH_QUEUED_TEXT,
  REFRESH_SLOW_TEXT,
  REFRESH_START_WAIT_MS,
  refreshProgress,
} from './refresh-progress';
import { useScrollToHashOnce } from '~/components/repos/scroll-to-hash';
import { ListSkeleton, ScanStateView } from './scan-state-view';

export type CodeHealthTabProps = { repoId: string; canEdit: boolean };

/** `?depth=1|2|3`, default 2 (left out of the URL), replaced in history. */
const depthParser = parseAsNumberLiteral(OWNERSHIP_DEPTHS)
  .withDefault(2)
  .withOptions({ history: 'replace', scroll: false });

/** "You can refresh again in 40 min." from a 429, else the server's sentence. */
function refreshErrorText(error: unknown): string {
  if (error instanceof ApiError && error.status === 429) {
    const wait = (error.details as { retryAfterSec?: number } | undefined)?.retryAfterSec ?? 60;
    return `You can refresh again in ${Math.ceil(wait / 60)} min.`;
  }
  return error instanceof ApiError ? error.message : 'The refresh did not start. Try again.';
}

/**
 * The tab's data and "Refresh now" (maintain+): a refresh queues a snapshot
 * and a scan, then the health query polls every 5 s until a scan started after
 * the request finishes or fails (at most 3 minutes). When no scan has started
 * after 30 s, polling stops and the tab says so.
 */
function useCodeHealthWithRefresh(repoId: string, depth: OwnershipDepth) {
  const mutation = useRefreshRepo(repoId);
  const [requestedAt, setRequestedAt] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const health = useCodeHealth(repoId, depth, requestedAt !== null);
  const progress = requestedAt && health.data ? refreshProgress(health.data, requestedAt) : null;
  const latest = useRef(progress);

  // A scan that started after the request finished or failed: polling stops.
  const [finished, setFinished] = useState<string | null>(null);
  if (progress === 'done' || progress === 'failed') {
    setRequestedAt(null);
    if (progress === 'done') setFinished(requestedAt);
  }
  useEffect(() => {
    latest.current = progress;
  }, [progress]);
  useEffect(() => {
    if (finished)
      toast.success('Scan finished', { description: 'Hotspots, ownership and dependencies are up to date.' });
  }, [finished]);

  useEffect(() => {
    if (!requestedAt) return;
    const startWait = setTimeout(() => {
      if (latest.current === 'waiting' || latest.current === null) {
        setRequestedAt(null);
        setNotice(REFRESH_QUEUED_TEXT);
      }
    }, REFRESH_START_WAIT_MS);
    const maxWait = setTimeout(() => {
      setRequestedAt(null);
      setNotice(REFRESH_SLOW_TEXT);
    }, REFRESH_MAX_WAIT_MS);
    return () => {
      clearTimeout(startWait);
      clearTimeout(maxWait);
    };
  }, [requestedAt]);

  const refresh = {
    start: () => {
      setNotice(null);
      mutation.mutate(undefined, { onSuccess: (queued) => setRequestedAt(queued.requestedAt) });
    },
    pending: mutation.isPending || requestedAt !== null,
    error: mutation.isError ? refreshErrorText(mutation.error) : null,
    notice,
  };
  return { health, refresh };
}

/** Sections Summary and Trends link to (`#hotspots`, `#dependencies`). */
const SECTION_ANCHORS = ['hotspots', 'dependencies'] as const;

type Refresh = ReturnType<typeof useCodeHealthWithRefresh>['refresh'];

function RefreshButton({ refresh }: { refresh: Refresh }) {
  return (
    <Button type="button" variant="outline" size="sm" disabled={refresh.pending} onClick={refresh.start}>
      <Refresh2 className={refresh.pending ? 'size-4 animate-spin motion-reduce:animate-none' : 'size-4'} />
      {refresh.pending ? 'Refreshing…' : 'Refresh now'}
    </Button>
  );
}

/** "Last scanned 3 hours ago at a1b2c3d (main) · 90 days of history · 812 commits" */
function scanFooter(data: CodeHealthDto): string | null {
  const code = data.code;
  if (!code.data || !code.dataAt) return null;
  const at = code.headSha
    ? ` at ${shortSha(code.headSha)}${code.defaultBranch ? ` (${code.defaultBranch})` : ''}`
    : '';
  const commits = `${formatInt(code.data.commits)} ${code.data.commits === 1 ? 'commit' : 'commits'}`;
  return `Last scanned ${formatRelative(code.dataAt)}${at} · ${HOTSPOT_WINDOW_DAYS} days of history · ${commits}${
    code.data.truncated ? ' (the first 10,000)' : ''
  }`;
}

function CodeHealthSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading code health">
      <Skeleton className="h-4 w-96 max-w-full" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-4 rounded-3xl border border-border bg-card p-5 shadow-card sm:p-6">
          <Skeleton className="h-7 w-40" />
          <ListSkeleton rows={4} />
        </div>
      ))}
    </div>
  );
}

/**
 * The Code health tab (spec 4.3, 4.4, 4.8): Hotspots (`id="hotspots"`),
 * Ownership, Dependencies (`id="dependencies"`) from the last nightly scan,
 * and "Refresh now" for Maintain and Admin. Not windowed: the scan covers
 * the last 90 days of history.
 */
export function CodeHealthTab({ repoId, canEdit }: CodeHealthTabProps) {
  const [depth, setDepth] = useQueryState('depth', depthParser);
  const { health, refresh } = useCodeHealthWithRefresh(repoId, depth);
  useScrollToHashOnce(health.data !== undefined, SECTION_ANCHORS);

  if (health.isPending) return <CodeHealthSkeleton />;
  if (health.isError)
    return (
      <ErrorState
        title="Code health did not load"
        error={health.error}
        onRetry={() => void health.refetch()}
      />
    );

  const data = health.data;
  const footer = scanFooter(data);
  const notScanned = (
    <EmptyState
      icon={SearchStatus}
      title="Not scanned yet"
      description="Revo has not scanned this repo yet. Scans run every night."
      action={canEdit ? <RefreshButton refresh={refresh} /> : undefined}
      headingLevel={3}
    />
  );
  const scanFailed = (kind: 'code' | 'dependencies') => (
    <ErrorState
      title="The last scan failed"
      message={data[kind].error ?? 'The scan stopped without saying why.'}
      onRetry={canEdit && !refresh.pending ? refresh.start : undefined}
      headingLevel={3}
    />
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs text-muted-foreground">
          {footer ?? 'Scans read the last 90 days of history every night.'}
        </p>
        {/* Before the first scan the Hotspots empty state carries the button. */}
        {canEdit && data.code.status !== 'never' ? <RefreshButton refresh={refresh} /> : null}
      </div>
      {refresh.error || refresh.notice ? (
        <p role="status" className={refresh.error ? 'text-sm text-bad-ink' : 'text-sm text-ink-soft'}>
          {refresh.error ?? refresh.notice}
        </p>
      ) : null}

      <div id="hotspots" className="scroll-mt-28">
        <Panel eyebrow="90 days of commits" title="Hotspots" labelledBy="hotspots-title">
          <ScanStateView
            state={data.code}
            label="Hotspots"
            never={notScanned}
            failed={scanFailed('code')}
            skeleton={<ListSkeleton />}
          >
            {(scan) => <HotspotsView scan={scan} />}
          </ScanStateView>
        </Panel>
      </div>

      <Panel
        eyebrow="Folders"
        title="Ownership"
        labelledBy="ownership-title"
        actions={
          data.code.data ? <DepthToggle value={depth} onChange={(d) => void setDepth(d)} /> : undefined
        }
      >
        <ScanStateView
          state={data.code}
          label="Ownership"
          never={
            <p className="text-sm text-muted-foreground">Ownership comes from the same scan as Hotspots.</p>
          }
          failed={<p className="text-sm text-muted-foreground">The last scan failed: see Hotspots above.</p>}
          skeleton={<ListSkeleton />}
        >
          {(scan) => <OwnershipView scan={scan} reviewBalance={data.reviewBalance} />}
        </ScanStateView>
      </Panel>

      <div id="dependencies" className="scroll-mt-28">
        <Panel eyebrow="Direct dependencies" title="Dependencies" labelledBy="dependencies-title">
          <ScanStateView
            state={data.dependencies}
            label="Dependencies"
            never={
              <EmptyState
                icon={Activity}
                title="Not checked yet"
                description="Revo checks direct dependencies for known vulnerabilities and newer versions every night."
                headingLevel={3}
              />
            }
            failed={scanFailed('dependencies')}
            skeleton={<ListSkeleton />}
          >
            {(deps) => <DependenciesView data={deps} />}
          </ScanStateView>
        </Panel>
      </div>
    </div>
  );
}
