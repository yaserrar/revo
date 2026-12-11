'use client';

import { ExportSquare, TickCircle } from 'iconsax-react';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { METRICS, RANGE_LABELS, type InsightRange } from '@revo/shared';
import { Panel } from '~/components/dashboard/panel';
import { HowCounted, metricRows } from '~/components/overview/how-counted';
import { BarSeriesChart } from '~/components/revo/charts';
import { ScoreBadge } from '~/components/revo/score-badge';
import { Button } from '~/components/ui/button';
import { useRepoFlow } from '~/hooks/repo-insights';
import { formatInt } from '~/lib/format';
import { cn } from '~/lib/utils';
import type { RepoFlowDto, StalePrDto } from '~/types/repo-insights';
import { FIRST_REVIEW_HELP, firstReviewParts, mergeParts, NO_STALE_PRS, plural } from './insight-text';
import { RepoInsightError } from './repo-insight-error';
import { FlowSkeleton } from './repo-page-skeleton';

/** Stale PRs shown before "Show more". */
const STALE_SHOWN = 10;

/**
 * Flow tab (spec 4.2): time to the first human review and to merge as text,
 * PR sizes, opened and merged per day or week, and the stale PRs now.
 */
export function FlowTab({ repoId, range }: { repoId: string; range: InsightRange }) {
  const flow = useRepoFlow(repoId, range);
  if (flow.isPending) return <FlowSkeleton />;
  if (flow.isError) return <RepoInsightError error={flow.error} onRetry={() => void flow.refetch()} />;
  const data = flow.data;
  const loading = flow.isPlaceholderData;
  const span = RANGE_LABELS[data.range];
  return (
    <div className={cn('space-y-4 transition-opacity', loading && 'opacity-70')} aria-busy={loading}>
      <h2 className="sr-only">Flow</h2>
      <Panel eyebrow="Review and merge" title={`Pull request flow · ${span}`} labelledBy="flow-times-title">
        <div className="space-y-3">
          <Figure
            parts={firstReviewParts(data.firstReview, data.range)}
            title={METRICS.timeToFirstReview.definition}
          />
          <Figure parts={mergeParts(data.merge, data.range)} title={METRICS.timeToMerge.definition} />
          <p className="text-xs text-muted-foreground">{FIRST_REVIEW_HELP}</p>
        </div>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <SizesPanel data={data} />
        <PerBucketPanel data={data} />
      </div>
      <StalePanel stale={data.stale} />
      <HowCounted
        rows={metricRows(['timeToFirstReview', 'timeToMerge', 'stalePrs'])}
        note={`Days are UTC. The last ${span} end now (today counts as a day). Sizes count lines added and deleted in PRs opened in the window. Stale PRs are counted now, whatever the window.`}
      />
    </div>
  );
}

/**
 * One figure as text: its label, then the numbers separated by dots. A number
 * never breaks inside ("17 h for the slowest 10%" stays whole) and each dot
 * stays at the end of its line, so a wrapped line never starts with one.
 */
function Figure({ parts, title }: { parts: string[]; title: string }) {
  const last = parts.length - 1;
  return (
    <p className="text-base leading-relaxed text-ink-soft" title={title}>
      {parts.map((p, i) => (
        <Fragment key={`${i}-${p}`}>
          <span className={i === 0 ? 'font-medium text-foreground' : 'tabular whitespace-nowrap'}>
            {p}
            {i < last ? (
              <span aria-hidden="true" className="pr-1 pl-2 font-normal text-muted-foreground">
                ·
              </span>
            ) : null}
          </span>
          {i < last ? ' ' : null}
        </Fragment>
      ))}
    </p>
  );
}

