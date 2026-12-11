'use client';

import { DocumentText } from 'iconsax-react';
import Link from 'next/link';
import { RANGE_LABELS, type ImpactKind, type InsightRange } from '@revo/shared';
import { SeverityChip } from '~/components/revo/chips';
import { SEVERITY_CLASSES } from '~/components/revo/tone';
import { EmptyState } from '~/components/shared/empty-state';
import { ErrorState } from '~/components/shared/error-state';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { useImpactFindings } from '~/hooks/repo-insights';
import { formatRelative, shortSha } from '~/lib/format';
import { cn } from '~/lib/utils';
import type { ImpactFindingDto } from '~/types/repo-insights';
import { laterText } from './insight-text';

const EMPTY: Record<ImpactKind, string> = {
  fixed: 'No problem was fixed by a later push in the last',
  dismissed: 'No problem was dismissed in the last',
  open: 'No problem is still open from the last',
};

/**
 * One list behind the impact equation (fixed, dismissed or open), 10 at a time
 * with "Show more". `enabled` false (a closed list) fetches nothing.
 */
export function ImpactList({
  repoId,
  range,
  kind,
  enabled = true,
}: {
  repoId: string;
  range: InsightRange;
  kind: ImpactKind;
  enabled?: boolean;
}) {
  const list = useImpactFindings(repoId, range, kind, enabled);
  if (!enabled) return null;
  if (list.isPending)
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading the problems">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
    );
  if (list.isError)
    return <ErrorState error={list.error} headingLevel={4} onRetry={() => void list.refetch()} />;
  const items = list.data.pages.flatMap((p) => p.items);
  if (items.length === 0)
    return (
      <EmptyState
        icon={DocumentText}
        title="Nothing here"
        description={`${EMPTY[kind]} ${RANGE_LABELS[range]}.`}
        headingLevel={4}
      />
    );
  const now = new Date();
  return (
    <div className="space-y-3">
      <ol className="space-y-3">
        {items.map((f) => (
          <ImpactFindingCard key={f.id} finding={f} kind={kind} now={now} />
        ))}
      </ol>
      {list.hasNextPage ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => void list.fetchNextPage()}
          disabled={list.isFetchingNextPage}
        >
          {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </Button>
      ) : null}
    </div>
  );
}

function statusText(f: ImpactFindingDto, kind: ImpactKind, now: Date): string {
  if (kind === 'fixed') {
    const later = f.resolvedAt ? ` · ${laterText(f.foundAt, f.resolvedAt)}` : '';
    return f.resolvedSha ? `Fixed in ${shortSha(f.resolvedSha)}${later}` : `Fixed${later}`;
  }
  if (kind === 'dismissed')
    return f.resolvedAt ? `Thread resolved ${formatRelative(f.resolvedAt, now)}` : 'Voted Wrong';
  return `Open since ${formatRelative(f.foundAt, now)}`;
}

const fileLine = (f: ImpactFindingDto) =>
  `${f.file}:${f.lineStart === f.lineEnd ? f.lineStart : `${f.lineStart}–${f.lineEnd}`}`;

/** A compact finding card: severity rail, title, file:line, what happened and the PR that raised it. */
function ImpactFindingCard({
  finding: f,
  kind,
  now,
}: {
  finding: ImpactFindingDto;
  kind: ImpactKind;
  now: Date;
}) {
  const severity = f.severity;
  return (
    <li className="relative min-w-0 overflow-hidden rounded-2xl border border-border bg-card py-3.5 pr-4 pl-5">
      <span
        aria-hidden="true"
        className={cn('absolute inset-y-0 left-0 w-1', SEVERITY_CLASSES[severity].dot)}
      />
      <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1.5">
        <SeverityChip severity={severity} />
        <p className="min-w-0 flex-1 text-[15px] leading-snug font-medium break-words">{f.title}</p>
      </div>
      <p className="mt-1.5 font-mono text-xs break-all text-ink-soft" title={fileLine(f)}>
        {fileLine(f)}
      </p>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{statusText(f, kind, now)}</span>
        <Link
          href={`/prs/${encodeURIComponent(f.pr.id)}?review=${encodeURIComponent(f.reviewId)}`}
          className="hit-area min-w-0 truncate rounded-sm text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          #{f.pr.number} {f.pr.title}
        </Link>
      </p>
    </li>
  );
}
