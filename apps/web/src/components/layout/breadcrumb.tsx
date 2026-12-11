import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';
import { cn } from '~/lib/utils';

export type BreadcrumbItem = {
  /** Text or a control (e.g. the repo switcher). */
  label: ReactNode;
  /** Makes the crumb a link; the last crumb is the current page and never a link. */
  href?: string;
};

/**
 * Trail above a page title (repo and PR pages): "Repos / northwind-labs / storefront".
 * Replaces the eyebrow there. The last item is the current page.
 */
export function Breadcrumb({ items, className }: { items: BreadcrumbItem[]; className?: string }) {
  return (
    <nav aria-label="Breadcrumb" className={cn('min-w-0', className)}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-soft">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <Fragment key={i}>
              {i > 0 ? (
                <li aria-hidden="true" className="text-muted-foreground select-none">
                  /
                </li>
              ) : null}
              <li className="min-w-0" aria-current={last ? 'page' : undefined}>
                {item.href && !last ? (
                  <Link
                    href={item.href}
                    className="hit-area rounded-sm text-ink-soft underline-offset-4 transition-colors hover:text-foreground hover:underline"
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span className={cn(last && 'text-foreground')}>{item.label}</span>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
