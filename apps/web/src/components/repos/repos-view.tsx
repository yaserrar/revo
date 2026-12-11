'use client';

import { Add, Key, Lock, Setting2 } from 'iconsax-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { METRICS, modelName, windowedLabel } from '@revo/shared';
import { BudgetBanner } from '~/components/dashboard/budget-banner';
import { InstallCta } from '~/components/dashboard/install-cta';
import { MetaItem } from '~/components/layout/page-header';
import { ScoreBadge } from '~/components/revo/score-badge';
import { Meter } from '~/components/revo/stat-card';
import { ErrorState } from '~/components/shared/error-state';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { Switch } from '~/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { useRepos, useUpdateRepoSettings } from '~/hooks/repos';
import { formatInt, formatMoney, formatRelative } from '~/lib/format';
import { cn } from '~/lib/utils';
import type { RepoRowDto } from '~/types/repo';

const PRS_LABEL = windowedLabel('prsReviewed', '30d');
const SCORE_LABEL = windowedLabel('avgScore', '30d');

/** "Spent · December": budgets are monthly, so this label names the UTC month (spec D1). */
function spentLabel(now: Date): string {
  return `Spent · ${new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(now)}`;
}

const settingsHref = (repo: RepoRowDto) => `/repos/${repo.id}?tab=settings`;

/**
 * Pausing saves at once and offers Undo for 8 seconds; resuming says so (spec F19).
 */
function EnabledSwitch({ repo }: { repo: RepoRowDto }) {
  const update = useUpdateRepoSettings(repo.id);
  const setEnabled = (enabled: boolean) =>
    update.mutate(
      { enabled },
      {
        onSuccess: () => {
          if (enabled) {
            toast.success(`Reviews resumed for ${repo.name}.`);
            return;
          }
          toast(`Reviews paused for ${repo.name}.`, {
            description: 'New pull requests are not reviewed.',
            duration: 8000,
            action: { label: 'Undo', onClick: () => setEnabled(true) },
          });
        },
        onError: (error) => toast.error(error.message),
      },
    );
  return (
    <Switch checked={repo.enabled} onCheckedChange={setEnabled} aria-label={`Reviews for ${repo.fullName}`} />
  );
}

function PausedBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center rounded-full border border-border bg-muted px-2.5 text-xs font-medium text-ink-soft',
        className,
      )}
    >
      Paused
    </span>
  );
}

/** The whole name block opens the repo page (spec N5). */
function RepoName({ repo }: { repo: RepoRowDto }) {
  return (
    <Link
      href={`/repos/${repo.id}`}
      className="group/name hit-area flex min-w-0 items-center gap-3 rounded-2xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card focus-visible:outline-none"
    >
      <span
        aria-hidden="true"
        className="display grid size-10 shrink-0 place-items-center rounded-2xl bg-paper-sunken text-xl text-foreground ring-1 ring-border"
      >
        {repo.name.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0">
        <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
          <span className="truncate underline-offset-4 group-hover/name:underline max-tablet:break-words max-tablet:whitespace-normal">
            {repo.name}
          </span>
          {repo.private ? (
            <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-label="Private" />
          ) : null}
        </span>
        <span className="block truncate font-mono text-xs text-muted-foreground max-tablet:break-words max-tablet:whitespace-normal">
          {repo.owner} · {modelName(repo.model).replace('Claude ', '')}
        </span>
      </span>
    </Link>
  );
}

function Spend({ repo, label }: { repo: RepoRowDto; label?: string }) {
  const b = repo.budget;
  return (
    <div className="min-w-0 space-y-1.5 tablet:min-w-28">
      {label ? <p className="text-xs text-ink-soft">{label}</p> : null}
      <p className="tabular font-mono text-xs">
        <span className={cn(b.reached ? 'text-bad-ink' : repo.enabled ? 'text-foreground' : 'text-ink-soft')}>
          {formatMoney(b.spentUsd)}
        </span>
        <span className="text-muted-foreground"> / {formatMoney(b.budgetUsd)}</span>
      </p>
      <Meter
        value={b.spentUsd}
        max={b.budgetUsd}
        kind="budget"
        label={`${repo.fullName} spend against budget`}
      />
    </div>
  );
}

function PrsReviewed({ repo }: { repo: RepoRowDto }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className={cn('display tabular text-[1.6rem] leading-none', !repo.enabled && 'text-ink-soft')}>
        {formatInt(repo.prsReviewed)}
      </span>
      <span className="text-xs text-muted-foreground">{METRICS.prsReviewed.unit}</span>
    </span>
  );
}

const waiting = (
  <span className="inline-flex items-center gap-2 font-mono text-xs text-muted-foreground">
    <span className="relative flex size-1.5" aria-hidden="true">
      <span className="absolute inset-0 animate-ping rounded-full bg-accent-brand opacity-50 motion-reduce:animate-none" />
      <span className="relative size-1.5 rounded-full bg-accent-brand" />
    </span>
    Waiting for the first PR
  </span>
);

