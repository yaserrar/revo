'use client';

import { Add, Book1, Edit2, Lamp, Trash, Warning2 } from 'iconsax-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { NOISY_RULE_SUPPRESSED_30D, type RepoRuleDto } from '@revo/shared';
import { EmptyState } from '~/components/shared/empty-state';
import { ErrorState } from '~/components/shared/error-state';
import { Button } from '~/components/ui/button';
import { Skeleton } from '~/components/ui/skeleton';
import { Switch } from '~/components/ui/switch';
import { useDeleteRule, useRules, useToggleRule } from '~/hooks/rules';
import { cn } from '~/lib/utils';
import { ConfirmDeleteDialog } from './confirm-dialog';
import { RuleDialog } from './rule-dialog';
import { ruleOrigin, ruleScopeText, ruleUsageText, splitRules } from './rule-text';
import { useHashTarget } from './use-hash-target';

const PAGE = 10;

const RULES_HELP =
  'Revo sends the rules that are on to both review passes and drops any finding a rule covers. A rule the model follows in its first pass leaves no record, so “hid” counts only what the second pass and the rule filter removed.';

/**
 * Review quality → "What Revo learned" (spec 4.6): rules from Wrong votes,
 * GitHub feedback and by hand, with suggestions from resolved threads above
 * the list. Maintain or Admin edits; everyone else reads. `canEdit` is the
 * repo page's answer; the list's own answer wins once it has loaded.
 */
export function RulesPanel({ repoId, canEdit }: { repoId: string; canEdit: boolean }) {
  const rules = useRules(repoId);
  const editable = rules.data?.canEdit ?? canEdit;
  const [dialog, setDialog] = useState<{ rule: RepoRuleDto | null } | null>(null);
  const [deleting, setDeleting] = useState<RepoRuleDto | null>(null);
  const [showAll, setShowAll] = useState(false);
  const remove = useDeleteRule(repoId);
  const target = useHashTarget(rules.isSuccess);

  const groups = splitRules(rules.data?.items ?? []);
  const targetIndex = groups.rules.findIndex((r) => `rule-${r.id}` === target);
  const shown = showAll || targetIndex >= PAGE ? groups.rules : groups.rules.slice(0, PAGE);

  const confirmDelete = () => {
    if (!deleting) return;
    remove.mutate(deleting.id, {
      onSuccess: () => {
        toast.success(deleting.suggested ? 'Suggestion dismissed' : 'Rule deleted', {
          description: deleting.text,
        });
        setDeleting(null);
      },
    });
  };

  return (
    <section
      id="rules"
      aria-labelledby="rules-title"
      className="min-w-0 scroll-mt-28 rounded-3xl border border-border bg-card shadow-card"
    >
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 px-5 pt-5 sm:px-6 sm:pt-6">
        <div className="min-w-0 space-y-2">
          <p className="eyebrow text-xs">What Revo learned</p>
          <h2 id="rules-title" className="display text-[1.75rem] leading-tight sm:text-3xl">
            Rules
          </h2>
        </div>
        {editable ? (
          <Button variant="outline" size="sm" onClick={() => setDialog({ rule: null })}>
            <Add className="size-4" />
            Add a rule
          </Button>
        ) : null}
      </header>
      <div className="space-y-5 p-5 pt-3 sm:p-6 sm:pt-4">
        <p className="max-w-[68ch] text-sm text-pretty text-ink-soft">{RULES_HELP}</p>
        {!editable && rules.isSuccess ? (
          <p className="text-sm text-ink-soft">Changing rules needs the Maintain or Admin role on GitHub.</p>
        ) : null}

        {rules.isPending ? (
          <RulesSkeleton />
        ) : rules.isError ? (
          <ErrorState
            headingLevel={3}
            error={rules.error}
            message={rules.error.message}
            onRetry={() => void rules.refetch()}
          />
        ) : groups.rules.length === 0 && groups.suggested.length === 0 ? (
          <EmptyState
            headingLevel={3}
            icon={Book1}
            title="No rules yet"
            description="When someone votes Wrong on a finding, Revo writes a rule here so it does not raise the same thing again."
          />
        ) : (
          <>
            {groups.suggested.length > 0 ? (
              <Suggestions
                repoId={repoId}
                items={groups.suggested}
                canEdit={editable}
                target={target}
                onDismiss={setDeleting}
              />
            ) : null}
            {groups.rules.length > 0 ? (
              <ol className="divide-y divide-border border-y border-border" aria-label="Rules">
                {shown.map((r) => (
                  <RuleRow
                    key={r.id}
                    repoId={repoId}
                    rule={r}
                    canEdit={editable}
                    highlighted={target === `rule-${r.id}`}
                    onEdit={() => setDialog({ rule: r })}
                    onDelete={() => setDeleting(r)}
                  />
                ))}
              </ol>
            ) : null}
            {shown.length < groups.rules.length ? (
              <Button variant="outline" size="sm" onClick={() => setShowAll(true)}>
                Show {groups.rules.length - shown.length} more
              </Button>
            ) : null}
          </>
        )}
      </div>

      <RuleDialog
        repoId={repoId}
        rule={dialog?.rule ?? null}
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
        title={deleting?.suggested ? 'Dismiss this suggestion?' : 'Delete this rule?'}
        description={
          deleting?.suggested
            ? 'Revo will not suggest it again for this finding. Findings it would have hidden stay visible.'
            : 'Reviews stop receiving it from the next push on. Findings it hid in past reviews stay hidden there.'
        }
        confirmLabel={deleting?.suggested ? 'Dismiss' : 'Delete rule'}
        pending={remove.isPending}
        onConfirm={confirmDelete}
      />
    </section>
  );
}

