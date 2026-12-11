'use client';

import { Book1, Dislike, Like1, MessageEdit } from 'iconsax-react';
import { useId, useState } from 'react';
import { toast } from 'sonner';
import type { FeedbackBody, FeedbackOutcome, FindingDto, RepoRuleDto } from '@revo/shared';
import { RuleDialog } from '~/components/rules/rule-dialog';
import { Button } from '~/components/ui/button';
import { Textarea } from '~/components/ui/textarea';
import { useFindingFeedback } from '~/hooks/reviews';
import { useDeleteRule } from '~/hooks/rules';
import { cn } from '~/lib/utils';
import type { FindingFeedbackDto } from '~/types/review';

const NOTE_MAX = 500;
const DONE: Record<FeedbackOutcome, string> = { useful: 'Marked useful', wrong: 'Marked wrong' };

/** What a Wrong vote did to the repo's rules, shown under the finding (spec 4.6). */
type RuleNote =
  { kind: 'rule'; rule: RepoRuleDto; canEdit: boolean } | { kind: 'skipped' } | { kind: 'removed' };

function ruleNoteOf(result: FindingFeedbackDto): RuleNote | null {
  if (result.rule) return { kind: 'rule', rule: result.rule, canEdit: result.canEditRule };
  if (result.ruleSkippedReason === 'permission') return { kind: 'skipped' };
  return null;
}

/**
 * "Useful" / "Wrong" with an optional note (spec 3.4). Optimistic; pressing
 * the active button again clears it. A Wrong vote says what Revo will
 * remember (the rule it wrote, with Edit and Undo) instead of a toast; other
 * changes can be undone from the toast.
 */
export function FeedbackBar({
  finding,
  reviewId,
  repoId,
  login,
}: {
  finding: FindingDto;
  reviewId: string;
  repoId: string;
  login: string;
}) {
  const mutation = useFindingFeedback(reviewId, login, repoId);
  const removeRule = useDeleteRule(repoId);
  const mine = finding.myFeedback;
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(mine?.note ?? '');
  const [ruleNote, setRuleNote] = useState<RuleNote | null>(null);
  const [editingRule, setEditingRule] = useState(false);
  const noteId = useId();

  const change = (next: FeedbackBody | null, message: string) => {
    const previous: FeedbackBody | null = mine
      ? { outcome: mine.outcome, ...(mine.note ? { note: mine.note } : {}) }
      : null;
    mutation.mutate(
      { findingId: finding.id, next },
      {
        onSuccess: (result) => {
          if (next?.outcome === 'wrong') {
            setRuleNote(ruleNoteOf(result));
            return;
          }
          setRuleNote(null);
          toast.success(message, {
            description: finding.title,
            action: {
              label: 'Undo',
              onClick: () => mutation.mutate({ findingId: finding.id, next: previous }),
            },
          });
        },
      },
    );
  };

  const undoRule = (rule: RepoRuleDto) =>
    removeRule.mutate(rule.id, { onSuccess: () => setRuleNote({ kind: 'removed' }) });

  const choose = (outcome: FeedbackOutcome) => {
    if (mine?.outcome === outcome) {
      change(null, 'Feedback removed');
      setEditing(false);
      return;
    }
    change({ outcome, ...(mine?.note ? { note: mine.note } : {}) }, DONE[outcome]);
  };

  const saveNote = () => {
    if (!mine) return;
    const trimmed = note.trim();
    change(
      { outcome: mine.outcome, ...(trimmed ? { note: trimmed } : {}) },
      trimmed ? 'Note saved' : 'Note removed',
    );
    setEditing(false);
  };

  const counts = finding.feedbackCounts;
  const from = finding.feedbackFrom;
  const sources = [
    from.github > 0 ? `${from.github} from GitHub` : null,
    from.fixed > 0 ? 'fixed in a later push' : null,
  ].filter(Boolean);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className="eyebrow" id={`${noteId}-label`}>
          Was this right?
        </span>
        <div className="flex gap-2" role="group" aria-labelledby={`${noteId}-label`}>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={mine?.outcome === 'useful'}
            onClick={() => choose('useful')}
            className={cn(
              'gap-1.5',
              mine?.outcome === 'useful' &&
                'border-good/40 bg-good-soft text-good-ink hover:bg-good-soft hover:text-good-ink',
            )}
          >
            <Like1 className="size-4" />
            Useful
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={mine?.outcome === 'wrong'}
            onClick={() => choose('wrong')}
            className={cn(
              'gap-1.5',
              mine?.outcome === 'wrong' &&
                'border-bad/40 bg-bad-soft text-bad-ink hover:bg-bad-soft hover:text-bad-ink',
            )}
          >
            <Dislike className="size-4" />
            Wrong
          </Button>
        </div>
        {mine && !editing ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            onClick={() => {
              setNote(mine.note ?? '');
              setEditing(true);
            }}
          >
            <MessageEdit className="size-4" />
            {mine.note ? 'Edit note' : 'Add a note'}
          </Button>
        ) : null}
        <span
          className="ml-auto font-mono text-xs text-muted-foreground"
          title="Dashboard answers, 👍/👎 on Revo's GitHub comment, and fixes pushed after the review"
        >
          <span className="sr-only">Team feedback: </span>
          {counts.useful} useful · {counts.wrong} wrong
          {sources.length > 0 ? <span className="text-ink-soft"> ({sources.join(', ')})</span> : null}
        </span>
      </div>

      <div role="status" aria-live="polite">
        {ruleNote ? (
          <RuleNoteLine
            note={ruleNote}
            login={login}
            pending={removeRule.isPending}
            onEdit={() => setEditingRule(true)}
            onUndo={undoRule}
          />
        ) : null}
      </div>
      {ruleNote?.kind === 'rule' && ruleNote.canEdit ? (
        <RuleDialog
          repoId={repoId}
          rule={ruleNote.rule}
          open={editingRule}
          onOpenChange={setEditingRule}
          onSaved={(rule) => setRuleNote({ kind: 'rule', rule, canEdit: true })}
        />
      ) : null}

      {editing && mine ? (
        <div className="space-y-2">
          <label htmlFor={noteId} className="sr-only">
            Note for this feedback
          </label>
          <Textarea
            id={noteId}
            value={note}
            maxLength={NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              mine.outcome === 'wrong'
                ? 'Why is it wrong? e.g. "The caller already validates this."'
                : 'What made it useful?'
            }
            rows={2}
            autoFocus
            className="bg-card"
          />
          <div className="flex items-center gap-2">
            <span className="tabular mr-auto font-mono text-xs text-muted-foreground">
              {note.length} / {NOTE_MAX}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={saveNote}>
              Save note
            </Button>
          </div>
        </div>
      ) : mine?.note ? (
        <p className="border-l-2 border-border pl-3 text-sm text-muted-foreground italic">“{mine.note}”</p>
      ) : null}
    </div>
  );
}

