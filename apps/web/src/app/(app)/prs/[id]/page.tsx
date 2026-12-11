import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache, Suspense } from 'react';
import { PrDetailSkeleton, PrDetailView } from '~/components/pr-detail/pr-detail-view';
import { pullRequestTitle } from '~/components/pr-detail/shown-review';
import { accessibleRepoIds } from '~/server/auth/repo-access';
import { requireUser } from '~/server/auth/session';
import { pullRequestsService } from '~/server/modules/pull-requests/pull-requests.service';

type Props = { params: Promise<{ id: string }> };

/** The PR when the user can see it; shared by the metadata and the page within one request. */
const loadHeadline = cache(async (id: string) => {
  const user = await requireUser();
  return pullRequestsService.headline(id, await accessibleRepoIds(user.id));
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const pr = await loadHeadline((await params).id);
  return { title: pr ? pullRequestTitle(pr) : 'Pull request not found' };
}

export default async function PullRequestPage({ params }: Props) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  // Before any Suspense boundary, so an unknown or hidden PR answers HTTP 404.
  if (!(await loadHeadline(id))) notFound();
  return (
    <Suspense fallback={<PrDetailSkeleton />}>
      <PrDetailView id={id} login={user.login} />
    </Suspense>
  );
}
