'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Add, Lock, Minus } from 'iconsax-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';
import { toast } from 'sonner';
import {
  CATEGORIES,
  CATEGORY_DESCRIPTIONS,
  CATEGORY_LABELS,
  DEFAULT_REPO_SETTINGS,
  DEFAULT_THRESHOLD,
  RepoSettingsSchema,
  type RepoSettingsDto,
} from '@revo/shared';
import { BudgetBanner } from '~/components/dashboard/budget-banner';
import { Meter } from '~/components/revo/stat-card';
import { Button } from '~/components/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '~/components/ui/input-group';
import { Slider } from '~/components/ui/slider';
import { Switch } from '~/components/ui/switch';
import { Textarea } from '~/components/ui/textarea';
import { useUpdateRepoSettings } from '~/hooks/repos';
import { formatMoney } from '~/lib/format';
import { cn } from '~/lib/utils';
import {
  changedFields,
  RepoSettingsFormSchema,
  restorableDraft,
  settingsFormKey,
  type RepoSettingsFormValues,
  type SettingsDraft,
} from '~/schemas/repo-settings';
import { useUiStore } from '~/store/ui.store';
import type { RepoSettingsPageDto } from '~/types/repo';
import { GlobEditor } from './glob-editor';
import { ScoreBands } from './score-bands';
import { thresholdHelp, thresholdValueText } from './threshold';
import { UnsavedChangesGuard } from './unsaved-changes-guard';

const INSTRUCTIONS_MAX = RepoSettingsSchema.shape.instructions.maxLength ?? 2000;
const MAX_FINDINGS = RepoSettingsSchema.shape.maxFindings.maxValue ?? 10;

function toValues(s: RepoSettingsDto): RepoSettingsFormValues {
  const { repoId: _repoId, updatedAt: _updatedAt, ...values } = s;
  return values;
}