/** One card per repo below 900 px (spec F8): fits a 320 px screen. */
function RepoCard({ repo, now }: { repo: RepoRowDto; now: Date }) {
  return (
    <li className="min-w-0 rounded-3xl border border-border bg-card p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <RepoName repo={repo} />
        <div className="flex shrink-0 flex-col items-end gap-2">
          <EnabledSwitch repo={repo} />
          {repo.enabled ? null : <PausedBadge />}
        </div>
      </div>
      <div className="mt-5 border-t border-border pt-4">
        {repo.lastReviewAt === null ? (
          waiting
        ) : (
          <dl
            className={cn(
              'grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3',
              !repo.enabled && 'text-ink-soft',
            )}
          >
            <div className="min-w-0">
              <dt className="text-xs text-ink-soft">{SCORE_LABEL}</dt>
              <dd className="mt-2">
                <ScoreBadge score={repo.avgScore} />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-soft">{PRS_LABEL}</dt>
              <dd className="mt-2">
                <PrsReviewed repo={repo} />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-soft">Last review</dt>
              <dd className="mt-2 font-mono text-xs">{formatRelative(repo.lastReviewAt, now)}</dd>
            </div>
          </dl>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-40 flex-1">
          <Spend repo={repo} label={spentLabel(now)} />
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href={settingsHref(repo)} aria-label={`Settings for ${repo.fullName}`}>
            <Setting2 className="size-4" />
            Settings
          </Link>
        </Button>
      </div>
    </li>
  );
}

export function ReposView({ installUrl }: { installUrl: string | null }) {
  const { data, isPending, isError, error, refetch } = useRepos();
  if (isPending) return <ReposSkeleton />;
  if (isError) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (data.items.length === 0) return <InstallCta installUrl={installUrl} />;

  const now = new Date();
  const reached = data.items.filter((r) => r.enabled && r.budget.reached).map((r) => r.budget);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {data.installations.map((i) => (
            <MetaItem key={i.id} label={i.accountType === 'Organization' ? 'Organisation' : 'Account'}>
              {i.accountLogin}
              {i.suspended ? ' · suspended' : ''}
            </MetaItem>
          ))}
          <MetaItem label="Repos">{data.items.length}</MetaItem>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a href="#ai-access">
              <Key className="size-4" />
              AI access
            </a>
          </Button>
          {installUrl ? (
            <Button asChild variant="outline" size="sm">
              <a href={installUrl}>
                <Add className="size-4" />
                Add repos on GitHub
              </a>
            </Button>
          ) : null}
        </div>
      </div>

      <BudgetBanner budgets={reached} />

      <ul className="grid gap-3 tablet:hidden">
        {data.items.map((repo) => (
          <RepoCard key={repo.id} repo={repo} now={now} />
        ))}
      </ul>

      <div className="hidden overflow-hidden rounded-3xl border border-border bg-card shadow-card tablet:block">
        <Table fade label="Repos">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="h-11 pl-5">Repo</TableHead>
              <TableHead>Reviews</TableHead>
              <TableHead className="pr-6 text-right" title={METRICS.prsReviewed.definition}>
                {PRS_LABEL}
              </TableHead>
              <TableHead className="pr-6 text-right" title={METRICS.avgScore.definition}>
                {SCORE_LABEL}
              </TableHead>
              <TableHead>Last review</TableHead>
              <TableHead title={METRICS.spentMonth.definition}>{spentLabel(now)}</TableHead>
              <TableHead className="w-14 pr-5">
                <span className="sr-only">Settings</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((repo) => (
              <TableRow key={repo.id} className={cn(!repo.enabled && 'text-ink-soft')}>
                <TableCell className="max-w-72 py-4 pl-5">
                  <RepoName repo={repo} />
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    <EnabledSwitch repo={repo} />
                    {repo.enabled ? (
                      <span className="text-xs text-ink-soft" aria-hidden="true">
                        On
                      </span>
                    ) : (
                      <PausedBadge />
                    )}
                  </div>
                </TableCell>
                {repo.lastReviewAt === null ? (
                  <TableCell colSpan={3}>{waiting}</TableCell>
                ) : (
                  <>
                    <TableCell className="pr-6 text-right">
                      <PrsReviewed repo={repo} />
                    </TableCell>
                    <TableCell className="pr-6 text-right">
                      <ScoreBadge score={repo.avgScore} />
                    </TableCell>
                    <TableCell className="font-mono text-xs whitespace-nowrap text-muted-foreground">
                      {formatRelative(repo.lastReviewAt, now)}
                    </TableCell>
                  </>
                )}
                <TableCell>
                  <Spend repo={repo} />
                </TableCell>
                <TableCell className="pr-5 text-right">
                  <Button asChild variant="ghost" size="icon" aria-label={`Settings for ${repo.fullName}`}>
                    <Link href={settingsHref(repo)}>
                      <Setting2 className="size-[18px]" />
                    </Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="max-w-3xl text-xs text-pretty text-muted-foreground">
        {PRS_LABEL}: {METRICS.prsReviewed.definition} {SCORE_LABEL}: {METRICS.avgScore.definition}{' '}
        {spentLabel(now)}: {METRICS.spentMonth.definition}
      </p>
    </div>
  );
}

export function ReposSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading repos">
      <Skeleton className="h-4 w-64" />
      <Skeleton className="h-72 rounded-3xl" />
    </div>
  );
}
