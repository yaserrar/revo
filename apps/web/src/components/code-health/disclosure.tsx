import type { ReactNode } from 'react';
import { cn } from '~/lib/utils';

/** A closed `<details>` for secondary content (review balance, outdated packages). */
export function Disclosure({
  summary,
  children,
  className,
}: {
  summary: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={cn('rounded-2xl border border-border px-4 py-3', className)}>
      <summary className="hit-area cursor-pointer rounded-sm text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card">
        {summary}
      </summary>
      <div className="mt-3 space-y-3">{children}</div>
    </details>
  );
}
