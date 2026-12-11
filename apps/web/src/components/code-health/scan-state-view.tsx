'use client';

import type { ReactNode } from 'react';
import { Skeleton } from '~/components/ui/skeleton';
import { formatRelative } from '~/lib/format';
import type { ScanStateDto } from '~/types/code-health';

const timeFmt = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });

/** "Scanning since 03:02…" while running, "Waiting for the worker…" while queued, else null. */
export function scanProgressText(state: ScanStateDto<unknown>): string | null {
  if (state.status === 'running')
    return state.startedAt ? `Scanning since ${timeFmt.format(new Date(state.startedAt))}…` : 'Scanning…';
  if (state.status === 'queued') return 'Waiting for the worker…';
  return null;
}

/**
 * One section's view of a stored scan (spec 4.3): nothing yet (`never`), a
 * failure (`failed`, with the last good data under it when there is some),
 * a scan in progress (the previous data dimmed and busy, or a skeleton), or
 * the data.
 */
export function ScanStateView<T>({
  state,
  label,
  never,
  failed,
  skeleton,
  children,
}: {
  state: ScanStateDto<T>;
  /** Names the busy region ("Hotspots"). */
  label: string;
  /** Shown before the first scan. */
  never: ReactNode;
  /** Shown when the last scan failed. */
  failed: ReactNode;
  skeleton: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (state.status === 'never') return <>{never}</>;
  const progress = scanProgressText(state);
  const data = state.data;
  if (progress)
    return (
      <div className="space-y-4">
        <p role="status" className="flex items-center gap-2 text-sm text-ink-soft">
          <span className="relative flex size-2" aria-hidden="true">
            <span className="absolute inset-0 animate-ping rounded-full bg-accent-brand opacity-50 motion-reduce:animate-none" />
            <span className="relative size-2 rounded-full bg-accent-brand" />
          </span>
          {progress}
        </p>
        {data === null ? (
          <div aria-busy="true" aria-label={`Loading ${label.toLowerCase()}`}>
            {skeleton}
          </div>
        ) : (
          <div aria-busy="true" aria-label={label} className="opacity-60">
            {children(data)}
          </div>
        )}
      </div>
    );
  if (state.status === 'failed')
    return (
      <div className="space-y-5">
        {failed}
        {data !== null ? (
          <>
            <p className="font-mono text-xs text-muted-foreground">
              From the last good scan
              {state.dataAt ? `, ${formatRelative(state.dataAt)}` : ''}:
            </p>
            {children(data)}
          </>
        ) : null}
      </div>
    );
  // A finished scan whose stored data no longer reads counts as no scan.
  if (data === null) return <>{never}</>;
  return <>{children(data)}</>;
}

/** Skeleton rows of a list. */
export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 rounded-xl" />
      ))}
    </div>
  );
}
