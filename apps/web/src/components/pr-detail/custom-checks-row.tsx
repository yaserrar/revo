'use client';

import { ArrowDown2, ExportSquare } from 'iconsax-react';
import { useState } from 'react';
import { languageForPath, type ReviewCheckResultDto } from '@revo/shared';
import { CheckModeChip, CheckStatusIcon } from '~/components/checks/check-chips';
import { checkLocationUrl, checkTallyText, sortCheckResults } from '~/components/checks/check-text';
import { TONE_CLASSES } from '~/components/revo/tone';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '~/components/ui/collapsible';
import { cn } from '~/lib/utils';
import { Markdown } from './markdown';

const CHECKS_SCORE_NOTE =
  'Checks never change the score. A failed check in error mode fails the Revo check on GitHub.';

const chip =
  'inline-flex h-6 shrink-0 items-center rounded-full border px-2.5 font-mono text-[0.6875rem] leading-none whitespace-nowrap';

/**
 * The custom checks of the review on screen (spec 4.7), as one compact row
 * under the header: the tally with chips, and on click the list with each
 * result's reason and location at the reviewed commit. Hidden without results.
 */
export function CustomChecksRow({
  checks,
  repoUrl,
  headSha,
}: {
  checks: ReviewCheckResultDto[];
  repoUrl: string;
  headSha: string;
}) {
  const [open, setOpen] = useState(false);
  if (checks.length === 0) return null;
  const failed = checks.filter((c) => c.status === 'fail' && c.mode === 'error').length;
  const warned = checks.filter((c) => c.status === 'fail' && c.mode !== 'error').length;
  const passed = checks.filter((c) => c.status === 'pass').length;
  const sorted = sortCheckResults(checks);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        'mb-8 rounded-2xl border bg-card sm:mb-10',
        failed > 0 ? 'border-bad/30' : 'border-border',
      )}
    >
      {/* One hover surface for the trigger and the note under it. */}
      <div
        className={cn(
          'rounded-2xl transition-colors has-[>button:hover]:bg-paper-sunken',
          open && 'rounded-b-none',
        )}
      >
        <CollapsibleTrigger className="group flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5">
          <span className="text-sm font-medium">Custom checks</span>
          <span className="sr-only">: {checkTallyText(checks)}</span>
          <span className="flex flex-wrap items-center gap-1.5" aria-hidden="true">
            {passed > 0 ? (
              <span
                className={cn(chip, TONE_CLASSES.good.soft, TONE_CLASSES.good.ink, TONE_CLASSES.good.border)}
              >
                {passed} passed
              </span>
            ) : null}
            {failed > 0 ? (
              <span
                className={cn(chip, TONE_CLASSES.bad.soft, TONE_CLASSES.bad.ink, TONE_CLASSES.bad.border)}
              >
                {failed} failed (error)
              </span>
            ) : null}
            {warned > 0 ? (
              <span
                className={cn(chip, TONE_CLASSES.warn.soft, TONE_CLASSES.warn.ink, TONE_CLASSES.warn.border)}
              >
                {warned} {warned === 1 ? 'warning' : 'warnings'}
              </span>
            ) : null}
            {checks.length - passed - failed - warned > 0 ? (
              <span className={cn(chip, 'border-border bg-muted text-muted-foreground')}>
                {checks.length - passed - failed - warned} not applicable
              </span>
            ) : null}
          </span>
          <ArrowDown2
            aria-hidden="true"
            className={cn(
              'ml-auto size-4 shrink-0 text-muted-foreground transition-transform',
              open && 'rotate-180',
            )}
          />
        </CollapsibleTrigger>
        <p className="-mt-1 px-4 pb-3 text-xs text-ink-soft sm:px-5">{CHECKS_SCORE_NOTE}</p>
      </div>
      <CollapsibleContent className="data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down overflow-hidden">
        <ul className="divide-y divide-border border-t border-border">
          {sorted.map((c) => (
            <li key={c.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 px-4 py-3 sm:px-5">
              <CheckStatusIcon status={c.status} className="mt-0.5" />
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium break-words">{c.name}</span>
                  <CheckModeChip mode={c.mode} />
                </div>
                <Markdown
                  source={c.reason}
                  lang={c.file ? languageForPath(c.file) : 'text'}
                  className="text-sm text-ink-soft"
                />
                {c.file ? (
                  <a
                    href={checkLocationUrl(repoUrl, headSha, c.file, c.line)}
                    target="_blank"
                    rel="noreferrer"
                    className="hit-area relative inline-flex max-w-full items-center gap-1 rounded-sm font-mono text-xs text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 truncate">
                      {c.file}
                      {c.line !== null ? `:${c.line}` : ''}
                    </span>
                    <ExportSquare className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="sr-only">(opens GitHub)</span>
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
