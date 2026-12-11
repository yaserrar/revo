import type { ReactNode } from 'react';
import type { UserDto } from '@revo/shared';
import { SkipLink } from '~/components/shared/skip-link';
import { CommandMenu } from './command-menu';
import { TopNav } from './top-nav';

/** Signed-in frame: floating nav, editorial content column, quiet footer. */
export function AppShell({
  user,
  installUrl,
  showDevKit,
  commandExtra,
  banner,
  children,
}: {
  user: UserDto;
  installUrl: string | null;
  showDevKit: boolean;
  /** Extra ⌘K groups (rendered inside the command list). */
  commandExtra?: ReactNode;
  /** One notice under the nav on every page (e.g. reviews blocked by a budget or the free tier). */
  banner?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <TopNav user={user} installUrl={installUrl} />
      <CommandMenu showDevKit={showDevKit} extra={commandExtra} />
      {/* Focusable by script (tabIndex -1): the skip link and ⌘K navigation move focus here. */}
      <main id="content" tabIndex={-1} className="page-frame flex-1 pt-28 pb-20 outline-none sm:pt-32">
        {/* empty:hidden: the banner renders nothing while reviews run everywhere. */}
        {banner ? <div className="mb-8 empty:hidden">{banner}</div> : null}
        {children}
      </main>
      <footer className="page-frame flex flex-wrap items-center justify-between gap-2 border-t border-border py-6">
        <span className="text-xs text-muted-foreground">Revo · reviews that prove their point</span>
        <span className="hidden font-mono text-xs text-muted-foreground sm:inline">
          Score = 100 − 30·blocker − 12·major − 4·minor
        </span>
      </footer>
    </div>
  );
}
