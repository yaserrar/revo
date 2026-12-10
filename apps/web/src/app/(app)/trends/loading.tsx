import { PageHeaderSkeleton } from '~/components/layout/page-header';
import { Skeleton } from '~/components/ui/skeleton';
import { TrendsSkeleton } from '~/components/trends/trends-skeleton';

export default function TrendsLoading() {
  return (
    <>
      <PageHeaderSkeleton meta={false} />
      <div className="space-y-4">
        <Skeleton className="h-8 w-80 max-w-full rounded-full" />
        <TrendsSkeleton />
      </div>
    </>
  );
}
