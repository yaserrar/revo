import { PullRequestNotFound } from '~/components/pr-detail/pull-request-not-found';

/** `/prs/<id>` for an unknown PR or one in a repo the user cannot access (HTTP 404). */
export default function PullRequestNotFoundPage() {
  return <PullRequestNotFound />;
}
