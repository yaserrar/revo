'use client';

import * as React from 'react';
import { cn } from '~/lib/utils';

/**
 * Watches a horizontal scroller: `overflowing` when its content is wider than
 * it, `end` while more content waits on the right. Sets `data-overflow-end`
 * on the element, which the `overflow-fade` utility turns into a right-edge fade.
 */
export function useOverflowFade<T extends HTMLElement>(): {
  ref: React.RefObject<T | null>;
  overflowing: boolean;
} {
  const ref = React.useRef<T>(null);
  const [overflowing, setOverflowing] = React.useState(false);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const wider = el.scrollWidth > el.clientWidth + 1;
      const more = wider && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setOverflowing(wider);
      el.toggleAttribute('data-overflow-end', more);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    el.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', update);
    };
  }, []);
  return { ref, overflowing };
}

/**
 * `fade` adds the right-edge fade while the table scrolls sideways; `label`
 * names the scroll region, which becomes focusable (keyboard scrolling) only
 * while it overflows.
 */
function Table({
  className,
  fade = false,
  label,
  ...props
}: React.ComponentProps<'table'> & { fade?: boolean; label?: string }) {
  const { ref, overflowing } = useOverflowFade<HTMLDivElement>();
  const region = overflowing && label !== undefined;
  return (
    <div
      ref={ref}
      data-slot="table-container"
      className={cn(
        'relative w-full overflow-x-auto focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
        fade && 'overflow-fade',
      )}
      tabIndex={region ? 0 : undefined}
      role={region ? 'region' : undefined}
      aria-label={region ? label : undefined}
    >
      <table data-slot="table" className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return <thead data-slot="table-header" className={cn('[&_tr]:border-b', className)} {...props} />;
}

function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return <tbody data-slot="table-body" className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn('border-t bg-muted/50 font-medium [&>tr]:last:border-b-0', className)}
      {...props}
    />
  );
}

function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        'border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted',
        className,
      )}
      {...props}
    />
  );
}

function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        'h-10 px-2 text-left align-middle text-xs font-medium whitespace-nowrap text-ink-soft [&:has([role=checkbox])]:pr-0',
        className,
      )}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return (
    <td
      data-slot="table-cell"
      className={cn('p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0', className)}
      {...props}
    />
  );
}

function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return (
    <caption
      data-slot="table-caption"
      className={cn('mt-4 text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };
