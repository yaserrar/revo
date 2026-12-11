import type { MockRoute } from '../router';

/** One message posted to a mock Slack incoming webhook. */
export type MockSlackPost = { path: string; body: unknown; receivedAt: string };

/** What Slack answers to a refused webhook post (text/plain bodies, as Slack sends them). */
const SLACK_ERRORS: Record<number, string> = {
  400: 'invalid_payload',
  403: 'invalid_token',
  404: 'no_service',
  410: 'channel_is_archived',
  429: 'rate_limited',
  500: 'rollup_error',
  503: 'service_unavailable',
};

/**
 * Mock Slack incoming webhooks for the weekly digest (docs/specs/repo-insights.md
 * §4.9). `POST /slack/hooks/:id*` stores `{ path, body, receivedAt }` and
 * answers `ok`; `GET /__mock/slack` lists the posts, oldest first;
 * `POST /__mock/slack {status}` makes the next post fail with that status
 * (one of SLACK_ERRORS). Point a digest at
 * `http://localhost:4830/slack/hooks/T000/B000/<anything>`.
 */
export function slackRoutes(): MockRoute[] {
  const posts: MockSlackPost[] = [];
  let failNext: number | null = null;
  return [
    {
      method: 'POST',
      path: '/slack/hooks/:hook*',
      handler: ({ url, body }) => {
        if (failNext !== null) {
          const status = failNext;
          failNext = null;
          return { status, text: SLACK_ERRORS[status] };
        }
        posts.push({ path: url.pathname, body, receivedAt: new Date().toISOString() });
        return { text: 'ok' };
      },
    },
    { method: 'GET', path: '/__mock/slack', handler: () => ({ json: posts }) },
    {
      method: 'POST',
      path: '/__mock/slack',
      handler: ({ body }) => {
        const status = Number(body.status);
        if (!SLACK_ERRORS[status])
          return {
            status: 422,
            json: { message: `status must be one of ${Object.keys(SLACK_ERRORS).join(', ')}` },
          };
        failNext = status;
        return { json: { status } };
      },
    },
  ];
}
