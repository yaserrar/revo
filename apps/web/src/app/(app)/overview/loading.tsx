import { PageHeaderSkeleton } from '~/components/layout/page-header';
import { OverviewSkeleton } from '~/components/overview/overview-skeleton';

export default function OverviewLoading() {
  return (
    <>
      <PageHeaderSkeleton meta={false} />
      <OverviewSkeleton />
    </>
  );
}
