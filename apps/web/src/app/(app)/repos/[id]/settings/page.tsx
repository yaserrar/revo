import { redirect } from 'next/navigation';

/** The settings moved into the repo page; the browser keeps `#budget` across the redirect. */
export default async function RepoSettingsRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/repos/${encodeURIComponent(id)}?tab=settings`);
}
