'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Book1, Refresh } from 'iconsax-react';
import { useEffect } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  RepoRuleBodySchema,
  RULE_TEXT_MAX,
  type RepoRuleDto,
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui/select';
import { Textarea } from '~/components/ui/textarea';
import { useSaveRule } from '~/hooks/rules';
import { ApiError } from '~/services/api/client';

type RuleFormValues = z.input<typeof RepoRuleBodySchema>;
type RuleFormOutput = z.output<typeof RepoRuleBodySchema>;

const ANY_CATEGORY = 'any';
const TEXT_PLACEHOLDER = 'Do not report missing null checks on values the API schema already validates.';

function valuesOf(rule: RepoRuleDto | null): RuleFormValues {
  return {
    text: rule?.text ?? '',
    pathGlob: rule?.pathGlob ?? '',
    category: rule?.category ?? null,
  };
}

function serverMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof ApiError) return error.issues?.[0]?.message ?? error.message;
  return 'Something went wrong. Try again.';
}

/**
 * Add a rule by hand or edit one (spec 4.6): the text both review passes read,
 * and the folder and category the rule filter matches. RHF + the shared Zod
 * schema; the glob is checked with `globError`. `onSaved` gets the saved rule.
 */
export function RuleDialog({
  repoId,
  rule,
  open,
  onOpenChange,
  onSaved,
}: {
  repoId: string;
  /** null = a new rule written by hand. */
  rule: RepoRuleDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (rule: RepoRuleDto) => void;
}) {
  const save = useSaveRule(repoId);
  const form = useForm<RuleFormValues, unknown, RuleFormOutput>({
    resolver: zodResolver(RepoRuleBodySchema),
    defaultValues: valuesOf(rule),
  });
  const { reset } = form;
  const resetSave = save.reset;
  useEffect(() => {
    if (open) {
      reset(valuesOf(rule));
      resetSave();
    }
  }, [open, rule, reset, resetSave]);

  const errors = form.formState.errors;
  const text = useWatch({ control: form.control, name: 'text' }) ?? '';
  const serverError = serverMessage(save.error);
  const id = rule ? `rule-${rule.id}-form` : 'rule-new-form';

  const onSubmit = form.handleSubmit((body) =>
    save.mutate(
      {
        ruleId: rule?.id ?? null,
        body: { text: body.text, pathGlob: body.pathGlob ?? null, category: body.category ?? null },
      },
      {
        onSuccess: (saved) => {
          onOpenChange(false);
          toast.success(rule ? 'Rule saved' : 'Rule added', { description: saved.text });
          onSaved?.(saved);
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
              <Book1 className="size-5" />
            </span>
            <DialogTitle className="display text-3xl font-normal">
              {rule ? 'Edit the rule' : 'Add a rule'}
            </DialogTitle>
            <DialogDescription className="text-pretty">
              {rule && rule.source !== 'manual'
                ? 'Revo reads the rule in both review passes, and drops any finding in the folder and category below whose title matches the one it was learned from.'
                : 'Revo reads the rule in both review passes, and drops any finding in the folder and category below.'}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2">
            <label htmlFor={`${id}-text`} className="text-sm font-medium">
              Rule
            </label>
            <Textarea
              id={`${id}-text`}
              rows={3}
              maxLength={RULE_TEXT_MAX}
              placeholder={TEXT_PLACEHOLDER}
              aria-invalid={errors.text ? true : undefined}
              aria-describedby={errors.text ? `${id}-text-error ${id}-text-count` : `${id}-text-count`}
              className="bg-card"
              {...form.register('text')}
            />
            <div className="flex items-start justify-between gap-3">
              {errors.text ? (
                <p id={`${id}-text-error`} role="alert" className="text-sm text-bad-ink">
                  {errors.text.message}
                </p>
              ) : (
                <span />
              )}
              <span
                id={`${id}-text-count`}
                className="tabular shrink-0 font-mono text-xs text-muted-foreground"
              >
                {text.length} / {RULE_TEXT_MAX}
              </span>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-2">
              <label htmlFor={`${id}-glob`} className="text-sm font-medium">
                Folder or files
              </label>
              <Input
                id={`${id}-glob`}
                spellCheck={false}
                autoComplete="off"
                placeholder="src/lib/**"
                aria-invalid={errors.pathGlob ? true : undefined}
                aria-describedby={errors.pathGlob ? `${id}-glob-error ${id}-glob-help` : `${id}-glob-help`}
                className="h-10 font-mono"
                {...form.register('pathGlob')}
              />
              {errors.pathGlob ? (
                <p id={`${id}-glob-error`} role="alert" className="text-sm text-bad-ink">
                  {errors.pathGlob.message}
                </p>
              ) : null}
              <p id={`${id}-glob-help`} className="text-xs text-muted-foreground">
                Empty applies to every file.
              </p>
            </div>
            <div className="grid content-start gap-2">
              <span id={`${id}-category-label`} className="text-sm font-medium">
                Category
              </span>
              <Controller
                control={form.control}
                name="category"
                render={({ field }) => (
                  <Select
                    value={field.value ?? ANY_CATEGORY}
                    onValueChange={(v) => field.onChange(v === ANY_CATEGORY ? null : v)}
                  >
                    <SelectTrigger className="h-10 w-full bg-card" aria-labelledby={`${id}-category-label`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ANY_CATEGORY}>Any category</SelectItem>
                      {CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {CATEGORY_LABELS[c]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>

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
              {rule ? 'Save rule' : 'Add rule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
