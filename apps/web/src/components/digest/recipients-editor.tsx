'use client';

import { Add, CloseCircle } from 'iconsax-react';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { DIGEST_MAX_RECIPIENTS } from '@revo/shared';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { addRecipients } from './digest-form';

/**
 * Email chips (spec 4.9): Enter, a comma or "Add" turns the typed address into
 * a chip, Backspace in the empty field removes the last one, each chip has its
 * own Remove button, and the count is announced politely.
 */
export function RecipientsEditor({
  value,
  onChange,
  disabled,
  error,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  /** The form's error for the list (e.g. none while the digest is on). */
  error?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [typingError, setTypingError] = useState<string | null>(null);
  const shown = typingError ?? error ?? null;
  const full = value.length >= DIGEST_MAX_RECIPIENTS;

  const commit = () => {
    if (!text.trim()) return;
    const result = addRecipients(value, text);
    if (result.recipients.length !== value.length) onChange(result.recipients);
    setText(result.rest);
    setTypingError(result.error);
  };

  const remove = (email: string) => {
    onChange(value.filter((r) => r !== email));
    setTypingError(null);
    input.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Backspace' && text === '' && value.length > 0) {
      event.preventDefault();
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        {disabled ? (
          <p className="text-[15px] font-medium">Recipients</p>
        ) : (
          <label htmlFor={`${id}-input`} className="text-[15px] font-medium">
            Recipients
          </label>
        )}
        <p id={`${id}-count`} aria-live="polite" className="tabular font-mono text-xs text-muted-foreground">
          {value.length} of {DIGEST_MAX_RECIPIENTS}
        </p>
      </div>
      {value.length > 0 ? (
        <ul aria-label="Addresses on the digest" className="flex flex-wrap gap-2">
          {value.map((email) => (
            <li
              key={email}
              className="inline-flex h-8 max-w-full min-w-0 items-center gap-1 rounded-full border border-border bg-paper-sunken pr-1 pl-3 font-mono text-xs"
            >
              <span className="truncate" title={email}>
                {email}
              </span>
              {disabled ? null : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${email}`}
                  onClick={() => remove(email)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <CloseCircle className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : disabled ? (
        <p className="text-sm text-muted-foreground">No recipients.</p>
      ) : null}
      {disabled ? null : (
        <div className="flex gap-2">
          <Input
            ref={input}
            id={`${id}-input`}
            type="text"
            inputMode="email"
            autoComplete="off"
            spellCheck={false}
            placeholder={full ? 'The list is full' : 'name@company.com'}
            value={text}
            disabled={full}
            onChange={(e) => {
              setText(e.target.value);
              if (typingError) setTypingError(null);
            }}
            onKeyDown={onKeyDown}
            onBlur={commit}
            aria-invalid={shown ? true : undefined}
            aria-describedby={[`${id}-help`, `${id}-count`, shown ? `${id}-error` : ''].join(' ').trim()}
            className="h-10 bg-card font-mono"
          />
          <Button type="button" variant="outline" onClick={commit} disabled={full || !text.trim()}>
            <Add className="size-4" />
            Add
          </Button>
        </div>
      )}
      {shown ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-bad-ink">
          {shown}
        </p>
      ) : null}
      {disabled ? null : (
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          Press Enter or type a comma after each address.
        </p>
      )}
    </div>
  );
}