function SizesPanel({ data }: { data: RepoFlowDto }) {
  const total = data.sizes.reduce((n, s) => n + s.prs, 0);
  const labels = new Map<string, string>(data.sizes.map((s) => [s.bucket, s.label]));
  const largest = data.sizes.reduce((a, b) => (b.prs > a.prs ? b : a), data.sizes[0]!);
  const summary =
    total === 0
      ? `No PRs with sizes opened in the last ${RANGE_LABELS[data.range]}.`
      : `${plural(total, 'PR', 'PRs')} opened in the last ${RANGE_LABELS[data.range]}, most of them ${largest.label} lines.`;
  return (
    <Panel eyebrow="PR size" title="Lines changed" labelledBy="flow-sizes-title">
      <BarSeriesChart
        label="PRs opened per size, in lines added and deleted"
        summary={summary}
        data={data.sizes.map((s) => ({ bucket: s.bucket, prs: s.prs }))}
        bars={[{ key: 'prs', label: 'PRs' }]}
        xKey="bucket"
        xFormat={(v) => labels.get(v) ?? v}
        valueFormat={(v) => formatInt(v)}
        labels
        integer
        height={220}
      />
      {data.unknownSize > 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">
          {plural(data.unknownSize, 'PR has', 'PRs have')} no size yet (opened before Revo recorded sizes).
        </p>
      ) : null}
    </Panel>
  );
}

function PerBucketPanel({ data }: { data: RepoFlowDto }) {
  const opened = data.perBucket.reduce((n, b) => n + b.opened, 0);
  const merged = data.perBucket.reduce((n, b) => n + b.merged, 0);
  const unit = data.window.bucket === 'day' ? 'day' : 'week';
  return (
    <Panel eyebrow="Throughput" title={`PRs per ${unit}`} labelledBy="flow-per-bucket-title">
      <BarSeriesChart
        label={`PRs opened and merged per ${unit}`}
        summary={`${plural(opened, 'PR', 'PRs')} opened and ${formatInt(merged)} merged in the last ${RANGE_LABELS[data.range]}.`}
        data={data.perBucket}
        bars={[
          { key: 'opened', label: 'Opened' },
          { key: 'merged', label: 'Merged' },
        ]}
        bucket={data.window.bucket}
        valueFormat={(v) => formatInt(v)}
        integer
        height={220}
      />
    </Panel>
  );
}

function StalePanel({ stale }: { stale: StalePrDto[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? stale : stale.slice(0, STALE_SHOWN);
  return (
    <section id="stale" aria-labelledby="flow-stale-title" className="scroll-mt-28">
      <Panel
        as="div"
        eyebrow={METRICS.stalePrs.label}
        title="Waiting on someone"
        labelledBy="flow-stale-title"
        divided
        bodyClassName={stale.length === 0 ? undefined : 'p-0 sm:p-0 pt-0 sm:pt-0'}
      >
        {stale.length === 0 ? (
          <p className="flex items-start gap-2 text-sm text-ink-soft">
            <TickCircle className="mt-0.5 size-4 shrink-0 text-good-ink" aria-hidden="true" />
            {NO_STALE_PRS}
          </p>
        ) : (
          <>
            <ol className="divide-y divide-border">
              {shown.map((pr) => (
                <StaleRow key={pr.id} pr={pr} />
              ))}
            </ol>
            {stale.length > STALE_SHOWN ? (
              <div className="border-t border-border px-5 py-3 sm:px-6">
                <Button variant="outline" size="sm" onClick={() => setAll((v) => !v)}>
                  {all ? 'Show fewer' : `Show ${stale.length - STALE_SHOWN} more`}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Panel>
    </section>
  );
}

/** One stale PR: last score, title (link), number, author, idle days and a GitHub link. */
function StaleRow({ pr }: { pr: StalePrDto }) {
  const review = pr.latestReview;
  return (
    <li className="grid grid-cols-[3.75rem_minmax(0,1fr)_auto] items-center gap-x-3 px-5 py-3.5 sm:grid-cols-[4.25rem_minmax(0,1fr)_auto] sm:gap-x-5 sm:px-6">
      <ScoreBadge
        score={review?.score ?? null}
        passed={review ? review.passed : undefined}
        checkPassed={review ? review.checkPassed : undefined}
      />
      <span className="min-w-0">
        <Link
          href={`/prs/${encodeURIComponent(pr.id)}`}
          className="hit-area block truncate rounded-sm text-[15px] font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {pr.title}
        </Link>
        <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-xs text-muted-foreground">
          <span>#{pr.number}</span>
          <span>{pr.author}</span>
          <span className="text-warn-ink">idle {plural(pr.idleDays, 'day', 'days')}</span>
        </span>
      </span>
      <Button asChild variant="ghost" size="icon" className="text-muted-foreground">
        <a href={pr.url} target="_blank" rel="noreferrer" aria-label={`Open #${pr.number} on GitHub`}>
          <ExportSquare className="size-4" />
        </a>
      </Button>
    </li>
  );
}
