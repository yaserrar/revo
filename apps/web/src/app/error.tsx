'use client';

import { ErrorState } from '~/components/shared/error-state';

export default function RootError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="content" tabIndex={-1} className="page-frame grid min-h-dvh place-content-center outline-none">
      <ErrorState
        title="Something went wrong"
        message="The page could not be shown. Try again in a moment."
        onRetry={reset}
        headingLevel={1}
      />
    </main>
  );
}
