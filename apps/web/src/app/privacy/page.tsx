import type { Metadata } from 'next';
import { ContactLine, LegalPage, LegalSection } from '~/components/marketing/legal-page';
import { SOURCE_URL } from '~/constants/site';
import { getSessionUser } from '~/server/auth/session';
import { env } from '~/server/config/env';

export const metadata: Metadata = {
  title: 'Privacy',
  description: 'What Revo receives, what it stores, for how long, and who processes it.',
  robots: { index: true, follow: true },
};

export default async function PrivacyPage() {
  const signedIn = Boolean(await getSessionUser());
  return (
    <LegalPage
      eyebrow="Privacy"
      title="What Revo sees, and what it keeps."
      intro="Revo reviews pull requests for the GitHub accounts that install it. This page covers the hosted Revo; if you run Revo on your own server, you decide all of this."
      signedIn={signedIn}
    >
      <LegalSection n="01" title="What Revo receives">
        <ul>
          <li>
            <strong>Pull requests</strong> of the repositories you give the GitHub App: their diffs, title and
            description, and the files Revo needs for context (the changed files and the code they import or
            call). They are sent to Anthropic&rsquo;s Claude only to review that pull request.
          </li>
          <li>
            <strong>Your GitHub profile</strong> when you sign in: login, name and avatar, and which of the
            App&rsquo;s repositories you can access and with which role.
          </li>
        </ul>
      </LegalSection>

      <LegalSection n="02" title="What Revo stores">
        <ul>
          <li>
            Pull request details: number, title, description, author (login and avatar), branches, state and
            commits reviewed.
          </li>
          <li>
            Review results: findings, scores, code excerpts of at most 30 lines around each finding, token
            counts and costs, and the feedback you give (&ldquo;Useful&rdquo; or &ldquo;Wrong&rdquo;, with an
            optional note).
          </li>
          <li>
            Secrets, encrypted (AES-256-GCM): your GitHub sign-in token and, if an account adds one, its
            Anthropic API key. Only the key&rsquo;s last 4 characters are kept in clear, to show which key is
            saved.
          </li>
        </ul>
        <p>Revo never stores whole files or whole repositories.</p>
      </LegalSection>

      <LegalSection n="03" title="Code health and weekly digests">
        <ul>
          <li>
            <strong>Scans.</strong> Once a night, and when someone presses &ldquo;Refresh now&rdquo;, Revo
            clones the repository into a temporary folder on its own server to compute hotspots, ownership and
            dependencies, and deletes the folder after each scan. The code never leaves the server and is
            never sent to an AI model for this. Revo keeps only the results: file paths with commit and
            complexity counts, the authors&rsquo; names and logins per folder, and the list of direct
            dependencies.
          </li>
          <li>
            <strong>Dependencies.</strong> Package names and versions, and nothing else, are sent to OSV.dev,
            the npm registry and PyPI to look up known vulnerabilities and the latest versions.
          </li>
          <li>
            <strong>Weekly digests.</strong> When a repo&rsquo;s maintainers turn the digest on, Revo sends
            pull request titles, scores, file paths and counts to the email addresses or the Slack webhook
            they chose. The webhook URL is stored encrypted. Every email has an unsubscribe link.
          </li>
        </ul>
      </LegalSection>

      <LegalSection n="04" title="How long">
        <p>
          Review data is kept while the GitHub App is installed on the account. Uninstalling the App deletes
          that account&rsquo;s repositories, pull requests, reviews, findings, feedback, costs, scan results,
          digest settings and saved API key. Daily metric snapshots are kept for 400 days while the App is
          installed.
        </p>
        <p>
          One thing stays after an uninstall: a usage counter for the free tier, so its monthly limits still
          apply. Per free review it holds the GitHub account&rsquo;s id and login, the cost and the date, with
          no code and no review content, and it is deleted once the following month ends.
        </p>
      </LegalSection>

      <LegalSection n="05" title="Who processes it">
        <ul>
          <li>
            <strong>GitHub</strong>: sign-in, repository access, and where reviews are posted.
          </li>
          <li>
            <strong>Anthropic</strong>: runs the reviews. With your own API key, the request goes to Anthropic
            under your account.
          </li>
          <li>
            <strong>Amazon Web Services (AWS)</strong>: hosts the server and the database.
          </li>
          <li>
            <strong>OSV.dev, the npm registry and PyPI</strong>: receive package names and versions only, to
            check dependencies.
          </li>
          <li>
            <strong>Your email provider or Slack</strong>: deliver the weekly digests a repo turns on.
          </li>
          <li>
            <strong>PostHog</strong>: anonymous page analytics, without session recordings, page text or query
            strings.
          </li>
        </ul>
        <p>Nothing is sold or shared with anyone else.</p>
      </LegalSection>

      <LegalSection n="06" title="Contact">
        <ContactLine email={env.CONTACT_EMAIL} issuesUrl={`${SOURCE_URL}/issues`} />
      </LegalSection>
    </LegalPage>
  );
}