/**
 * `Revo will remember: Do not report "…" (Data) in src/lib/**.` with Edit · Undo under it.
 * Undo deletes the rule and keeps the vote; Edit needs Maintain or Admin.
 */
function RuleNoteLine({
  note,
  login,
  pending,
  onEdit,
  onUndo,
}: {
  note: RuleNote;
  login: string;
  pending: boolean;
  onEdit: () => void;
  onUndo: (rule: RepoRuleDto) => void;
}) {
  if (note.kind === 'skipped')
    return <p className="text-sm text-ink-soft">Your vote is saved. A maintainer can turn it into a rule.</p>;
  if (note.kind === 'removed')
    return <p className="text-sm text-ink-soft">Rule removed. Your vote is saved.</p>;
  const { rule, canEdit } = note;
  const canUndo = canEdit || rule.createdByLogin === login;
  return (
    <div className="flex gap-2 rounded-xl bg-accent-brand-soft/50 px-3 py-2 text-sm text-foreground">
      <Book1 className="mt-0.5 size-4 shrink-0 text-accent-brand-ink" aria-hidden="true" />
      <div className="min-w-0">
        <p className="break-words">
          {rule.enabled ? 'Revo will remember: ' : 'This matches a rule that is off: '}
          {rule.text}
        </p>
        {canEdit || canUndo ? (
          <p className="mt-1 flex items-baseline gap-1.5">
            {canEdit ? (
              <Button variant="link" className="h-auto p-0 text-accent-brand-ink" onClick={onEdit}>
                Edit
              </Button>
            ) : null}
            {canEdit && canUndo ? (
              <span aria-hidden="true" className="text-ink-soft">
                ·
              </span>
            ) : null}
            {canUndo ? (
              <Button
                variant="link"
                className="h-auto p-0 text-accent-brand-ink"
                disabled={pending}
                onClick={() => onUndo(rule)}
              >
                Undo
              </Button>
            ) : null}
          </p>
        ) : null}
      </div>
    </div>
  );
}
