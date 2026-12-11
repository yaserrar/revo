'use client';

import { ExportSquare } from 'iconsax-react';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { useEffect } from 'react';
import { modelName, windowedLabel } from '@revo/shared';
import { Breadcrumb } from '~/components/layout/breadcrumb';
import { MetaItem, PageHeader } from '~/components/layout/page-header';
import { RangeToggle } from '~/components/overview/range-toggle';
import { CodeHealthTab } from '~/components/code-health/code-health-tab';
import { RepoSettingsTab } from '~/components/repos/repo-settings-view';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { TabsContent } from '~/components/ui/tabs';
import { useRepoPage } from '~/hooks/repo-page';
import { formatRelative } from '~/lib/format';
import type { RepoHead } from '~/types/repo-page';
import { FlowTab } from './flow-tab';
import { StatusLineSkeleton } from './repo-page-skeleton';
import { RepoSummary } from './repo-summary';
import { RepoSwitcher } from './repo-switcher';
import { RepoTabs } from './repo-tabs';
import { ReviewQuality } from './review-quality';
import { repoStatusLine } from './status-line';
import { REPO_DEFAULT_RANGE, REPO_TAB_LABELS, REPO_TABS, WINDOWED_TABS, type RepoTab } from './tabs';
import { useRepoRange } from './use-repo-range';
import { useScrollToHash } from './use-scroll-to-hash';

const tabParser = parseAsStringLiteral(REPO_TABS)
  .withDefault('summary')
  .withOptions({ history: 'push', scroll: false });

/**
 * `/repos/[id]`: breadcrumb with the repo switcher, the repo's status line and
 * meta, then the tabs (`?tab=`, Back returns to the previous tab) and the
 * window (`?range=`, default 30 days) for the windowed tabs. The server page
 * already checked access, so the name shows while the numbers load. A link to
 * a section (`?tab=flow#stale`) scrolls there once the section has loaded.
 */
export function RepoPageView({ repo }: { repo: RepoHead }) {
  const page = useRepoPage(repo.id);
  const [tab, setTab] = useQueryState('tab', tabParser);
  const [range, setRange] = useRepoRange();
  useScrollToHash(tab);

  useEffect(() => {
    document.title = `${repo.name} · ${REPO_TAB_LABELS[tab]} · Revo`;
  }, [repo.name, tab]);

  /** A tab picked in the bar leaves the section anchor of the previous tab behind. */
  const changeTab = (next: RepoTab) => {
    if (window.location.hash) {
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search,
      );
    }
    void setTab(next);
  };

  const data = page.data;
  const now = new Date();

  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            items={[
              { label: 'Repos', href: '/repos' },
              { label: repo.owner },
              {
                label: (
                  <RepoSwitcher repo={repo} tab={tab} range={range === REPO_DEFAULT_RANGE ? null : range} />
                ),
              },
            ]}
          />
        }
        title={repo.name}
        description={
          data ? (
            repoStatusLine(data)
          ) : page.isError ? undefined : (
            <StatusLineSkeleton className="h-4 w-96 max-w-full" />
          )
        }
        actions={
          <Button asChild variant="outline">
            <a href={`https://github.com/${repo.fullName}`} target="_blank" rel="noreferrer">
              Open on GitHub
              <ExportSquare className="size-4" />
            </a>
          </Button>
        }
        meta={
          data ? (
            <>
              <MetaItem label="Model">{modelName(data.repo.model)}</MetaItem>
              <MetaItem label="Paid by">{data.paidBy}</MetaItem>
              <MetaItem label="Last review">
                {data.repo.lastReviewAt ? formatRelative(data.repo.lastReviewAt, now) : 'Never'}
              </MetaItem>
              <MetaItem label={windowedLabel('prsReviewed', '30d')}>{data.repo.prsReviewed}</MetaItem>
            </>
          ) : page.isError ? undefined : (
            <Skeleton className="h-3 w-80 max-w-full" />
          )
        }
      />
      <RepoTabs
        tab={tab}
        onTabChange={changeTab}
        aside={
          WINDOWED_TABS.has(tab) ? (
            <RangeToggle
              value={range}
              onChange={(r) => void setRange(r)}
              className="max-sm:w-full max-sm:*:h-11 max-sm:*:flex-1"
            />
          ) : null
        }
      >
        <TabsContent value="summary">
          <RepoSummary repoId={repo.id} range={range} threshold={data?.threshold ?? null} />
        </TabsContent>
        <TabsContent value="quality">
          <ReviewQuality repoId={repo.id} range={range} canEdit={data?.canEdit ?? false} />
        </TabsContent>
        <TabsContent value="health">
          <CodeHealthTab repoId={repo.id} canEdit={data?.canEdit ?? false} />
        </TabsContent>
        <TabsContent value="flow">
          <FlowTab repoId={repo.id} range={range} />
        </TabsContent>
        <TabsContent value="settings">
          <RepoSettingsTab repoId={repo.id} />
        </TabsContent>
      </RepoTabs>
    </>
  );
}
