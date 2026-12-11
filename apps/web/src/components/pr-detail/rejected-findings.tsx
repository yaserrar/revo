'use client';

import { ArrowDown2, Book1, ShieldTick } from 'iconsax-react';
import Link from 'next/link';
import { useState } from 'react';
import { languageForPath, type FindingDto } from '@revo/shared';
import { repoPageHref } from '~/components/repo-page/repo-href';
import { CategoryChip, SeverityChip } from '~/components/revo/chips';
import { Button } from '~/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '~/components/ui/collapsible';
import { formatLines } from '~/lib/format';
import { cn } from '~/lib/utils';
import type { HiddenByRulesDto } from '~/types/review';
import { Markdown } from './markdown';

/** The worker's reason for a rule-filtered finding; the "Hidden by rule" line already says it. */
const RULE_REASON_PREFIX = 'Matches a rule learned from this repo';

/** Href of a rule on the repo page (Review quality, scrolled to its row). */
function ruleHref(repoId: string, ruleId: string): string {
  return `${repoPageHref(repoId, { tab: 'quality' })}#rule-${encodeURIComponent(ruleId)}`;
}

/**
 * Spec 11.4: findings the second pass disproved, collapsed by default, each
 * with the reason. Builds trust and helps debugging. Spec 4.6: above them,
 * `2 findings hidden by rules` opens the list filtered to the findings a
 * learned rule hid, each linking to its rule on the repo page.
 */
export function RejectedFindings({
  items,
  hiddenByRules,
  repoId,
}: {
  items: FindingDto[];
  hiddenByRules: HiddenByRulesDto;
  repoId: string;
}) {
  const [open, setOpen] = useState(false);
  const [onlyRules, setOnlyRules] = useState(false);
  if (items.length === 0) return null;
  const hidden = hiddenByRules.count;
  const shown = onlyRules ? items.filter((f) => f.suppressedByRule !== null) : items;

  return (
    <div className="space-y-3">
      {hidden > 0 ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
          <Book1 className="size-4 shrink-0 text-accent-brand-ink" aria-hidden="true" />
          <Button
            variant="link"
            className="h-auto p-0 text-accent-brand-ink"
            aria-expanded={open && onlyRules}
            aria-controls="rejected-list"
            onClick={() => {
              setOnlyRules(true);
              setOpen(true);
            }}
          >
            {hidden} {hidden === 1 ? 'finding' : 'findings'} hidden by rules
          </Button>
          <span>
            Rules Revo learned from this repo&rsquo;s feedback rejected {hidden === 1 ? 'it' : 'them'}.
          </span>
        </p>
      ) : null}
      <Collapsible
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setOnlyRules(false);
        }}
        className="rounded-3xl border border-dashed border-border"
      >
        <CollapsibleTrigger className="group flex w-full items-center gap-4 rounded-3xl px-5 py-4 text-left transition-colors outline-none hover:bg-paper-sunken focus-visible:ring-2 focus-visible:ring-ring sm:px-6">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-paper-sunken text-muted-foreground ring-1 ring-border">
            <ShieldTick className="size-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">Rejected by verification · {items.length}</span>
            <span className="mt-0.5 block text-sm text-muted-foreground">
              The second pass tried to disprove every finding. These did not survive, so they were never
              posted.
            </span>
          </span>
          <ArrowDown2
            className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
          />
        </CollapsibleTrigger>
        <CollapsibleContent
          id="rejected-list"
          className="data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down overflow-hidden"
        >
          {onlyRules ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pb-3 text-sm text-ink-soft sm:px-6">
              Showing the {shown.length} hidden by rules.
              <Button variant="link" className="h-auto p-0" onClick={() => setOnlyRules(false)}>
                Show all {items.length}
              </Button>
            </p>
          ) : null}
          <ol className="space-y-3 px-5 pb-5 sm:px-6">
            {shown.map((f) => (
              <li key={f.id} className="rounded-2xl bg-paper-sunken p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityChip severity={f.severity} className="opacity-70" />
                  <CategoryChip category={f.category} />
                  <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
                    {f.file} · {formatLines(f.lineStart, f.lineEnd)}
                  </span>
                </div>
                <p className="mt-3 font-medium text-ink-soft line-through decoration-border decoration-1">
                  {f.title}
                </p>
                <Markdown
                  source={f.explanation}
                  lang={languageForPath(f.file)}
                  className="mt-1 text-sm text-muted-foreground"
                />
                {f.suppressedByRule ? (
                  <div className="mt-3 border-l-2 border-accent-brand pl-3">
                    <p className="eyebrow text-accent-brand-ink">Hidden by rule</p>
                    <p className="mt-1.5 text-sm text-pretty break-words text-foreground">
                      {f.suppressedByRule.text}{' '}
                      <Link
                        href={ruleHref(repoId, f.suppressedByRule.id)}
                        className="hit-area relative rounded-sm font-medium whitespace-nowrap text-accent-brand-ink underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        See the rule
                      </Link>
                    </p>
                  </div>
                ) : null}
                {f.rejectReason && !(f.suppressedByRule && f.rejectReason.startsWith(RULE_REASON_PREFIX)) ? (
                  <div className="mt-3 border-l-2 border-accent-brand pl-3">
                    <p className="eyebrow text-accent-brand-ink">Why it was rejected</p>
                    <Markdown
                      source={f.rejectReason}
                      lang={languageForPath(f.file)}
                      className="mt-1.5 text-sm text-foreground"
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
