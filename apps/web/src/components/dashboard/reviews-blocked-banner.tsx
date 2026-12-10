'use client';

import { CloseCircle, Warning2 } from 'iconsax-react';
import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { Alert } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { useAppStatus } from '~/hooks/status';
import { blockedLines, blockedSignature, type BlockedLine } from './reviews-blocked';

const STORAGE_KEY = 'revo:reviews-blocked-dismissed';
const CHANGE_EVENT = 'revo:reviews-blocked-dismissed';

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

function readDismissed(): string | null {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function dismiss(signature: string) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, signature);
  } catch {
    // Storage blocked (private mode): the banner simply stays.
    return;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

const linkClass =
  'rounded-sm font-medium text-foreground underline underline-offset-4 hover:decoration-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

function Line({ line }: { line: BlockedLine }) {
  return (
    <li className="flex flex-col gap-x-4 gap-y-2 sm:flex-row sm:items-center sm:justify-between">
      <p className="min-w-0 text-sm leading-relaxed text-foreground">
        {line.parts.map((part, i) =>
          typeof part === 'string' ? (
            <span key={i}>{part}</span>
          ) : (
            <Link key={i} href={part.href} className={linkClass}>
              {part.text}
            </Link>
          ),
        )}
      </p>
      {line.action ? (
        <Button asChild variant="outline" size="sm" className="shrink-0 self-start bg-card sm:self-auto">
          <Link href={line.action.href} aria-label={line.action.ariaLabel}>
            {line.action.label}
          </Link>
        </Button>
      ) : null}
    </li>
  );
}

/**
 * One calm notice under the nav on every app page when new pull requests are
 * not reviewed somewhere the user can see (spec F15): free reviews used up or
 * paused, a monthly budget reached, the App suspended. Hidden for the session
 * once dismissed, until a new cause appears.
 */
export function ReviewsBlockedBanner() {
  const { data } = useAppStatus();
  const dismissed = useSyncExternalStore(subscribe, readDismissed, () => null);
  if (!data) return null;
  const lines = blockedLines(data);
  const signature = blockedSignature(lines);
  if (lines.length === 0 || dismissed === signature) return null;

  return (
    <Alert
      role="region"
      aria-label="Reviews blocked"
      className="flex gap-3 rounded-3xl border-warn/35 bg-warn-soft px-4 py-4 *:[svg]:text-warn-ink sm:gap-4 sm:px-5"
    >
      <Warning2 aria-hidden="true" className="size-5 shrink-0" />
      <ul className="min-w-0 flex-1 space-y-3">
        {lines.map((line) => (
          <Line key={line.key} line={line} />
        ))}
      </ul>
      <Button
        variant="ghost"
        size="icon-sm"
        className="-mt-1 -mr-1 shrink-0 text-ink-soft hover:text-foreground"
        aria-label="Hide this notice"
        onClick={() => dismiss(signature)}
      >
        <CloseCircle className="size-[18px]" />
      </Button>
    </Alert>
  );
}
