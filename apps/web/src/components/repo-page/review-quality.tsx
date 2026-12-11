'use client';

import { useState } from 'react';
import { MIN_PRECISION_VOTES, RANGE_LABELS, type ImpactKind, type InsightRange } from '@revo/shared';
import { ChecksPanel } from '~/components/checks/checks-panel';
import { Panel } from '~/components/dashboard/panel';
import { HowCounted, metricRows } from '~/components/overview/how-counted';
import { RulesPanel } from '~/components/rules/rules-panel';
import { useRepoImpact } from '~/hooks/repo-insights';
import { formatInt } from '~/lib/format';
import { cn } from '~/lib/utils';
import type { RepoImpactDto } from '~/types/repo-insights';
import { ImpactHero } from './impact-hero';
import { ImpactList } from './impact-list';
import { collectingText, IMPACT_ANCHORS, notEnoughVotesText, precisionSummary } from './insight-text';
import { PrecisionChart } from './precision-chart';
import { RepoInsightError } from './repo-insight-error';
import { ReviewQualitySkeleton } from './repo-page-skeleton';

/**
 * Review quality tab (spec 4.0): the impact equation with its three lists
 * (fixed open, dismissed and open collapsed), precision over time, what Revo
 * learned (rules) and the custom checks. The rules and checks are not windowed.
 */
export function ReviewQuality({
  repoId,
  range,
  canEdit,
}: {
  repoId: string;
  range: InsightRange;
  canEdit: boolean;
}) {
  const impact = useRepoImpact(repoId, range);
  return (
    <div className="space-y-4">
      <h2 className="sr-only">Review quality</h2>
      {impact.isPending ? (
        <ReviewQualitySkeleton />
      ) : impact.isError ? (
        <RepoInsightError error={impact.error} onRetry={() => void impact.refetch()} />
      ) : (
        <ImpactSections repoId={repoId} data={impact.data} loading={impact.isPlaceholderData} />
      )}
      <RulesPanel repoId={repoId} canEdit={canEdit} />
      <ChecksPanel repoId={repoId} canEdit={canEdit} />
      <HowCounted
        rows={metricRows(['fixRate', 'precision'])}
        note={`Days are UTC. The last ${RANGE_LABELS[range]} end now (today counts as a day). The precision line draws the nightly snapshots: each point is the rolling ${RANGE_LABELS[range]} ending that day. Rules and custom checks are not limited to the window.`}
      />
    </div>
  );
}

function ImpactSections({
  repoId,
  data,
  loading,
}: {
  repoId: string;
  data: RepoImpactDto;
  loading: boolean;
}) {
  const r = data.range;
  return (
    <div className={cn('space-y-4 transition-opacity', loading && 'opacity-70')} aria-busy={loading}>
      <ImpactHero
        id={IMPACT_ANCHORS.raised}
        impact={data.impact}
        range={r}
        prsReviewed={data.prsReviewed}
        href={(kind) => `#${IMPACT_ANCHORS[kind]}`}
      />
      <Panel
        eyebrow="Caught and fixed"
        title="Fixed by a later push"
        labelledBy="impact-fixed-title"
        divided
        className="scroll-mt-28"
      >
        <div id={IMPACT_ANCHORS.fixed} className="scroll-mt-28">
          <ImpactList repoId={repoId} range={r} kind="fixed" />
        </div>
        <div className="mt-5 space-y-3">
          <CollapsedList repoId={repoId} range={r} kind="dismissed" count={data.impact.dismissed} />
          <CollapsedList repoId={repoId} range={r} kind="open" count={data.impact.open} />
        </div>
      </Panel>
      <PrecisionPanel data={data} />
    </div>
  );
}

const COLLAPSED_LABEL: Record<Exclude<ImpactKind, 'fixed'>, string> = {
  dismissed: 'dismissed',
  open: 'still open',
};

/** Dismissed and open problems: closed `<details>` that load their cards when opened (or linked to). */
function CollapsedList({
  repoId,
  range,
  kind,
  count,
}: {
  repoId: string;
  range: InsightRange;
  kind: Exclude<ImpactKind, 'fixed'>;
  count: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      id={IMPACT_ANCHORS[kind]}
      className="group scroll-mt-28 rounded-2xl border border-border bg-paper-sunken px-4 py-3"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="hit-area cursor-pointer rounded-sm text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {formatInt(count)} {COLLAPSED_LABEL[kind]}
      </summary>
      <div className="mt-3">
        <ImpactList repoId={repoId} range={range} kind={kind} enabled={open} />
      </div>
    </details>
  );
}

/** The precision chart, or why it is not drawn yet (too few votes, too few snapshot days). */
function PrecisionPanel({ data }: { data: RepoImpactDto }) {
  const votes = data.precision.useful + data.precision.wrong;
  const r = data.range;
  const body =
    votes < MIN_PRECISION_VOTES ? (
      <p className="text-sm text-ink-soft">{notEnoughVotesText(votes)}</p>
    ) : data.snapshots.have < data.snapshots.need ? (
      <p className="text-sm text-ink-soft">{collectingText(data.snapshots)}</p>
    ) : (
      <PrecisionChart
        series={data.precisionSeries}
        ruleEvents={data.ruleEvents}
        range={r}
        summary={precisionSummary({
          series: data.precisionSeries,
          firstRuleDay: data.firstRuleDay,
          votes,
          range: r,
        })}
      />
    );
  return (
    <Panel
      eyebrow="Precision over time"
      title={`Precision, rolling ${RANGE_LABELS[r]}`}
      labelledBy="precision-over-time-title"
    >
      {body}
    </Panel>
  );
}
