import { Skeleton } from '~/components/ui/skeleton';

/** The overview's body while it loads: the bento, the daily chart and the feed. */
export function OverviewSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading overview">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Skeleton className="col-span-2 h-72 rounded-3xl lg:row-span-2 lg:h-auto" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-56 rounded-3xl" />
        ))}
      </div>
      <Skeleton className="h-80 rounded-3xl" />
      <Skeleton className="h-96 rounded-3xl" />
    </div>
  );
}
