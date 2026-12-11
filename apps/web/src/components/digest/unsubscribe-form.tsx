'use client';

import { TickCircle } from 'iconsax-react';
import type { UnsubscribeBody } from '@revo/shared';
import { Button } from '~/components/ui/button';
import { useUnsubscribe } from '~/hooks/digest';
import { ApiError } from '~/services/api/client';

/** The unsubscribe question and its button; the answer replaces both. */
export function UnsubscribeForm({
  link,
  repo,
  maskedEmail,
}: {
  link: UnsubscribeBody;
  repo: string;
  maskedEmail: string;
}) {
  const unsubscribe = useUnsubscribe();

  if (unsubscribe.isSuccess)
    return (
      <div role="status">
        <TickCircle className="mx-auto mt-6 size-8 text-good-ink" />
        <h1 className="display mt-3 text-4xl leading-tight">Unsubscribed</h1>
        <p className="mt-3 text-sm text-pretty text-muted-foreground">
          {maskedEmail} no longer gets the weekly digest for {repo}.
        </p>
      </div>
    );

  const error = unsubscribe.isError
    ? unsubscribe.error instanceof ApiError
      ? unsubscribe.error.message
      : 'Something went wrong. Try again.'
    : null;
  return (
    <>
      <h1 className="display mt-6 text-4xl leading-tight">Stop the weekly digest?</h1>
      <p className="mt-3 text-sm text-pretty text-muted-foreground">
        Stop the weekly digest for <span className="font-medium text-foreground">{repo}</span> at{' '}
        <span className="font-mono text-foreground">{maskedEmail}</span>?
      </p>
      <Button
        type="button"
        size="lg"
        variant="accent"
        className="mt-8 w-full"
        disabled={unsubscribe.isPending}
        onClick={() => unsubscribe.mutate(link)}
      >
        {unsubscribe.isPending ? 'Unsubscribing…' : 'Unsubscribe'}
      </Button>
      {error ? (
        <p role="alert" className="mt-4 text-sm text-bad-ink">
          {error}
        </p>
      ) : null}
    </>
  );
}
