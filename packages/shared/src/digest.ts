/**
 * Weekly digest content (docs/specs/repo-insights.md §4.9): pure and
 * browser-safe, so the worker sends exactly what the settings preview shows.
 * `digestData()` in `@revo/db/insights` builds the input over the 7 complete
 * UTC days ending yesterday. No code snippets, no images, no tracking.
 */
import { formatPercentValue } from './format';

export type DigestMergedPr = {
  id: string;
  number: number;
  title: string;
  /** Score of the PR's latest done review, null when Revo has none. */
  score: number | null;
  /** The Revo check of that review failed (score verdict or an error-mode custom check); null without a review. */
  checkFailed: boolean | null;
  /** `${APP_URL}/prs/<id>` */
  url: string;
};

export type DigestData = {
  repo: { id: string; fullName: string; name: string };
  /** ISO week the digest is sent in, e.g. 2026-W50. */
  week: string;
  /** Window: midnight UTC 7 days before `now`'s day … end of yesterday (ISO). */
  from: string;
  to: string;
  /** The impact equation over the window (spec 4.1). */
  impact: { found: number; fixed: number; dismissed: number; open: number; fixRate: number | null };
  /** The three most recently merged PRs of the window, newest first. */
  merged: DigestMergedPr[];
  /** Up to three problems fixed by a later push in the window. */
  fixed: { title: string; file: string }[];
  /** Top file of the last code scan, null without one. */
  hotspot: { path: string; commits: number; complexity: number } | null;
  links: {
    /** `${APP_URL}/repos/<id>?range=7d` */
    repoPage: string;
    /** `${APP_URL}/repos/<id>?tab=settings#digest` */
    settings: string;
  };
};

export type SlackMessage = {
  text: string;
  blocks: ({ type: 'section'; text: { type: 'mrkdwn'; text: string } } | { type: 'divider' })[];
};

