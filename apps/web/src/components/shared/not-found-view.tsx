import Link from 'next/link';
import { Button } from '~/components/ui/button';

export const NOT_FOUND_TITLE = 'Page not found';

/**
 * The 404 body (spec F14): inside the app shell for signed-in people, with
 * the way back to the dashboard; on its own for everyone else, with the way
 * back to the home page.
 */
export function NotFoundView({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="mx-auto flex max-w-xl flex-col items-center py-10 text-center sm:py-16">
      <p aria-hidden="true" className="display text-[6rem] leading-none text-muted-foreground sm:text-[7rem]">
        404
      </p>
      <h1 className="display mt-4 text-[2.6rem] leading-[1.02] text-balance sm:text-6xl">
        {NOT_FOUND_TITLE}
      </h1>
      <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-pretty text-ink-soft">
        This page does not exist, or you do not have access to it.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {signedIn ? (
          <>
            <Button asChild className="hit-area">
              <Link href="/overview">Back to the overview</Link>
            </Button>
            <Button asChild variant="outline" className="hit-area">
              <Link href="/prs">Pull requests</Link>
            </Button>
          </>
        ) : (
          <Button asChild className="hit-area">
            <Link href="/">Back to the home page</Link>
          </Button>
        )}
      </div>
    </section>
  );
}
