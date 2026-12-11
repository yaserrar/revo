import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache, Suspense } from 'react';
import { RepoPageSkeleton } from '~/components/repo-page/repo-page-skeleton';
import { RepoPageView } from '~/components/repo-page/repo-page-view';
import { accessibleRepoIds } from '~/server/auth/repo-access';
import { requireUser } from '~/server/auth/session';
import { repoPageService } from '~/server/modules/repos/repo-page.service';

type Props = { params: Promise<{ id: string }> };

/** The repo when the user can see it; shared by the metadata and the page within one request. */
const loadRepo = cache(async (id: string) => {
  const user = await requireUser();
  return repoPageService.head(id, await accessibleRepoIds(user.id));
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const repo = await loadRepo((await params).id);
  return { title: repo ? repo.fullName : 'Repo not found' };
}

export default async function RepoPage({ params }: Props) {
  // Before any Suspense boundary, so an unknown or hidden repo answers HTTP 404.
  const repo = await loadRepo((await params).id);
  if (!repo) notFound();
  return (
    <Suspense fallback={<RepoPageSkeleton />}>
      <RepoPageView repo={repo} />
    </Suspense>
  );
}
