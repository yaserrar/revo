'use client';

import { ArrowRight } from 'iconsax-react';
import Link from 'next/link';
import { DigestSettings } from '~/components/digest/digest-settings';
import { ErrorState } from '~/components/shared/error-state';
import { Skeleton } from '~/components/ui/skeleton';
import { useRepoSettings } from '~/hooks/repos';
import { formatDateTime } from '~/lib/format';
import { ApiError } from '~/services/api/client';
import { RepoSettingsForm } from './repo-settings-form';
import { useScrollToHashOnce } from './scroll-to-hash';
import { SettingsSection } from './settings-section';
import { UnsavedChangesGuard } from './unsaved-changes-guard';

/** Sections a link can land on before the settings have loaded. */
const LATE_ANCHORS = ['budget', 'digest'] as const;

const reviewQualityLink =
  'inline-flex items-center gap-1.5 font-medium text-accent-brand-ink underline-offset-4 hover:underline hit-area';

/** Section 09: where learned rules and custom checks live (no data of its own). */
function RulesAndChecksSection({ repoId }: { repoId: string }) {
  return (
    <SettingsSection
      index="09"
      title="Rules and checks"
      description="What Revo learned from your feedback, and the checks you wrote."
    >
      <div className="rounded-3xl border border-border bg-card p-5 shadow-card sm:p-6">
        <p className="text-sm text-pretty text-ink-soft">
          Rules Revo learned from feedback and your custom checks are on Review quality.
        </p>
        <p className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm">
          <Link href={`/repos/${repoId}?tab=quality#rules`} className={reviewQualityLink}>
            Rules
            <ArrowRight className="size-4" />
          </Link>
          <Link href={`/repos/${repoId}?tab=quality#checks`} className={reviewQualityLink}>
            Custom checks
            <ArrowRight className="size-4" />
          </Link>
        </p>
      </div>
    </SettingsSection>
  );
}

/**
 * The Settings tab of the repo page (spec N1): every repo setting (sections
 * 01–07, one form with the floating save bar), the weekly digest (08, its own
 * form) and where rules and checks live (09), with one unsaved-changes guard
 * for both forms and kept drafts (F17). No page header and no back link: the
 * repo page around it has both.
 */
export function RepoSettingsTab({ repoId }: { repoId: string }) {
  const { data, isPending, isError, error, refetch } = useRepoSettings(repoId);
  useScrollToHashOnce(data !== undefined, LATE_ANCHORS);

  if (isPending)
    return (
      <div aria-busy="true" aria-label="Loading settings" className="space-y-8">
        <Skeleton className="h-4 w-80 max-w-full" />
        <Skeleton className="h-64 rounded-3xl" />
        <Skeleton className="h-48 rounded-3xl" />
      </div>
    );
  if (isError) {
    const missing = error instanceof ApiError && error.status === 404;
    return (
      <ErrorState
        title={missing ? 'Repo not found' : 'The settings did not load'}
        message={missing ? 'It does not exist, or you cannot access it on GitHub.' : undefined}
        error={missing ? undefined : error}
        onRetry={missing ? undefined : () => void refetch()}
      />
    );
  }

  return (
    <div className="pb-36">
      <UnsavedChangesGuard />
      <p className="mb-2 text-sm text-pretty text-muted-foreground">
        Changes apply to the next review. Reviews already posted keep the settings they ran with.{' '}
        <span className="font-mono text-xs whitespace-nowrap">
          Saved {formatDateTime(data.settings.updatedAt)}
        </span>
      </p>
      <RepoSettingsForm page={data} />
      <DigestSettings repoId={repoId} />
      <RulesAndChecksSection repoId={repoId} />
    </div>
  );
}
