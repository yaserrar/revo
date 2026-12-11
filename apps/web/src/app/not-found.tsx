import type { Metadata } from 'next';
import Link from 'next/link';
import { Wordmark } from '~/components/brand/wordmark';
import { DashboardShell } from '~/components/dashboard/dashboard-shell';
import { NOT_FOUND_TITLE, NotFoundView } from '~/components/shared/not-found-view';
import { SkipLink } from '~/components/shared/skip-link';
import { getSessionUser } from '~/server/auth/session';

export const metadata: Metadata = { title: NOT_FOUND_TITLE };

/**
 * Unknown URLs (HTTP 404). Signed in: inside the app shell, like any
 * dashboard page. Signed out: the wordmark and the way home.
 */
export default async function NotFound() {
  const user = await getSessionUser();
  if (user) {
    return (
      <DashboardShell user={user}>
        <NotFoundView signedIn />
      </DashboardShell>
    );
  }
  return (
    <>
      <SkipLink />
      <main
        id="content"
        tabIndex={-1}
        className="page-frame grid min-h-dvh content-center justify-items-center gap-2 outline-none"
      >
        <Link
          href="/"
          aria-label="Revo, home"
          className="hit-area rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Wordmark />
        </Link>
        <NotFoundView signedIn={false} />
      </main>
    </>
  );
}
