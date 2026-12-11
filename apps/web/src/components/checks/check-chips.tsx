import { CloseCircle, MinusCirlce, TickCircle } from 'iconsax-react';
import { CHECK_MODE_LABELS, CHECK_STATUS_LABELS, type CheckMode, type CheckStatus } from '@revo/shared';
import { TONE_CLASSES } from '~/components/revo/tone';
import { cn } from '~/lib/utils';

const chip =
  'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border px-2.5 font-mono text-[0.6875rem] leading-none whitespace-nowrap';

/** Off (grey), Warning (amber: shown, never fails the check), Error (red: fails the Revo check). */
export function CheckModeChip({ mode, className }: { mode: CheckMode; className?: string }) {
  const tone = mode === 'error' ? TONE_CLASSES.bad : mode === 'warning' ? TONE_CLASSES.warn : null;
  return (
    <span
      className={cn(
        chip,
        tone ? [tone.soft, tone.ink, tone.border] : 'border-border bg-muted text-muted-foreground',
        className,
      )}
    >
      {CHECK_MODE_LABELS[mode]}
    </span>
  );
}

/** Result icon of one check in one review, with its name for screen readers. */
export function CheckStatusIcon({ status, className }: { status: CheckStatus; className?: string }) {
  const Icon = status === 'pass' ? TickCircle : status === 'fail' ? CloseCircle : MinusCirlce;
  return (
    <span
      className={cn(
        'inline-flex shrink-0',
        status === 'pass' ? 'text-good-ink' : status === 'fail' ? 'text-bad-ink' : 'text-muted-foreground',
        className,
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      <span className="sr-only">{CHECK_STATUS_LABELS[status]}</span>
    </span>
  );
}