/** "From #256 · “Date parsed…” · Dec 3 · maya-chen" with the PR as a link. */
function Origin({ rule }: { rule: RepoRuleDto }) {
  const o = ruleOrigin(rule);
  return (
    <p className="text-xs text-pretty break-words text-ink-soft">
      {o.lead}
      {o.pr ? (
        <>
          {' '}
          <Link
            href={`/prs/${o.pr.id}`}
            className="hit-area relative rounded-sm font-mono text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            #{o.pr.number}
          </Link>
        </>
      ) : null}
      {o.details.map((d) => (
        <span key={d}> · {d}</span>
      ))}
    </p>
  );
}

function RuleRow({
  repoId,
  rule,
  canEdit,
  highlighted,
  onEdit,
  onDelete,
}: {
  repoId: string;
  rule: RepoRuleDto;
  canEdit: boolean;
  highlighted: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const toggle = useToggleRule(repoId);
  const switchId = `rule-${rule.id}-switch`;
  return (
    <li
      id={`rule-${rule.id}`}
      className={cn(
        'grid scroll-mt-28 gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-6',
        highlighted && '-mx-3 rounded-2xl bg-accent-brand-soft/40 px-3',
      )}
    >
      <div className="min-w-0 space-y-1.5">
        <p
          id={`rule-${rule.id}-text`}
          className={cn(
            'text-[15px] text-pretty break-words',
            rule.enabled ? 'text-foreground' : 'text-ink-soft',
          )}
        >
          {rule.text}
        </p>
        <p className="font-mono text-xs break-words text-ink-soft">{ruleScopeText(rule)}</p>
        <Origin rule={rule} />
        <p className="tabular text-xs text-ink-soft">{ruleUsageText(rule)}</p>
        {rule.noisy ? (
          <p className="flex items-start gap-1.5 text-xs font-medium text-warn-ink">
            <Warning2 className="mt-px size-4 shrink-0" aria-hidden="true" />
            <span>
              Check this rule: it hides a lot · {rule.suppressed30d} findings in 30 days (
              {NOISY_RULE_SUPPRESSED_30D} or more)
            </span>
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end sm:self-start">
        {canEdit ? (
          <>
            <span className="flex items-center gap-2.5 pr-1">
              <Switch
                id={switchId}
                checked={rule.enabled}
                onCheckedChange={(enabled) => toggle.mutate({ ruleId: rule.id, enabled })}
                aria-describedby={`rule-${rule.id}-text`}
              />
              <label htmlFor={switchId} className="text-sm text-ink-soft">
                <span className="sr-only">Use this rule</span>
                <span aria-hidden="true">{rule.enabled ? 'On' : 'Off'}</span>
              </label>
            </span>
            <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Edit rule: ${rule.text}`}>
              <Edit2 className="size-4" />
              Edit
            </Button>
            <Button variant="ghost" size="sm" onClick={onDelete} aria-label={`Delete rule: ${rule.text}`}>
              <Trash className="size-4" />
              Delete
            </Button>
          </>
        ) : (
          <span className="text-sm text-ink-soft">{rule.enabled ? 'On' : 'Off'}</span>
        )}
      </div>
    </li>
  );
}

/** Disabled rules suggested by resolved threads: "Turn on" or "Dismiss". */
function Suggestions({
  repoId,
  items,
  canEdit,
  target,
  onDismiss,
}: {
  repoId: string;
  items: RepoRuleDto[];
  canEdit: boolean;
  target: string | null;
  onDismiss: (rule: RepoRuleDto) => void;
}) {
  const toggle = useToggleRule(repoId);
  return (
    <section
      aria-labelledby="rules-suggested-title"
      className="rounded-2xl border border-dashed border-border p-4 sm:p-5"
    >
      <h3 id="rules-suggested-title" className="flex items-center gap-2 text-sm font-medium">
        <Lamp className="size-4 text-accent-brand-ink" aria-hidden="true" />
        Suggested · {items.length}
      </h3>
      <p className="mt-1 text-xs text-ink-soft">
        Someone with write access resolved a Revo thread without changing the code. Resolving is not always a
        dismissal, so these stay off until a maintainer turns them on.
      </p>
      <ul className="mt-3 space-y-3">
        {items.map((r) => (
          <li
            key={r.id}
            id={`rule-${r.id}`}
            className={cn(
              'grid scroll-mt-28 gap-3 rounded-xl bg-paper-sunken p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center',
              target === `rule-${r.id}` && 'ring-2 ring-accent-brand/40',
            )}
          >
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-pretty break-words">{r.text}</p>
              <Origin rule={r} />
            </div>
            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={toggle.isPending}
                  onClick={() =>
                    toggle.mutate(
                      { ruleId: r.id, enabled: true },
                      { onSuccess: () => toast.success('Rule turned on', { description: r.text }) },
                    )
                  }
                  aria-label={`Turn on: ${r.text}`}
                >
                  Turn on
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onDismiss(r)}
                  aria-label={`Dismiss: ${r.text}`}
                >
                  Dismiss
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RulesSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading rules">
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-2 border-t border-border pt-4">
          <Skeleton className="h-5 w-4/5" />
          <Skeleton className="h-3.5 w-48" />
          <Skeleton className="h-3.5 w-64 max-w-full" />
        </div>
      ))}
    </div>
  );
}