function Section({
  id,
  index,
  title,
  description,
  children,
}: {
  id?: string;
  index: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id ?? index}-title`}
      className="grid scroll-mt-28 gap-5 border-t border-border py-9 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-12"
    >
      <div className="space-y-2">
        <p className="eyebrow">{index}</p>
        <h2 id={`${id ?? index}-title`} className="display text-3xl">
          {title}
        </h2>
        <p className="text-sm text-pretty text-muted-foreground">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function SwitchRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-6 py-4 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <label htmlFor={id} className="text-[15px] font-medium">
          {label}
        </label>
        <p id={`${id}-desc`} className="mt-1 text-sm text-muted-foreground">
          {description}
        </p>
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        aria-describedby={`${id}-desc`}
        className="mt-0.5"
      />
    </div>
  );
}

/**
 * Spec 11.6: every repo setting, validated with the shared schema, saved through PATCH.
 * Unsaved edits survive leaving the form (spec F17): they are kept as a draft in the UI
 * store for the session and restored on return; the guard asks before link navigation.
 */
export function RepoSettingsForm({ page }: { page: RepoSettingsPageDto }) {
  const update = useUpdateRepoSettings(page.repo.id);
  const draftKey = settingsFormKey(page.repo.id);
  const setFormDraft = useUiStore((s) => s.setFormDraft);
  const [draft] = useState(() =>
    restorableDraft(useUiStore.getState().formDrafts[draftKey], toValues(page.settings)),
  );
  const [restored, setRestored] = useState(draft !== null);
  const [wasDirty, setWasDirty] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const form = useForm<RepoSettingsFormValues>({
    resolver: zodResolver(RepoSettingsFormSchema) as Resolver<RepoSettingsFormValues>,
    defaultValues: toValues(page.settings),
    mode: 'onChange',
  });
  const { control, register, handleSubmit, reset, setValue, getValues, formState } = form;
  const { errors, isDirty } = formState;
  /** The saved values the edits are made from (the form's defaults). */
  const base = formState.defaultValues as RepoSettingsFormValues;

  // "Kept from earlier" names restored edits only: once the form is back to clean
  // (edited back by hand, discarded or saved), later edits are new.
  if (isDirty !== wasDirty) {
    setWasDirty(isDirty);
    if (!isDirty && restored) setRestored(false);
  }

  // A clean form follows the saved values. While editing, newer saved values (a pause
  // from /repos, another tab) replace every field but the edited ones.
  const settingsSeen = useRef(page.settings);
  useEffect(() => {
    const saved = toValues(page.settings);
    if (!isDirty) {
      settingsSeen.current = page.settings;
      reset(saved);
      return;
    }
    if (settingsSeen.current === page.settings) return;
    // The form's defaults are the values seen last, so the edits are what differs from them.
    const edits = changedFields(getValues(), toValues(settingsSeen.current));
    settingsSeen.current = page.settings;
    reset(saved);
    reset({ ...saved, ...edits }, { keepDefaultValues: true });
  }, [page.settings, isDirty, reset, getValues]);

  // The saved values stay the defaults, so the restored draft reads as unsaved.
  useEffect(() => {
    if (draft) reset(draft, { keepDefaultValues: true });
  }, [draft, reset]);

  const values = useWatch({ control });
  useEffect(
    () => setFormDraft(draftKey, isDirty ? ({ base, values } as SettingsDraft) : null),
    [draftKey, isDirty, base, values, setFormDraft],
  );

  const discard = () => {
    reset(toValues(page.settings));
    setFormDraft(draftKey, null);
    update.reset();
  };

  // Only the edited fields are sent, so a setting changed elsewhere meanwhile is not overwritten.
  const onSubmit = handleSubmit((submitted) => {
    const edits = changedFields(submitted, base);
    update.mutate(
      edits.ignoreGlobs ? { ...edits, ignoreGlobs: edits.ignoreGlobs.map((g) => g.trim()) } : edits,
      {
        onSuccess: (saved) => {
          reset(toValues(saved));
          setFormDraft(draftKey, null);
          toast.success('Settings saved', {
            description: `The next review on ${page.repo.fullName} uses them.`,
          });
        },
        // The save bar holds the error too; at the top the toast never covers its buttons.
        onError: (error) => toast.error(error.message, { position: 'top-center' }),
      },
    );
  });

  // ⌘S / Ctrl+S saves while there is something to save.
  const canSave = isDirty && page.canEdit && !update.isPending;
  useEffect(() => {
    if (!canSave) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      formRef.current?.requestSubmit();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canSave]);

  const [threshold, instructions, globs, budget, enabled] = useWatch({
    control,
    name: ['threshold', 'instructions', 'ignoreGlobs', 'monthlyBudgetUsd', 'enabled'],
  });
  const freeTier = page.aiAccess.effective === 'free';
  const saveError = update.isError ? update.error.message.replace(/\.$/, '') : null;

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      noValidate
      className="pb-36"
      aria-label={`Settings for ${page.repo.fullName}`}
    >
      <UnsavedChangesGuard formKey={draftKey} dirty={isDirty} onDiscard={discard} />
      {page.canEdit ? null : (
        <p
          role="note"
          className="mb-8 rounded-2xl border border-border bg-paper-sunken px-4 py-3 text-sm text-ink-soft"
        >
          View only. Changing these settings needs the Maintain or Admin role on this repo on GitHub.
        </p>
      )}
      <fieldset
        disabled={!page.canEdit}
        className="min-w-0 disabled:[&_[role=switch]]:opacity-60 disabled:[&_label]:cursor-not-allowed"
      >
        <Section
          index="01"
          title="Reviews"
          description="When Revo runs on this repo, and how loud it is on GitHub."
        >
          <div className="divide-y divide-border rounded-3xl border border-border bg-card p-5 shadow-card sm:p-6">
            <Controller
              control={control}
              name="enabled"
              render={({ field }) => (
                <SwitchRow
                  id="enabled"
                  label="Reviews enabled"
                  description={
                    field.value
                      ? 'New and updated pull requests are reviewed.'
                      : 'Paused: nothing is reviewed or posted.'
                  }
                  checked={field.value}
                  onChange={field.onChange}
                />
              )}
            />
            <Controller
              control={control}
              name="reviewDrafts"
              render={({ field }) => (
                <SwitchRow
                  id="reviewDrafts"
                  label="Review draft PRs"
                  description="Off by default: drafts change a lot and cost money."
                  checked={field.value}
                  onChange={field.onChange}
                />
              )}
            />
            <Controller
              control={control}
              name="reviewBots"
              render={({ field }) => (
                <SwitchRow
                  id="reviewBots"
                  label="Review bot PRs"
                  description="Dependabot, Renovate and other bots are skipped unless this is on."
                  checked={field.value}
                  onChange={field.onChange}
                />
              )}
            />
            <Controller
              control={control}
              name="inlineComments"
              render={({ field }) => (
                <SwitchRow
                  id="inlineComments"
                  label="Inline comments"
                  description="Majors and blockers also get a comment on their line. The summary comment is always posted."
                  checked={field.value}
                  onChange={field.onChange}
                />
              )}
            />
          </div>
        </Section>

        <Section
          index="02"
          title="Model"
          description="Both passes, find and verify, use this model. Prices per million tokens."
        >
          {freeTier ? (
            <p
              role="note"
              className="mb-4 rounded-2xl border border-border bg-paper-sunken px-4 py-3 text-sm text-ink-soft"
            >
              {page.aiAccess.accountLogin} is on Revo&rsquo;s free tier, which runs Haiku and Sonnet.{' '}
              <Link
                href="/repos#ai-access"
                className="font-medium text-accent-brand-ink underline-offset-4 hover:underline"
              >
                Add your own Anthropic API key
              </Link>{' '}
              to use Opus.
            </p>
          ) : null}
          <Controller
            control={control}
            name="model"
            render={({ field }) => (
              <fieldset className="grid gap-3 sm:grid-cols-3">
                <legend className="sr-only">Model</legend>
                {page.models.map((m) => {
                  const checked = field.value === m.id;
                  const locked = freeTier && !page.aiAccess.freeTierModels.includes(m.id);
                  return (
                    <label
                      key={m.id}
                      className={cn(
                        'relative flex flex-col rounded-3xl border bg-card p-5 shadow-card transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                        locked && !checked ? 'cursor-not-allowed' : 'cursor-pointer',
                        checked
                          ? 'border-accent-brand ring-1 ring-accent-brand'
                          : locked
                            ? 'border-dashed border-border'
                            : 'border-border hover:border-foreground/25',
                      )}
                    >
                      <input
                        type="radio"
                        name={field.name}
                        value={m.id}
                        checked={checked}
                        disabled={locked && !checked}
                        aria-describedby={locked ? `model-${m.id}-locked` : undefined}
                        onChange={() => field.onChange(m.id)}
                        className="sr-only"
                      />
                      <span className="flex items-center justify-between gap-2">
                        <span
                          className={cn('display text-2xl', locked && !checked && 'text-muted-foreground')}
                        >
                          {m.name.replace('Claude ', '')}
                        </span>
                        <span
                          aria-hidden="true"
                          className={cn(
                            'grid size-4 place-items-center rounded-full border',
                            checked ? 'border-accent-brand' : 'border-border',
                          )}
                        >
                          {checked ? <span className="size-2 rounded-full bg-accent-brand" /> : null}
                        </span>
                      </span>
                      <span className="mt-2 flex-1 text-sm text-muted-foreground">{m.description}</span>
                      {locked ? (
                        <span
                          id={`model-${m.id}-locked`}
                          className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-ink-soft"
                        >
                          <Lock className="size-3.5" />
                          {checked ? 'Runs on Sonnet on the free tier' : 'Needs your own API key'}
                        </span>
                      ) : null}
                      <span className="tabular mt-4 border-t border-border pt-3 font-mono text-xs text-ink-soft">
                        {formatMoney(m.inputPerMTok)} in · {formatMoney(m.outputPerMTok)} out
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            )}
          />
        </Section>

        <Section
          index="03"
          title="What to check"
          description="Categories the model looks for. Style and naming are never reported."
        >
          <Controller
            control={control}
            name="categories"
            render={({ field }) => (
              <fieldset aria-describedby={errors.categories ? 'categories-error' : undefined}>
                <legend className="sr-only">Categories checked</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {CATEGORIES.map((c) => {
                    const on = field.value.includes(c);
                    return (
                      <label
                        key={c}
                        className={cn(
                          'flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                          on
                            ? 'border-foreground/25 bg-card shadow-card'
                            : 'border-dashed border-border text-muted-foreground',
                        )}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={on}
                          onChange={() =>
                            field.onChange(
                              on
                                ? field.value.filter((x) => x !== c)
                                : CATEGORIES.filter((x) => x === c || field.value.includes(x)),
                            )
                          }
                        />
                        <span
                          aria-hidden="true"
                          className={cn(
                            'mt-0.5 grid size-4 shrink-0 place-items-center rounded-[5px] border transition-colors',
                            on ? 'border-foreground bg-foreground text-background' : 'border-border',
                          )}
                        >
                          {on ? (
                            <svg
                              viewBox="0 0 12 12"
                              className="size-2.5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                            >
                              <path d="M2.5 6.5l2.2 2.2L9.5 3.8" />
                            </svg>
                          ) : null}
                        </span>
                        <span className="min-w-0">
                          <span className={cn('block font-mono text-[13px]', on && 'text-foreground')}>
                            #{c}
                          </span>
                          <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                            <span className="sr-only">{CATEGORY_LABELS[c]}: </span>
                            {CATEGORY_DESCRIPTIONS[c]}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {errors.categories ? (
                  <p id="categories-error" role="alert" className="mt-3 text-sm text-bad-ink">
                    {errors.categories.message}
                  </p>
                ) : null}
              </fieldset>
            )}
          />
        </Section>

        <Section
          index="04"
          title="Score"
          description="The GitHub check fails under the threshold, or with any blocker."
        >
          <div className="grid gap-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <div className="rounded-3xl border border-border bg-card p-5 shadow-card sm:p-6">
              <div className="flex items-baseline justify-between gap-4">
                <p id="threshold-label" className="text-[15px] font-medium">
                  Fail the GitHub check below
                </p>
                <span className="display tabular text-5xl leading-none" aria-hidden="true">
                  {threshold}
                </span>
              </div>
              <Controller
                control={control}
                name="threshold"
                render={({ field }) => (
                  <Slider
                    className="mt-6 [&_[data-slot=slider-thumb]]:hit-area [&_[data-slot=slider-thumb]]:relative"
                    min={0}
                    max={100}
                    step={1}
                    value={[field.value]}
                    onValueChange={([v]) => field.onChange(v ?? 0)}
                    disabled={!page.canEdit}
                    thumbLabel="Fail the GitHub check below"
                    thumbValueText={thresholdValueText}
                  />
                )}
              />
              <ScoreBands threshold={threshold} className="mt-3" />
              <p className="mt-4 text-sm text-pretty text-muted-foreground">{thresholdHelp(threshold)}</p>
              <p className="mt-2 font-mono text-xs text-muted-foreground">Default {DEFAULT_THRESHOLD}</p>
            </div>
            <div className="rounded-3xl border border-border bg-card p-5 shadow-card sm:p-6">
              <p id="max-findings-label" className="text-[15px] font-medium">
                Max findings posted
              </p>
              <Controller
                control={control}
                name="maxFindings"
                render={({ field }) => (
                  <div
                    className="mt-4 flex items-center gap-4"
                    role="group"
                    aria-labelledby="max-findings-label"
                  >
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="One fewer finding"
                      disabled={field.value <= 1}
                      onClick={() => field.onChange(field.value - 1)}
                    >
                      <Minus className="size-[18px]" />
                    </Button>
                    <output
                      className="display tabular w-12 text-center text-5xl leading-none"
                      aria-live="polite"
                    >
                      {field.value}
                    </output>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="One more finding"
                      disabled={field.value >= MAX_FINDINGS}
                      onClick={() => field.onChange(field.value + 1)}
                    >
                      <Add className="size-[18px]" />
                    </Button>
                  </div>
                )}
              />
              <p className="mt-4 font-mono text-xs text-muted-foreground">
                Few comments, all important ·{' '}
                <span className="whitespace-nowrap">Default {DEFAULT_REPO_SETTINGS.maxFindings}</span>
              </p>
            </div>
          </div>
        </Section>

        <Section
          index="05"
          title="Ignored files"
          description="Glob patterns from the repo root. Matching files are never sent to the model."
        >
          <div className="rounded-3xl border border-border bg-card p-5 shadow-card sm:p-6">
            <GlobEditor
              globs={globs}
              errors={Array.isArray(errors.ignoreGlobs) ? errors.ignoreGlobs : undefined}
              onChange={(next) => setValue('ignoreGlobs', next, { shouldDirty: true, shouldValidate: true })}
              builtIn={page.builtInIgnoreGlobs}
            />
            {errors.ignoreGlobs && !Array.isArray(errors.ignoreGlobs) ? (
              <p role="alert" className="mt-3 text-sm text-bad-ink">
                {errors.ignoreGlobs.message}
              </p>
            ) : null}
          </div>
        </Section>

        <Section
          index="06"
          title="Custom instructions"
          description="House rules the model reads after its fixed prompt, in plain sentences."
        >
          <div className="space-y-2">
            <label htmlFor="instructions" className="sr-only">
              Custom instructions
            </label>
            <Textarea
              id="instructions"
              rows={6}
              {...register('instructions')}
              aria-invalid={Boolean(errors.instructions)}
              aria-describedby="instructions-count"
              placeholder="Example: We use Zod for all input validation."
              className="min-h-36 bg-card leading-relaxed placeholder:text-muted-foreground placeholder:italic"
            />
            <div className="flex items-center justify-between gap-3">
              {errors.instructions ? (
                <p role="alert" className="text-sm text-bad-ink">
                  {errors.instructions.message}
                </p>
              ) : (
                <span />
              )}
              <span
                id="instructions-count"
                className={cn(
                  'tabular font-mono text-xs',
                  instructions.length > INSTRUCTIONS_MAX
                    ? 'text-bad-ink'
                    : instructions.length > INSTRUCTIONS_MAX * 0.9
                      ? 'text-warn-ink'
                      : 'text-muted-foreground',
                )}
              >
                {instructions.length.toLocaleString('en-US')} / {INSTRUCTIONS_MAX.toLocaleString('en-US')}
              </span>
            </div>
          </div>
        </Section>

        <Section
          id="budget"
          index="07"
          title="Monthly budget"
          description="When this month’s reviews cost this much, reviews stop until the 1st."
        >
          <div className="space-y-4 rounded-3xl border border-border bg-card p-5 shadow-card sm:p-6">
            <BudgetBanner
              budgets={page.budget.reached && enabled ? [page.budget] : []}
              showSettingsLink={false}
            />
            <div className="grid gap-6 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-end">
              <div className="space-y-2">
                <label htmlFor="monthlyBudgetUsd" className="text-[15px] font-medium">
                  Budget (USD)
                </label>
                <InputGroup className="h-11">
                  <InputGroupAddon className="font-mono">$</InputGroupAddon>
                  <InputGroupInput
                    id="monthlyBudgetUsd"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step={1}
                    {...register('monthlyBudgetUsd', { valueAsNumber: true })}
                    aria-invalid={Boolean(errors.monthlyBudgetUsd)}
                    className="tabular font-mono"
                  />
                </InputGroup>
                {errors.monthlyBudgetUsd ? (
                  <p role="alert" className="text-sm text-bad-ink">
                    Enter an amount from $0 to $10,000.
                  </p>
                ) : null}
              </div>
              <div className="space-y-2">
                <p className="flex items-baseline justify-between gap-3 font-mono text-xs">
                  <span className="text-muted-foreground">Spent this month</span>
                  <span className="tabular">
                    {formatMoney(page.budget.spentUsd)}
                    <span className="text-muted-foreground">
                      {' '}
                      / {Number.isFinite(budget) ? formatMoney(budget) : '—'}
                    </span>
                  </span>
                </p>
                <Meter
                  value={page.budget.spentUsd}
                  max={Number.isFinite(budget) ? budget : 0}
                  kind="budget"
                  label="Spent this month against the budget"
                />
              </div>
            </div>
            <p className="font-mono text-xs text-muted-foreground">
              Set $0 to stop reviews on this repo at once.
            </p>
          </div>
        </Section>
      </fieldset>

      <AnimatePresence>
        {isDirty ? (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-3"
          >
            <div
              role="region"
              aria-label="Unsaved changes"
              className={cn(
                'pointer-events-auto w-full max-w-xl border border-border/70 bg-glass shadow-float backdrop-blur-xl',
                saveError || restored
                  ? 'space-y-2 rounded-3xl p-2 pl-4 sm:pl-5'
                  : 'rounded-full py-2 pr-2 pl-4 sm:pl-5',
              )}
            >
              {saveError ? (
                <p role="alert" className="pt-1.5 pr-2 text-sm break-words text-bad-ink">
                  Could not save: {saveError}. Your changes are still here.
                </p>
              ) : restored ? (
                <p className="pt-1.5 pr-2 text-sm text-ink-soft">Unsaved changes kept from earlier</p>
              ) : null}
              <div className="flex items-center gap-2 sm:gap-3">
                <span className="relative flex size-2" aria-hidden="true">
                  <span className="absolute inset-0 animate-ping rounded-full bg-accent-brand opacity-50" />
                  <span className="relative size-2 rounded-full bg-accent-brand" />
                </span>
                <span className="mr-auto truncate text-sm">
                  Unsaved<span className="hidden sm:inline"> changes</span>
                </span>
                <Button type="button" variant="ghost" size="sm" onClick={discard}>
                  Discard
                </Button>
                <Button
                  type="submit"
                  variant="accent"
                  size="sm"
                  disabled={update.isPending}
                  aria-keyshortcuts="Meta+S Control+S"
                >
                  {update.isPending ? 'Saving…' : 'Save changes'}
                </Button>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </form>
  );
}
