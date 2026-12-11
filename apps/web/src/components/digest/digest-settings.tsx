'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Messages2, Sms } from 'iconsax-react';
import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';
import { toast } from 'sonner';
import { WEEKDAY_LABELS, type DigestChannel } from '@revo/shared';
import { SettingsSection } from '~/components/repos/settings-section';
import { useUnsavedChanges } from '~/components/repos/unsaved-changes-guard';
import { ErrorState } from '~/components/shared/error-state';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { Skeleton } from '~/components/ui/skeleton';
import { Switch } from '~/components/ui/switch';
import { useDigestSettings, useRemoveSlackWebhook, useSaveDigest } from '~/hooks/digest';
import { formatRelative } from '~/lib/format';
import { cn } from '~/lib/utils';
import { ApiError } from '~/services/api/client';
import { useUiStore } from '~/store/ui.store';
import type { DigestSettingsDto } from '~/types/digest';
import {
  digestFormKey,
  digestFormSchema,
  restorableDigestDraft,
  toBody,
  toFormValues,
  type DigestDraft,
  type DigestFormValues,
} from './digest-form';
import { DigestPreviewDialog } from './digest-preview-dialog';
import { DigestTestDialog } from './digest-test-dialog';
import { RecipientsEditor } from './recipients-editor';

export type DigestSettingsProps = { repoId: string };

const CHANNELS: {
  value: DigestChannel;
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  { value: 'email', label: 'Email', description: 'To up to 10 addresses.', icon: Sms },
  {
    value: 'slack',
    label: 'Slack',
    description: 'To one channel, through an incoming webhook.',
    icon: Messages2,
  },
];

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

const errorText = (error: unknown) =>
  error instanceof ApiError
    ? (error.issues?.[0]?.message ?? error.message)
    : 'Something went wrong. Try again.';

/**
 * Settings section 08 "Weekly digest" (spec 4.9, `id="digest"`): its own form
 * with an inline save button (the floating bar belongs to sections 01–07), its
 * own dirty key and kept draft (`digest:<repoId>`), preview and test. View
 * only below Maintain; the preview stays open to everyone.
 */
export function DigestSettings({ repoId }: DigestSettingsProps) {
  const query = useDigestSettings(repoId);
  return (
    <SettingsSection
      id="digest"
      index="08"
      title="Weekly digest"
      description="Once a week: what Revo raised, what a later push fixed, and what was merged."
    >
      {query.isPending ? (
        <div aria-busy="true" aria-label="Loading the digest settings" className="space-y-4">
          <Skeleton className="h-72 rounded-3xl" />
        </div>
      ) : query.isError ? (
        <ErrorState
          title="The digest settings did not load"
          error={query.error}
          onRetry={() => void query.refetch()}
          headingLevel={3}
        />
      ) : (
        <DigestForm repoId={repoId} settings={query.data} />
      )}
    </SettingsSection>
  );
}

