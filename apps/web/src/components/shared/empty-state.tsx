import type { ComponentType, ReactNode } from 'react';
import { cn } from '~/lib/utils';
import { Heading, type HeadingLevel } from './heading';

type IconType = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

/**
 * Every list has one: icon in a ringed disc, serif title, short guidance,
 * optional action. `headingLevel` keeps the page outline without skipped levels.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  headingLevel = 2,
  className,
}: {
  icon: IconType;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  headingLevel?: HeadingLevel;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center rounded-3xl border border-dashed border-border px-6 py-14 text-center',
        className,
      )}
    >
      <div className="relative mb-5 grid size-14 place-items-center rounded-full bg-paper-sunken ring-1 ring-border">
        <span
          className="absolute inset-[-6px] rounded-full border border-dashed border-border"
          aria-hidden="true"
        />
        <Icon aria-hidden="true" className="size-6 text-muted-foreground" />
      </div>
      <Heading level={headingLevel} className="display text-2xl">
        {title}
      </Heading>
      {description ? (
        <p className="mt-2 max-w-sm text-sm text-pretty text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
