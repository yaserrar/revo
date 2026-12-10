'use client';

import { ExportSquare } from 'iconsax-react';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { useEffect } from 'react';
import { INSIGHT_RANGES, modelName, windowedLabel } from '@revo/shared';
import { Breadcrumb } from '~/components/layout/breadcrumb';
import { MetaItem, PageHeader } from '~/components/layout/page-header';
import { RepoSettingsTab } from '~/components/repos/repo-settings-view';
import { ErrorState } from '~/components/shared/error-state';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { TabsContent } from '~/components/ui/tabs';
import { useRepoPage } from '~/hooks/repo-page';
import { formatRelative } from '~/lib/format';
import { ApiError } from '~/services/api/client';
import type { RepoHead } from '~/types/repo-page';
import { RepoSummarySkeleton, StatusLineSkeleton } from './repo-page-skeleton';
import { RepoSummary } from './repo-summary';
import { RepoSwitcher } from './repo-switcher';
import { RepoTabs } from './repo-tabs';
import { repoStatusLine } from './status-line';
import { REPO_TAB_LABELS, REPO_TABS } from './tabs';

const tabParser = parseAsStringLiteral(REPO_TABS)
  .withDefault('summary')
  .withOptions({ history: 'push', scroll: false });
const rangeParser = parseAsStringLiteral(INSIGHT_RANGES);

/**
 * `/repos/[id]`: breadcrumb with the repo switcher, the repo's status line and
 * meta, then the tabs (`?tab=`, Back returns to the previous tab). The server
 * page already checked access, so the name shows while the numbers load.
 */
export function RepoPageView({ repo }: { repo: RepoHead }) {
  const page = useRepoPage(repo.id);
  const [tab, setTab] = useQueryState('tab', tabParser);
  const [range] = useQueryState('range', rangeParser);

  useEffect(() => {
    document.title = `${repo.name} · ${REPO_TAB_LABELS[tab]} · Revo`;
  }, [repo.name, tab]);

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
              { label: <RepoSwitcher repo={repo} tab={tab} range={range} /> },
            ]}
          />
        }
        title={repo.name}
        description={data ? repoStatusLine(data) : <StatusLineSkeleton className="h-4 w-96 max-w-full" />}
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
          ) : (
            <Skeleton className="h-3 w-80 max-w-full" />
          )
        }
      />
      <RepoTabs tab={tab} onTabChange={(next) => void setTab(next)}>
        <TabsContent value="summary">
          {page.isPending ? (
            <RepoSummarySkeleton />
          ) : page.isError ? (
            <RepoPageError error={page.error} onRetry={() => void page.refetch()} />
          ) : (
            <RepoSummary page={page.data} />
          )}
        </TabsContent>
        <TabsContent value="settings">
          <RepoSettingsTab repoId={repo.id} />
        </TabsContent>
      </RepoTabs>
    </>
  );
}

/** The page data did not load; a repo that went out of reach (404) offers no retry. */
function RepoPageError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const missing = error instanceof ApiError && error.status === 404;
  if (missing)
    return (
      <ErrorState title="Repo not found" message="It does not exist, or you cannot access it on GitHub." />
    );
  return <ErrorState error={error} onRetry={onRetry} />;
}
