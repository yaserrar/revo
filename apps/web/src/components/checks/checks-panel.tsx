'use client';

import { Add, ArrowDown2, ArrowUp2, Edit2, TaskSquare, Trash } from 'iconsax-react';
import { useState } from 'react';
import { toast } from 'sonner';
import type { RepoCheckDto } from '@revo/shared';
import { ConfirmDeleteDialog } from '~/components/rules/confirm-dialog';
import { useHashTarget } from '~/components/rules/use-hash-target';
import { EmptyState } from '~/components/shared/empty-state';
import { InlineMarkdown } from '~/components/pr-detail/markdown';
import { ErrorState } from '~/components/shared/error-state';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { useChecks, useDeleteCheck, useMoveCheck } from '~/hooks/checks';
import { cn } from '~/lib/utils';
import { CheckModeChip } from './check-chips';
import { CheckDialog } from './check-dialog';
import { checkRecentText } from './check-text';

const CHECKS_NOTE =
  'Checks never change the score. A failed check in error mode fails the Revo check on GitHub; a warning is shown and never fails it.';
const LIMIT_ID = 'checks-limit';

/**
 * Review quality → "Custom checks" (spec 4.7): plain-English rules Revo checks
 * every pull request against in the same review. Numbered rows in the order
 * reviews evaluate them; Maintain or Admin adds, edits, reorders and deletes.
 */
export function ChecksPanel({ repoId, canEdit }: { repoId: string; canEdit: boolean }) {
  const checks = useChecks(repoId);
  const editable = checks.data?.canEdit ?? canEdit;
  const [dialog, setDialog] = useState<{ check: RepoCheckDto | null } | null>(null);
  const [deleting, setDeleting] = useState<RepoCheckDto | null>(null);
  const remove = useDeleteCheck(repoId);
  const move = useMoveCheck(repoId);
  const target = useHashTarget(checks.isSuccess);

  const items = checks.data?.items ?? [];
  const max = checks.data?.max ?? 10;
  const full = items.length >= max;

  const confirmDelete = () => {
    if (!deleting) return;
    remove.mutate(deleting.id, {
      onSuccess: () => {
        toast.success('Check deleted', { description: deleting.name });
        setDeleting(null);
      },
    });
  };

  return (
    <section
      id="checks"
      aria-labelledby="checks-title"
      className="min-w-0 scroll-mt-28 rounded-3xl border border-border bg-card shadow-card"
    >
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 px-5 pt-5 sm:px-6 sm:pt-6">
        <div className="min-w-0 space-y-2">
          <p className="eyebrow text-xs">Your rules, checked on every PR</p>
          <h2 id="checks-title" className="display text-[1.75rem] leading-tight sm:text-3xl">
            Custom checks
          </h2>
        </div>
        {editable && checks.isSuccess ? (
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <Button
              variant="outline"
              size="sm"
              aria-disabled={full ? 'true' : undefined}
              aria-describedby={LIMIT_ID}
              className={cn(full && 'cursor-not-allowed text-ink-soft hover:bg-card')}
              onClick={() => {
                if (!full) setDialog({ check: null });
              }}
            >
              <Add className="size-4" />
              Add a check
            </Button>
            <p id={LIMIT_ID} className="tabular text-xs text-ink-soft">
              {full
                ? `${items.length} of ${max} checks. Delete one to add another.`
                : `${items.length} of ${max} checks`}
            </p>
          </div>
        ) : null}
      </header>
      <div className="space-y-5 p-5 pt-3 sm:p-6 sm:pt-4">
        <p className="max-w-[68ch] text-sm text-pretty text-ink-soft">{CHECKS_NOTE}</p>
        {!editable && checks.isSuccess ? (
          <p className="text-sm text-ink-soft">
            Changing custom checks needs the Maintain or Admin role on GitHub.
          </p>
        ) : null}

        {checks.isPending ? (
          <ChecksSkeleton />
        ) : checks.isError ? (
          <ErrorState
            headingLevel={3}
            error={checks.error}
            message={checks.error.message}
            onRetry={() => void checks.refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            headingLevel={3}
            icon={TaskSquare}
            title="No custom checks"
            description="Write a rule in plain English and Revo checks every pull request against it."
          />
        ) : (
          <ol className="divide-y divide-border border-y border-border" aria-label="Custom checks">
            {items.map((c, i) => (
              <li
                key={c.id}
                id={`check-${c.id}`}
                className={cn(
                  'grid scroll-mt-28 grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3 gap-y-2 py-4 sm:grid-cols-[2.5rem_minmax(0,1fr)_auto] sm:gap-5',
                  target === `check-${c.id}` && '-mx-3 rounded-2xl bg-accent-brand-soft/40 px-3',
                )}
              >
                <span className="eyebrow pt-1" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15px] font-medium break-words">{c.name}</h3>
                    <CheckModeChip mode={c.mode} />
                  </div>
                  <p
                    className="line-clamp-2 text-sm text-pretty break-words text-ink-soft"
                    title={c.instructions}
                  >
                    <InlineMarkdown text={c.instructions} />
                  </p>
                  <p className="tabular text-xs text-ink-soft">{checkRecentText(c)}</p>
                </div>
                {editable ? (
                  <div className="col-start-2 -ml-2 flex flex-wrap items-center gap-1 sm:col-start-auto sm:ml-0 sm:justify-end sm:self-start">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move ${c.name} up`}
                      aria-disabled={i === 0 ? 'true' : undefined}
                      className="aria-disabled:opacity-40"
                      onClick={() => {
                        if (i > 0) move.mutate({ checkId: c.id, direction: 'up' });
                      }}
                    >
                      <ArrowUp2 className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move ${c.name} down`}
                      aria-disabled={i === items.length - 1 ? 'true' : undefined}
                      className="aria-disabled:opacity-40"
                      onClick={() => {
                        if (i < items.length - 1) move.mutate({ checkId: c.id, direction: 'down' });
                      }}
                    >
                      <ArrowDown2 className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Edit check ${c.name}`}
                      onClick={() => setDialog({ check: c })}
                    >
                      <Edit2 className="size-4" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete check ${c.name}`}
                      onClick={() => setDeleting(c)}
                    >
                      <Trash className="size-4" />
                      Delete
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </div>

      <CheckDialog
        repoId={repoId}
        check={dialog?.check ?? null}
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
      />
      <ConfirmDeleteDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title="Delete this check?"
        description="Reviews stop evaluating it from the next push on. Its past results stay on the pull requests they were checked on."
        confirmLabel="Delete check"
        pending={remove.isPending}
        onConfirm={confirmDelete}
      />
    </section>
  );
}

function ChecksSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading custom checks">
      {[0, 1].map((i) => (
        <div key={i} className="space-y-2 border-t border-border pt-4">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-3.5 w-48" />
        </div>
      ))}
    </div>
  );
}
