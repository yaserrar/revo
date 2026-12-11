'use client';

import { Refresh, Send2 } from 'iconsax-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '~/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '~/components/ui/dialog';
import { Input } from '~/components/ui/input';
import { useSendDigestTest } from '~/hooks/digest';
import { ApiError } from '~/services/api/client';
import type { DigestSettingsDto } from '~/types/digest';

/** "You can send another test in 40 min." from a 429, else the server's sentence. */
function testErrorText(error: unknown): string {
  if (error instanceof ApiError && error.status === 429) {
    const wait = (error.details as { retryAfterSec?: number } | undefined)?.retryAfterSec ?? 60;
    return `You can send another test in ${Math.ceil(wait / 60)} min.`;
  }
  return error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
}

/**
 * "Send a test" (spec 4.9): to an address (prefilled with the first recipient)
 * for email, or a confirmation for Slack. Uses the saved settings; three tests
 * an hour per person and repo.
 */
export function DigestTestDialog({
  repoId,
  settings,
  unsaved,
}: {
  repoId: string;
  settings: DigestSettingsDto;
  /** The form has edits: the test still uses what is saved. */
  unsaved: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const send = useSendDigestTest(repoId);
  const slack = settings.channel === 'slack';
  const error = fieldError ?? (send.isError ? testErrorText(send.error) : null);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) setEmail(settings.recipients[0] ?? '');
    setFieldError(null);
    send.reset();
  };

  const submit = () => {
    const to = email.trim();
    if (!slack && !z.email().safeParse(to).success) {
      setFieldError('Enter a valid email address.');
      return;
    }
    send.mutate(slack ? {} : { email: to }, {
      onSuccess: () => {
        setOpen(false);
        toast.success('Test digest queued', {
          description: slack
            ? 'It is posted to the Slack webhook in a minute or two.'
            : `It goes to ${to} in a minute or two.`,
        });
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          <Send2 className="size-4" />
          Send a test
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form
          noValidate
          className="grid gap-6"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle className="display text-3xl font-normal">Send a test digest</DialogTitle>
            <DialogDescription>
              {slack
                ? `This week's digest is posted once to the saved Slack webhook (ends in ${settings.slack.hint ?? '…'}).`
                : 'This week’s digest is sent once to this address. Nobody else gets it.'}
              {unsaved ? ' It uses the saved settings, not your unsaved changes.' : null}
            </DialogDescription>
          </DialogHeader>
          {slack ? null : (
            <div className="grid gap-2">
              <label htmlFor="digest-test-email" className="text-sm font-medium">
                Send the test to
              </label>
              <Input
                id="digest-test-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setFieldError(null);
                }}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'digest-test-error' : undefined}
                className="h-10 font-mono"
              />
            </div>
          )}
          {error ? (
            <p id="digest-test-error" role="alert" className="text-sm text-bad-ink">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="accent" disabled={send.isPending}>
              {send.isPending ? <Refresh className="size-4 animate-spin" /> : null}
              {send.isPending ? 'Sending…' : 'Send test'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
