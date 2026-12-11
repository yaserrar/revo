import type { Metadata } from 'next';
import Link from 'next/link';
import { maskEmail } from '@revo/shared';
import { Wordmark } from '~/components/brand/wordmark';
import { UnsubscribeForm } from '~/components/digest/unsubscribe-form';
import { SkipLink } from '~/components/shared/skip-link';
import { digestService } from '~/server/modules/digest/digest.service';
import { verifiedUnsubscribeEmail } from '~/server/modules/digest/unsubscribe';

export const metadata: Metadata = { title: 'Unsubscribe', robots: { index: false, follow: false } };

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');

/**
 * Public page of a digest's unsubscribe link (spec 4.9). Opening it changes
 * nothing (mail scanners prefetch links): the button posts the signed link.
 */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const link = { r: one(params.r), e: one(params.e), t: one(params.t) };
  const email = link.r && link.e && link.t ? verifiedUnsubscribeEmail(link.r, link.e, link.t) : null;
  const repo = email ? await digestService.repoName(link.r) : null;

  return (
    <>
      <SkipLink />
      <main id="content" tabIndex={-1} className="grid min-h-dvh place-items-center px-4 py-12 outline-none">
        <div className="w-full max-w-md rounded-[2rem] border border-border bg-card p-8 text-center shadow-elevated">
          <Link
            href="/"
            aria-label="Revo, home"
            className="hit-area inline-flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Wordmark />
          </Link>
          {email && repo ? (
            <UnsubscribeForm link={link} repo={repo} maskedEmail={maskEmail(email)} />
          ) : (
            <>
              <h1 className="display mt-6 text-4xl leading-tight">This link does not work</h1>
              <p className="mt-3 text-sm text-pretty text-muted-foreground">
                It may be cut short, or the repo is no longer on Revo. Use the unsubscribe link of a recent
                digest, or ask a maintainer of the repo to remove your address.
              </p>
            </>
          )}
        </div>
      </main>
    </>
  );
}
