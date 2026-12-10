import { Skeleton } from '~/components/ui/skeleton';

/** The trends body while it loads: totals strip, score chart, two charts side by side. */
export function TrendsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading trends">
      <Skeleton className="h-32 rounded-3xl" />
      <Skeleton className="h-96 rounded-3xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-80 rounded-3xl" />
        <Skeleton className="h-80 rounded-3xl" />
      </div>
    </div>
  );
}
