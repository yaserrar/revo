import Link from 'next/link';
import { cn } from '~/lib/utils';

/**
 * Legend for charts with two or more series: a square swatch and the name.
 * An item with `href` is a link (e.g. a repo's page).
 */
export function ChartLegend({
  items,
  className,
}: {
  items: { key: string; label: string; color: string; dashed?: boolean; href?: string }[];
  className?: string;
}) {
  return (
    <ul className={cn('flex flex-wrap gap-x-4 gap-y-2', className)} aria-label="Legend">
      {items.map((item) => {
        const swatch = (
          <span
            className={cn('h-2.5 w-2.5 shrink-0 rounded-[3px]', item.dashed && 'h-0.5 w-3.5 rounded-none')}
            style={{ background: item.color }}
            aria-hidden="true"
          />
        );
        return (
          <li key={item.key} className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {item.href ? (
              <Link
                href={item.href}
                className="hit-area flex items-center gap-1.5 rounded-sm text-foreground underline-offset-4 hover:underline"
              >
                {swatch}
                {item.label}
              </Link>
            ) : (
              <>
                {swatch}
                {item.label}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
