'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Refresh, TaskSquare } from 'iconsax-react';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import {
  CHECK_INSTRUCTIONS_MAX,
  CHECK_MODES,
  CHECK_NAME_MAX,
  RepoCheckBodySchema,
  type CheckMode,
  type RepoCheckBody,
  type RepoCheckDto,
} from '@revo/shared';
import { Button } from '~/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog';
import { Input } from '~/components/ui/input';
import { Textarea } from '~/components/ui/textarea';
import { useSaveCheck } from '~/hooks/checks';
import { cn } from '~/lib/utils';
import { ApiError } from '~/services/api/client';

const CHECK_PLACEHOLDER = 'Never call console.log in src/; use the logger.';

const MODE_CHOICES: Record<CheckMode, { title: string; help: string }> = {
  off: { title: 'Off', help: 'Kept here, not evaluated.' },
  warning: { title: 'Warning', help: 'Shown, never fails the check.' },
  error: { title: 'Error', help: 'Fails the Revo check.' },
};

function valuesOf(check: RepoCheckDto | null): RepoCheckBody {
  return { name: check?.name ?? '', instructions: check?.instructions ?? '', mode: check?.mode ?? 'warning' };
}

function serverMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof ApiError) return error.issues?.[0]?.message ?? error.message;
  return 'Something went wrong. Try again.';
}

/** Add or edit a custom check (spec 4.7): a name, plain-English instructions and a mode. */
export function CheckDialog({
  repoId,
  check,
  open,
  onOpenChange,
}: {
  repoId: string;
  /** null = a new check. */
  check: RepoCheckDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const save = useSaveCheck(repoId);
  const form = useForm<RepoCheckBody>({
    resolver: zodResolver(RepoCheckBodySchema),
    defaultValues: valuesOf(check),
  });
  const { reset } = form;
  const resetSave = save.reset;
  useEffect(() => {
    if (open) {
      reset(valuesOf(check));
      resetSave();
    }
  }, [open, check, reset, resetSave]);

  const errors = form.formState.errors;
  const name = useWatch({ control: form.control, name: 'name' }) ?? '';
  const instructions = useWatch({ control: form.control, name: 'instructions' }) ?? '';
  const serverError = serverMessage(save.error);
  const id = check ? `check-${check.id}-form` : 'check-new-form';

  const onSubmit = form.handleSubmit((body) =>
    save.mutate(
      { checkId: check?.id ?? null, body },
      {
        onSuccess: (saved) => {
          onOpenChange(false);
          toast.success(check ? 'Check saved' : 'Check added', { description: saved.name });
        },
      },
    ),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={onSubmit} noValidate className="grid gap-6">
          <DialogHeader>
            <span className="mb-1 grid size-10 place-items-center rounded-full bg-accent-brand-soft text-accent-brand-ink">
              <TaskSquare className="size-5" />
            </span>
            <DialogTitle className="display text-3xl font-normal">
              {check ? 'Edit the check' : 'Add a check'}
            </DialogTitle>
            <DialogDescription className="text-pretty">
              Revo checks every pull request against it in the same review, at no extra cost. Checks never
              change the score.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2">
            <label htmlFor={`${id}-name`} className="text-sm font-medium">
              Name
            </label>
            <Input
              id={`${id}-name`}
              autoComplete="off"
              maxLength={CHECK_NAME_MAX}
              placeholder="No console.log in src"
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${id}-name-error ${id}-name-count` : `${id}-name-count`}
              className="h-10"
              {...form.register('name')}
            />
            <div className="flex items-start justify-between gap-3">
              {errors.name ? (
                <p id={`${id}-name-error`} role="alert" className="text-sm text-bad-ink">
                  {errors.name.message}
                </p>
              ) : (
                <span />
              )}
              <span
                id={`${id}-name-count`}
                className="tabular shrink-0 font-mono text-xs text-muted-foreground"
              >
                {name.length} / {CHECK_NAME_MAX}
              </span>
            </div>
          </div>

          <div className="grid gap-2">
            <label htmlFor={`${id}-instructions`} className="text-sm font-medium">
              What to check
            </label>
            <Textarea
              id={`${id}-instructions`}
              rows={4}
              maxLength={CHECK_INSTRUCTIONS_MAX}
              placeholder={CHECK_PLACEHOLDER}
              aria-invalid={errors.instructions ? true : undefined}
              aria-describedby={
                errors.instructions
                  ? `${id}-instructions-error ${id}-instructions-count`
                  : `${id}-instructions-count`
              }
              className="bg-card"
              {...form.register('instructions')}
            />
            <div className="flex items-start justify-between gap-3">
              {errors.instructions ? (
                <p id={`${id}-instructions-error`} role="alert" className="text-sm text-bad-ink">
                  {errors.instructions.message}
                </p>
              ) : (
                <span />
              )}
              <span
                id={`${id}-instructions-count`}
                className="tabular shrink-0 font-mono text-xs text-muted-foreground"
              >
                {instructions.length.toLocaleString('en-US')} /{' '}
                {CHECK_INSTRUCTIONS_MAX.toLocaleString('en-US')}
              </span>
            </div>
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Mode</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {CHECK_MODES.map((mode) => (
                <label
                  key={mode}
                  className={cn(
                    'relative grid cursor-pointer content-start gap-1 rounded-2xl border border-border bg-card p-3 transition-colors hover:bg-paper-sunken',
                    'has-[:checked]:border-accent-brand has-[:checked]:bg-accent-brand-soft/40',
                    'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                  )}
                >
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <input
                      type="radio"
                      value={mode}
                      className="size-4 accent-accent-brand"
                      {...form.register('mode')}
                    />
                    {MODE_CHOICES[mode].title}
                  </span>
                  <span className="text-xs text-ink-soft">{MODE_CHOICES[mode].help}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {serverError ? (
            <p role="alert" className="rounded-xl bg-bad-soft px-3 py-2 text-sm text-bad-ink">
              {serverError}
            </p>
          ) : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="accent" disabled={save.isPending}>
              {save.isPending ? <Refresh className="size-4 animate-spin" /> : null}
              {check ? 'Save check' : 'Add check'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
