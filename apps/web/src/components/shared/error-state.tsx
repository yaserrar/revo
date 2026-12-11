'use client';

import { Refresh2, Warning2 } from 'iconsax-react';
import { Button } from '~/components/ui/button';
import { cn } from '~/lib/utils';
import { describeError } from './describe-error';
import { Heading, type HeadingLevel } from './heading';

/**
 * Inline error with a retry, for failed queries. Pass the query's `error` so a
 * server failure reads as a calm sentence (`message` is the fallback text);
 * `headingLevel` keeps the page outline without skipped levels.
 */
export function ErrorState({
  title = 'This did not load',
  message,
  error,
  onRetry,
  headingLevel = 2,
  className,
}: {
  title?: string;
  message?: string;
  error?: unknown;
  onRetry?: () => void;
  headingLevel?: HeadingLevel;
  className?: string;
}) {
  const shown = error === undefined ? { message, code: null } : describeError(error, message);
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center rounded-3xl border border-bad/30 bg-bad-soft/50 px-6 py-10 text-center',
        className,
      )}
    >
      <Warning2 aria-hidden="true" className="mb-3 size-6 text-bad-ink" />
      <Heading level={headingLevel} className="display text-2xl">
        {title}
      </Heading>
      {shown.message ? <p className="mt-1 max-w-sm text-sm text-ink-soft">{shown.message}</p> : null}
      {shown.code ? <p className="mt-2 font-mono text-xs text-muted-foreground">{shown.code}</p> : null}
      {onRetry ? (
        <Button variant="outline" size="sm" className="mt-5" onClick={onRetry}>
          <Refresh2 className="size-4" />
          Try again
        </Button>
      ) : null}
    </div>
  );
}
