import 'server-only';
import type { ReactNode } from 'react';
import type { UserDto } from '@revo/shared';
import { CommandSearch } from '~/components/command/command-search';
import { AppShell } from '~/components/layout/app-shell';
import { devKitEnabled, env } from '~/server/config/env';
import { installUrlFor } from '~/server/modules/repos/install-url';
import { ReviewsBlockedBanner } from './reviews-blocked-banner';

/**
 * The signed-in frame with everything a dashboard page has: nav, ⌘K with PR
 * and repo search, the reviews-blocked banner. Used by `(app)/layout.tsx` and
 * by the root 404, so an unknown URL keeps the app around it.
 */
export function DashboardShell({ user, children }: { user: UserDto; children: ReactNode }) {
  return (
    <AppShell
      user={user}
      installUrl={installUrlFor(env.GITHUB_APP_SLUG)}
      showDevKit={devKitEnabled}
      commandExtra={<CommandSearch />}
      banner={<ReviewsBlockedBanner />}
    >
      {children}
    </AppShell>
  );
}