export type RenderedDigest = { subject: string; text: string; html: string; slack: SlackMessage };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shortDate(iso: string): string {
  const d = new Date(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** "Dec 1 – Dec 7" */
export function digestPeriod(data: Pick<DigestData, 'from' | 'to'>): string {
  return `${shortDate(data.from)} – ${shortDate(data.to)}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Revo raised 6 problems, 4 fixed by a later push (Dec 1 – Dec 7)" */
export function digestHeadline(data: DigestData): string {
  const period = digestPeriod(data);
  if (data.impact.found === 0) return `Revo raised no problems (${period})`;
  return `Revo raised ${plural(data.impact.found, 'problem', 'problems')}, ${data.impact.fixed} fixed by a later push (${period})`;
}

/** "6 raised · 4 fixed · 1 dismissed · 1 open · 67% fixed" */
export function impactEquation(impact: DigestData['impact']): string {
  const parts = `${impact.found} raised · ${impact.fixed} fixed · ${impact.dismissed} dismissed · ${impact.open} open`;
  return impact.fixRate === null ? parts : `${parts} · ${formatPercentValue(impact.fixRate)}% fixed`;
}

function prLine(pr: DigestMergedPr): string {
  const score = pr.score === null ? 'not reviewed' : String(pr.score);
  const check = pr.checkFailed === null ? '' : pr.checkFailed ? ' · check failed' : ' · check passed';
  return `#${pr.number} ${pr.title} · ${score}${check}`;
}

function hotspotLine(h: NonNullable<DigestData['hotspot']>): string {
  return `${h.path} · ${plural(h.commits, 'commit', 'commits')} · complexity ${h.complexity}`;
}

const NO_MERGES = 'No pull requests were merged this week.';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Slack mrkdwn: only &, < and > are control characters. */
function escapeSlack(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function slackLink(url: string, label: string): string {
  return `<${url.replaceAll('|', '%7C').replaceAll('>', '%3E')}|${escapeSlack(label)}>`;
}

/** Why the reader gets the email. */
export function digestFooter(fullName: string): string {
  return `You get this because you are on the weekly digest for ${fullName}.`;
}

/**
 * Subject, plain text, HTML (inline styles) and a Slack message. The email
 * parts end with the unsubscribe link when one is given (one per recipient);
 * Slack links to the digest settings instead.
 */
export function renderDigest(
  data: DigestData,
  options: { unsubscribeUrl?: string | null } = {},
): RenderedDigest {
  const headline = digestHeadline(data);
  const subject = `${data.repo.name}: ${headline}`;
  const equation = impactEquation(data.impact);
  const footer = digestFooter(data.repo.fullName);
  const unsubscribe = options.unsubscribeUrl ?? null;

  const text = [
    `${headline}.`,
    '',
    'Recently merged',
    ...(data.merged.length ? data.merged.map((pr) => `- ${prLine(pr)}: ${pr.url}`) : [NO_MERGES]),
    '',
    'What Revo raised and what was fixed',
    equation,
    ...data.fixed.map((f) => `- Fixed: ${f.title} (${f.file})`),
    ...(data.hotspot ? ['', 'Hotspot', hotspotLine(data.hotspot)] : []),
    '',
    `Open the repo page: ${data.links.repoPage}`,
    `Digest settings: ${data.links.settings}`,
    '',
    unsubscribe ? `${footer} Unsubscribe: ${unsubscribe}` : footer,
  ].join('\n');

  const p = 'margin:0 0 12px;font:15px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1c1a';
  const h2 =
    'margin:24px 0 8px;font:600 13px/1.4 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#5c5852';
  const a = 'color:#2b3fd6';
  const li = 'margin:0 0 6px';
  const html = [
    '<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#faf9f6">',
    '<div style="max-width:560px;margin:0 auto">',
    `<p style="${p};font-size:18px;font-weight:600">${escapeHtml(headline)}.</p>`,
    `<h2 style="${h2}">Recently merged</h2>`,
    data.merged.length
      ? `<ul style="${p};padding-left:20px">${data.merged
          .map(
            (pr) =>
              `<li style="${li}"><a style="${a}" href="${escapeHtml(pr.url)}">${escapeHtml(prLine(pr))}</a></li>`,
          )
          .join('')}</ul>`
      : `<p style="${p}">${NO_MERGES}</p>`,
    `<h2 style="${h2}">What Revo raised and what was fixed</h2>`,
    `<p style="${p}">${escapeHtml(equation)}</p>`,
    data.fixed.length
      ? `<ul style="${p};padding-left:20px">${data.fixed
          .map(
            (f) =>
              `<li style="${li}">Fixed: ${escapeHtml(f.title)} <span style="color:#5c5852">(${escapeHtml(f.file)})</span></li>`,
          )
          .join('')}</ul>`
      : '',
    data.hotspot
      ? `<h2 style="${h2}">Hotspot</h2><p style="${p}">${escapeHtml(hotspotLine(data.hotspot))}</p>`
      : '',
    `<p style="${p};margin-top:24px"><a style="${a}" href="${escapeHtml(data.links.repoPage)}">Open the repo page</a> · <a style="${a}" href="${escapeHtml(data.links.settings)}">Digest settings</a></p>`,
    `<p style="${p};font-size:13px;color:#5c5852">${escapeHtml(footer)}${
      unsubscribe ? ` <a style="${a}" href="${escapeHtml(unsubscribe)}">Unsubscribe</a>` : ''
    }</p>`,
    '</div></body></html>',
  ].join('');

  const section = (mrkdwn: string) => ({
    type: 'section' as const,
    text: { type: 'mrkdwn' as const, text: mrkdwn },
  });
  const slack: SlackMessage = {
    text: `${data.repo.fullName}: ${headline}`,
    blocks: [
      section(`*${escapeSlack(data.repo.fullName)}*: ${escapeSlack(headline)}`),
      section(
        `*Recently merged*\n${
          data.merged.length
            ? data.merged.map((pr) => `• ${slackLink(pr.url, prLine(pr))}`).join('\n')
            : NO_MERGES
        }`,
      ),
      section(
        [
          '*What Revo raised and what was fixed*',
          escapeSlack(equation),
          ...data.fixed.map((f) => `• Fixed: ${escapeSlack(f.title)} (${escapeSlack(f.file)})`),
        ].join('\n'),
      ),
      ...(data.hotspot ? [section(`*Hotspot*\n${escapeSlack(hotspotLine(data.hotspot))}`)] : []),
      { type: 'divider' },
      section(
        `${slackLink(data.links.repoPage, 'Open the repo page')} · ${slackLink(data.links.settings, 'Digest settings')}`,
      ),
    ],
  };

  return { subject, text, html, slack };
}

// ── Unsubscribe links ───────────────────────────────────────────────────────

/** The message signed for an unsubscribe link (`createSigner` in `@revo/shared/secret-box`). */
export function digestUnsubscribeMessage(repoId: string, email: string): string {
  return `digest-unsubscribe:${repoId}:${email.toLowerCase()}`;
}

function base64UrlEncode(text: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** The email of an unsubscribe link's `e` parameter, or null when it is not valid base64url text. */
export function decodeUnsubscribeEmail(encoded: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  try {
    const binary = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'));
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** `${appUrl}/digest/unsubscribe?r=<repoId>&e=<base64url email>&t=<token>` */
export function digestUnsubscribeUrl(appUrl: string, repoId: string, email: string, token: string): string {
  const url = new URL('/digest/unsubscribe', appUrl);
  url.searchParams.set('r', repoId);
  url.searchParams.set('e', base64UrlEncode(email.toLowerCase()));
  url.searchParams.set('t', token);
  return url.toString();
}

/** "m***@northwind-labs.example": shown on the public unsubscribe page. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  return `${email[0]}***${email.slice(at)}`;
}
