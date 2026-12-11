import type { Metadata } from 'next';
import { NOT_FOUND_TITLE, NotFoundView } from '~/components/shared/not-found-view';

export const metadata: Metadata = { title: NOT_FOUND_TITLE };

/** `notFound()` in a dashboard page (an unknown PR or repo): the 404 inside the app shell. */
export default function AppNotFound() {
  return <NotFoundView signedIn />;
}
