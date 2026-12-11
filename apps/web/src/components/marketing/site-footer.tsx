import Link from 'next/link';
import { Wordmark } from '~/components/brand/wordmark';
import { DEPLOY_GUIDE_URL, SOURCE_URL } from '~/constants/site';
import { signInWithGithub } from '~/server/auth/actions';

const linkClass =
  'hit-area rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

/** Footer of the public pages: landing, privacy, terms. */
export function SiteFooter({ signedIn }: { signedIn: boolean }) {
  return (
    <footer className="border-t border-border">
      <div className="page-frame flex flex-col gap-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            aria-label="Revo, home"
            className="hit-area rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Wordmark />
          </Link>
          <span className="font-mono text-xs">MIT · {new Date().getFullYear()}</span>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
          <a href={SOURCE_URL} target="_blank" rel="noreferrer" className={linkClass}>
            GitHub
          </a>
          <a href={DEPLOY_GUIDE_URL} target="_blank" rel="noreferrer" className={linkClass}>
            Self-hosting
          </a>
          <Link href="/privacy" className={linkClass}>
            Privacy
          </Link>
          <Link href="/terms" className={linkClass}>
            Terms
          </Link>
          {signedIn ? (
            <Link href="/overview" className={linkClass}>
              Dashboard
            </Link>
          ) : (
            <form action={signInWithGithub} className="contents">
              <button type="submit" className={`${linkClass} cursor-pointer`}>
                Sign in
              </button>
            </form>
          )}
        </nav>
      </div>
    </footer>
  );
}
