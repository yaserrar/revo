import type { ReactNode } from 'react';
import { DashboardShell } from '~/components/dashboard/dashboard-shell';
import { requireUser } from '~/server/auth/session';

/** Every dashboard page: signed-in users only (the proxy check is optimistic). */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return <DashboardShell user={user}>{children}</DashboardShell>;
}
