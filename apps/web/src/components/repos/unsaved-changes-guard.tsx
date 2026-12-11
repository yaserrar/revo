'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { Button } from '~/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '~/components/ui/dialog';
import { useUiStore } from '~/store/ui.store';

/**
 * Where a plain left click on this anchor would go inside the app, or null when
 * the guard should let it through: another origin, a new tab, a download, a
 * modifier key, or the same page (only the hash changes).
 */
function guardedHref(event: MouseEvent): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return null;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  if (url.pathname === window.location.pathname && url.search === window.location.search) return null;
  return url.pathname + url.search + url.hash;
}

/** Each mounted form's reset, so "Discard and leave" resets every dirty form on screen. */
const discarders = new Map<string, () => void>();

/** Forgets every unsaved form and its draft (the dialog's "Discard and leave"). */
function discardAllForms() {
  for (const discard of discarders.values()) discard();
  const { dirtyForms, formDrafts, setFormDirty, setFormDraft } = useUiStore.getState();
  for (const key of Object.keys(dirtyForms)) setFormDirty(key, false);
  for (const key of Object.keys(formDrafts)) setFormDraft(key, null);
}

/**
 * Registers one form with the unsaved-changes guard (spec F17): mirrors its
 * dirty state into the UI store under `formKey` (`settings:<repoId>`,
 * `digest:<repoId>`) and lets the dialog reset it. Leaving the form keeps its
 * draft (restored on return) but no longer counts as unsaved.
 */
export function useUnsavedChanges(formKey: string, dirty: boolean, onDiscard: () => void) {
  const setFormDirty = useUiStore((s) => s.setFormDirty);
  const discard = useRef(onDiscard);
  useEffect(() => {
    discard.current = onDiscard;
  });
  useEffect(() => setFormDirty(formKey, dirty), [formKey, dirty, setFormDirty]);
  useEffect(() => {
    discarders.set(formKey, () => discard.current());
    return () => {
      discarders.delete(formKey);
      setFormDirty(formKey, false);
    };
  }, [formKey, setFormDirty]);
}

/**
 * Keeps unsaved edits from being lost silently (spec F17), for every form
 * registered with `useUnsavedChanges`. Render it once per page: it asks the
 * browser to confirm a reload or tab close, holds back same-origin link clicks
 * while any form is dirty, and shows the "Discard unsaved changes?" dialog for
 * every held-back navigation (links here; tabs, the repo switcher and the
 * command palette set `pendingNavigation` themselves).
 */
export function UnsavedChangesGuard() {
  const router = useRouter();
  const pending = useUiStore((s) => s.pendingNavigation);
  const setPending = useUiStore((s) => s.setPendingNavigation);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (useUiStore.getState().hasUnsavedChanges()) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(() => {
    // Capture phase on the document runs before React's own listeners (next/link included).
    const onClick = (event: MouseEvent) => {
      const { hasUnsavedChanges, setPendingNavigation } = useUiStore.getState();
      if (!hasUnsavedChanges()) return;
      const href = guardedHref(event);
      if (href === null) return;
      event.preventDefault();
      event.stopPropagation();
      setPendingNavigation(() => router.push(href));
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [router]);

  const leave = () => {
    const navigate = pending;
    discardAllForms();
    returnFocus.current = null;
    setPending(null);
    navigate?.();
  };

  return (
    <Dialog open={pending !== null} onOpenChange={(open) => (open ? undefined : setPending(null))}>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          keepEditing.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          const target = returnFocus.current;
          returnFocus.current = null;
          if (target?.isConnected) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle className="display text-3xl font-normal">Discard unsaved changes?</DialogTitle>
          <DialogDescription>
            Your edits to these settings are not saved. Leaving now drops them.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" className="text-bad-ink hover:text-bad-ink" onClick={leave}>
            Discard and leave
          </Button>
          <Button ref={keepEditing} variant="accent" onClick={() => setPending(null)}>
            Keep editing
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
