import { PageHeaderSkeleton } from '~/components/layout/page-header';
import { Skeleton } from '~/components/ui/skeleton';
import { cn } from '~/lib/utils';

/** The repo page while it loads: header, tab bar, four tiles and the reviews list. */
export function RepoPageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the repo">
      <PageHeaderSkeleton />
      <Skeleton className="mb-8 h-9 w-48" />
      <RepoSummarySkeleton />
    </div>
  );
}

/** The Summary tab while its numbers load (same grid as the tiles). */
export function RepoSummarySkeleton() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-48 rounded-3xl" />
        ))}
      </div>
      <Skeleton className="h-80 rounded-3xl" />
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