function DigestForm({ repoId, settings }: { repoId: string; settings: DigestSettingsDto }) {
  const save = useSaveDigest(repoId);
  const removeWebhook = useRemoveSlackWebhook(repoId);
  const draftKey = digestFormKey(repoId);
  const setFormDraft = useUiStore((s) => s.setFormDraft);
  const [draft] = useState(() =>
    restorableDigestDraft(useUiStore.getState().formDrafts[draftKey], toFormValues(settings)),
  );
  const [replacing, setReplacing] = useState(false);
  const resolver = useMemo(
    () => zodResolver(digestFormSchema(settings.slack.saved)) as Resolver<DigestFormValues>,
    [settings.slack.saved],
  );
  const form = useForm<DigestFormValues>({
    resolver,
    defaultValues: toFormValues(settings),
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const { control, register, handleSubmit, reset, formState } = form;
  const { errors, isDirty } = formState;
  const base = formState.defaultValues as DigestFormValues;

  // A clean form follows the saved values (a removed webhook, a save in another tab).
  useEffect(() => {
    if (!isDirty) reset(toFormValues(settings));
  }, [settings, isDirty, reset]);

  // The saved values stay the defaults, so a restored draft reads as unsaved.
  useEffect(() => {
    if (draft) reset(draft, { keepDefaultValues: true });
  }, [draft, reset]);

  const values = useWatch({ control });
  useEffect(
    () => setFormDraft(draftKey, isDirty ? ({ base, values } as DigestDraft) : null),
    [draftKey, isDirty, base, values, setFormDraft],
  );

  const discard = () => {
    reset(toFormValues(settings));
    setReplacing(false);
    setFormDraft(draftKey, null);
    save.reset();
  };
  useUnsavedChanges(draftKey, isDirty, discard);

  const onSubmit = handleSubmit((submitted) =>
    save.mutate(toBody(submitted), {
      onSuccess: (saved) => {
        reset(toFormValues(saved));
        setReplacing(false);
        setFormDraft(draftKey, null);
        toast.success('Digest settings saved', {
          description: saved.enabled
            ? `Next digest on ${WEEKDAY_LABELS[saved.weekday]} at 08:00 UTC.`
            : 'The weekly digest is off.',
        });
      },
    }),
  );

  const [enabled, channel, weekday] = useWatch({ control, name: ['enabled', 'channel', 'weekday'] });
  const canEdit = settings.canEdit;
  const urlRef = useRef<HTMLInputElement | null>(null);
  const showUrlField = !settings.slack.saved || replacing;
  const urlField = register('slackWebhookUrl');

  return (
    <div className="space-y-4">
      {canEdit ? null : (
        <p
          role="note"
          className="rounded-2xl border border-border bg-paper-sunken px-4 py-3 text-sm text-ink-soft"
        >
          View only. Changing the digest needs the Maintain or Admin role on this repo on GitHub.
        </p>
      )}
      <form onSubmit={onSubmit} noValidate aria-label="Weekly digest settings">
        <fieldset
          disabled={!canEdit}
          className="min-w-0 divide-y divide-border rounded-3xl border border-border bg-card p-5 shadow-card disabled:[&_[role=switch]]:opacity-60 sm:p-6"
        >
          <legend className="sr-only">Weekly digest</legend>
          <div className="flex items-start justify-between gap-6 pb-5">
            <div className="min-w-0">
              <label htmlFor="digest-enabled" className="text-[15px] font-medium">
                Send the weekly digest
              </label>
              <p id="digest-enabled-desc" className="mt-1 text-sm text-muted-foreground">
                {enabled
                  ? `Every ${WEEKDAY_LABELS[weekday]} at 08:00 UTC.`
                  : 'Off: nothing is sent. The preview still works.'}
              </p>
            </div>
            <Controller
              control={control}
              name="enabled"
              render={({ field }) => (
                <Switch
                  id="digest-enabled"
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  aria-describedby="digest-enabled-desc"
                  className="mt-0.5"
                />
              )}
            />
          </div>

          <div className="space-y-3 py-5">
            <Controller
              control={control}
              name="channel"
              render={({ field }) => (
                <fieldset className="grid gap-3 sm:grid-cols-2">
                  <legend className="mb-3 text-[15px] font-medium">Send to</legend>
                  {CHANNELS.map((c) => {
                    const checked = field.value === c.value;
                    return (
                      <label
                        key={c.value}
                        className={cn(
                          'flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:disabled]:cursor-not-allowed',
                          checked
                            ? 'border-accent-brand ring-1 ring-accent-brand'
                            : 'border-border hover:border-foreground/25',
                        )}
                      >
                        <input
                          type="radio"
                          name={field.name}
                          value={c.value}
                          checked={checked}
                          onChange={() => field.onChange(c.value)}
                          className="sr-only"
                        />
                        <c.icon className="mt-0.5 size-5 text-ink-soft" />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">{c.label}</span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">{c.description}</span>
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
              )}
            />
          </div>

          <div className="py-5">
            {channel === 'email' ? (
              <Controller
                control={control}
                name="recipients"
                render={({ field }) => (
                  <RecipientsEditor
                    value={field.value}
                    onChange={field.onChange}
                    disabled={!canEdit}
                    error={errors.recipients?.message}
                  />
                )}
              />
            ) : (
              <div className="space-y-3">
                {showUrlField ? (
                  <>
                    <label htmlFor="digest-slack-url" className="text-[15px] font-medium">
                      Slack webhook URL
                    </label>
                    <Input
                      id="digest-slack-url"
                      type="url"
                      inputMode="url"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="https://hooks.slack.com/services/…"
                      aria-invalid={errors.slackWebhookUrl ? true : undefined}
                      aria-describedby={
                        errors.slackWebhookUrl ? 'digest-slack-error digest-slack-help' : 'digest-slack-help'
                      }
                      className="h-10 bg-card font-mono"
                      {...urlField}
                      ref={(el) => {
                        urlField.ref(el);
                        urlRef.current = el;
                      }}
                    />
                    {errors.slackWebhookUrl ? (
                      <p id="digest-slack-error" role="alert" className="text-sm text-bad-ink">
                        {errors.slackWebhookUrl.message}
                      </p>
                    ) : null}
                    <p id="digest-slack-help" className="text-xs text-muted-foreground">
                      Create an incoming webhook for a channel in Slack and paste its URL. Revo stores it
                      encrypted and never shows it again.
                    </p>
                    {replacing ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          form.setValue('slackWebhookUrl', '', { shouldDirty: true });
                          setReplacing(false);
                        }}
                      >
                        Keep the saved webhook
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <>
                    <p className="text-[15px] font-medium">Slack webhook</p>
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-paper-sunken px-4 py-3">
                      <span className="font-mono text-sm">Saved · ends in …{settings.slack.hint}</span>
                      {canEdit ? (
                        <span className="flex gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setReplacing(true);
                              requestAnimationFrame(() => urlRef.current?.focus());
                            }}
                          >
                            Replace
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-bad-ink hover:text-bad-ink"
                            disabled={removeWebhook.isPending}
                            onClick={() =>
                              removeWebhook.mutate(undefined, {
                                onSuccess: () => toast.success('Slack webhook removed'),
                              })
                            }
                          >
                            Remove
                          </Button>
                        </span>
                      ) : null}
                    </div>
                    {removeWebhook.isError ? (
                      <p role="alert" className="text-sm text-bad-ink">
                        {errorText(removeWebhook.error)}
                      </p>
                    ) : null}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4 pt-5">
            <div className="space-y-2">
              <label id="digest-weekday-label" htmlFor="digest-weekday" className="text-[15px] font-medium">
                Day
              </label>
              <Controller
                control={control}
                name="weekday"
                render={({ field }) => (
                  <Select
                    value={String(field.value)}
                    onValueChange={(v) => field.onChange(Number(v))}
                    disabled={!canEdit}
                  >
                    <SelectTrigger
                      id="digest-weekday"
                      aria-describedby="digest-weekday-help"
                      className="h-10 w-44 bg-card pointer-coarse:min-h-11"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WEEKDAYS.map((d) => (
                        <SelectItem key={d} value={String(d)}>
                          {WEEKDAY_LABELS[d]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <p id="digest-weekday-help" className="text-xs text-muted-foreground">
                Sent at 08:00 UTC.
              </p>
            </div>
            {canEdit ? (
              <div className="flex flex-wrap items-center gap-2">
                {isDirty ? (
                  <Button type="button" variant="ghost" onClick={discard}>
                    Discard
                  </Button>
                ) : null}
                <Button type="submit" variant="accent" disabled={!isDirty || save.isPending}>
                  {save.isPending ? 'Saving…' : 'Save digest settings'}
                </Button>
              </div>
            ) : null}
          </div>
          {save.isError ? (
            <p role="alert" className="pt-4 text-sm text-bad-ink">
              Could not save: {errorText(save.error).replace(/\.$/, '')}. Your changes are still here.
            </p>
          ) : null}
        </fieldset>
      </form>

      {/* Outside the form: the dialogs' own forms submit through React portals. */}
      <div className="flex flex-wrap items-center gap-2">
        <DigestPreviewDialog repoId={repoId} />
        {canEdit && settings.saved ? (
          <DigestTestDialog repoId={repoId} settings={settings} unsaved={isDirty} />
        ) : null}
      </div>
      <DigestStatus settings={settings} />
    </div>
  );
}

/** Last weekly send, its error, and the last test. */
function DigestStatus({ settings }: { settings: DigestSettingsDto }) {
  const now = new Date();
  const lines: { text: string; bad: boolean }[] = [];
  if (settings.lastSentAt)
    lines.push({ text: `Last digest sent ${formatRelative(settings.lastSentAt, now)}.`, bad: false });
  if (settings.lastError) lines.push({ text: `The last send failed: ${settings.lastError}`, bad: true });
  if (settings.lastTest)
    lines.push(
      settings.lastTest.status === 'sent'
        ? { text: `Last test: sent ${formatRelative(settings.lastTest.at, now)}.`, bad: false }
        : {
            text: `Last test: failed ${formatRelative(settings.lastTest.at, now)}: ${settings.lastTest.error ?? 'no reason given'}`,
            bad: true,
          },
    );
  if (settings.canEdit && !settings.saved)
    lines.push({ text: 'Save the settings once to send a test.', bad: false });
  if (lines.length === 0) return null;
  return (
    <ul className="space-y-1 font-mono text-xs">
      {lines.map((l) => (
        <li key={l.text} className={l.bad ? 'text-bad-ink' : 'text-muted-foreground'}>
          {l.text}
        </li>
      ))}
    </ul>
  );
}
