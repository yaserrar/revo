import { ArrowLeft } from 'iconsax-react';
import Link from 'next/link';
import { Button } from '~/components/ui/button';

/**
 * A PR that does not exist for this user: the 404 page of `/prs/<id>`, and the
 * fallback when the PR disappears while the page is open (uninstall, access lost).
 */
export function PullRequestNotFound() {
  return (
    <section className="flex flex-col items-start gap-4 rounded-3xl border border-dashed border-border px-6 py-12 sm:px-10">
      <h1 className="display text-4xl sm:text-5xl">Pull request not found</h1>
      <p className="max-w-md text-sm text-ink-soft">
        It does not exist, or it is in a repo you cannot access.
      </p>
      <Button asChild variant="outline">
        <Link href="/prs">
          <ArrowLeft className="size-4" />
          Back to pull requests
        </Link>
      </Button>
    </section>
  );
}
