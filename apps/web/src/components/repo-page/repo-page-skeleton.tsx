import { PageHeaderSkeleton } from '~/components/layout/page-header';
import { Skeleton } from '~/components/ui/skeleton';
import { cn } from '~/lib/utils';

/** The repo page while it loads: header, tab bar and the Summary layout. */
export function RepoPageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the repo">
      <PageHeaderSkeleton />
      <Skeleton className="mb-8 h-9 w-full max-w-xl" />
      <RepoSummarySkeleton />
    </div>
  );
}

/** The Summary tab while its numbers load: the impact hero, the four tiles, attention and reviews. */
export function RepoSummarySkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading the summary">
      <Skeleton className="h-64 rounded-3xl" />
      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-56 rounded-3xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Skeleton className="h-64 rounded-3xl" />
        <Skeleton className="h-64 rounded-3xl" />
      </div>
    </div>
  );
}

/** The Review quality tab's equation, fixed list and precision chart while they load. */
export function ReviewQualitySkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading the review quality">
      <Skeleton className="h-64 rounded-3xl" />
      <Skeleton className="h-80 rounded-3xl" />
      <Skeleton className="h-72 rounded-3xl" />
    </div>
  );
}

/** The Flow tab while it loads: the two figures, two charts and the stale list. */
export function FlowSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading the flow">
      <Skeleton className="h-40 rounded-3xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-80 rounded-3xl" />
        <Skeleton className="h-80 rounded-3xl" />
      </div>
      <Skeleton className="h-64 rounded-3xl" />
    </div>
  );
}

/**
 * The status line while it loads. A span, not `Skeleton`'s div: it sits inside
 * the page header's description paragraph, where a div breaks hydration.
 */
export function StatusLineSkeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block animate-pulse rounded-md bg-muted align-middle', className)}
    />
  );
}
