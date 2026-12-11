'use client';

import { ErrorState } from '~/components/shared/error-state';
import { ApiError } from '~/services/api/client';

/** A repo page panel that did not load; a repo that went out of reach (404) offers no retry. */
export function RepoInsightError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const missing = error instanceof ApiError && error.status === 404;
  if (missing)
    return (
      <ErrorState title="Repo not found" message="It does not exist, or you cannot access it on GitHub." />
    );
  return <ErrorState error={error} onRetry={onRetry} />;
}
