'use client';

import { useCommandState } from 'cmdk';
import { Brush2, LogoutCurve, Moon, Sun1 } from 'iconsax-react';
import { signOut } from 'next-auth/react';
import { useTheme } from 'next-themes';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { commandMatch } from '~/components/command/match';
import { PaletteNavigationContext } from '~/components/command/palette-navigation';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '~/components/ui/command';
import { Kbd } from '~/components/ui/kbd';
import { NAV_ITEMS } from '~/constants/nav';
import { useUiStore } from '~/store/ui.store';

/** Focus the page's main region (`main#content`, tabIndex -1). */
function focusContent() {
  document.getElementById('content')?.focus();
}

/**
 * ⌘K / Ctrl+K palette: navigation, theme, account. Feature pages add groups
 * through the `extra` slot (rendered before "Preferences"); they navigate with
 * `usePaletteNavigate()`. Closing gives focus back to what had it (the Search
 * button), or to the page after a navigation.
 */
export function CommandMenu({ extra, showDevKit = false }: { extra?: ReactNode; showDevKit?: boolean }) {
  const open = useUiStore((s) => s.commandOpen);
  const setOpen = useUiStore((s) => s.setCommandOpen);
  const router = useRouter();
  const { setTheme } = useTheme();
  /** What had focus when the palette opened (the menu opens from a button or a shortcut, not a Radix trigger). */
  const previousFocus = useRef<HTMLElement | null>(null);
  /** An item navigated: focus goes to the page, not back to the opener. */
  const navigated = useRef(false);
  /** The highlighted item (controlled, so `KeepTopSelected` can move it). */
  const [selected, setSelected] = useState('');

  useEffect(
    // The store listener runs before React renders the dialog, so focus has not moved yet.
    () =>
      useUiStore.subscribe((state, prev) => {
        if (!state.commandOpen || prev.commandOpen) return;
        const active = document.activeElement;
        previousFocus.current = active instanceof HTMLElement && active !== document.body ? active : null;
        navigated.current = false;
        setSelected('');
      }),
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(!useUiStore.getState().commandOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  const navigate = useCallback(
    (href: string) => {
      const ui = useUiStore.getState();
      ui.setCommandOpen(false);
      // A dirty form: the unsaved-changes dialog asks first and runs the move.
      if (ui.hasUnsavedChanges()) {
        ui.setPendingNavigation(() => router.push(href));
        return;
      }
      navigated.current = true;
      router.push(href);
    },
    [router],
  );

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  const onCloseAutoFocus = (e: Event) => {
    e.preventDefault();
    // The unsaved-changes dialog is open and holds focus.
    if (useUiStore.getState().pendingNavigation) return;
    const previous = previousFocus.current;
    if (!navigated.current && previous?.isConnected) previous.focus();
    else focusContent();
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Command menu"
      description="Jump to a page, a repo or a pull request, or run a command"
      contentProps={{ onCloseAutoFocus }}
      commandProps={{ filter: commandMatch, value: selected, onValueChange: setSelected }}
    >
      <PaletteNavigationContext.Provider value={navigate}>
        <CommandInput placeholder="Type a command or search…" />
        <CommandList className="max-h-[min(60vh,32rem)]">
          <CommandEmpty>
            <NoMatch />
          </CommandEmpty>
          <CommandGroup heading="Go to">
            {NAV_ITEMS.map((item) => (
              <CommandItem key={item.href} value={`go ${item.label}`} onSelect={() => navigate(item.href)}>
                <item.icon className="size-4" />
                {item.label}
              </CommandItem>
            ))}
            {showDevKit ? (
              <CommandItem value="go design kit" onSelect={() => navigate('/dev/kit')}>
                <Brush2 className="size-4" />
                Design kit
              </CommandItem>
            ) : null}
          </CommandGroup>
          {extra}
          <CommandSeparator />
          <CommandGroup heading="Preferences">
            <CommandItem value="theme light" onSelect={() => run(() => setTheme('light'))}>
              <Sun1 className="size-4" />
              Light theme
            </CommandItem>
            <CommandItem value="theme dark" onSelect={() => run(() => setTheme('dark'))}>
              <Moon className="size-4" />
              Dark theme
            </CommandItem>
            <CommandItem value="sign out" onSelect={() => run(() => void signOut({ redirectTo: '/' }))}>
              <LogoutCurve className="size-4" />
              Sign out
            </CommandItem>
          </CommandGroup>
        </CommandList>
        <KeepTopSelected onSelect={setSelected} />
        <PaletteFooter />
      </PaletteNavigationContext.Provider>
    </CommandDialog>
  );
}

/** Keys that move cmdk's highlight (arrows, Home/End and its Ctrl+N/J/P/K bindings). */
const MOVE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'Home', 'End']);
const isMoveKey = (e: KeyboardEvent) => MOVE_KEYS.has(e.key) || (e.ctrlKey && 'njpk'.includes(e.key));

/**
 * Keeps one item highlighted while the list has items, so Enter always opens
 * something, and keeps it on the top item until the user moves it: server-
 * searched pull requests arrive after the local rows, and the top result then
 * changes under an unmoved highlight. Typing starts over at the top.
 */
function KeepTopSelected({ onSelect }: { onSelect: (value: string) => void }) {
  const marker = useRef<HTMLSpanElement>(null);
  const search = useCommandState((s) => s.search);
  /** The user moved the highlight (keys or pointer) since the search last changed. */
  const moved = useRef(false);
  useEffect(() => {
    moved.current = false;
  }, [search]);

  useEffect(() => {
    const root = marker.current?.closest<HTMLElement>('[cmdk-root]');
    const list = root?.querySelector('[cmdk-list]');
    if (!root || !list) return;
    const check = () => {
      const first = list.querySelector('[cmdk-item]:not([aria-disabled="true"])');
      if (!first) return;
      const selected = list.querySelector('[cmdk-item][aria-selected="true"]');
      if (selected === first || (selected && moved.current)) return;
      const value = first.getAttribute('data-value');
      if (value) onSelect(value);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isMoveKey(e)) moved.current = true;
    };
    const onPointerMove = () => {
      moved.current = true;
    };
    check();
    const observer = new MutationObserver(check);
    observer.observe(list, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-selected'],
    });
    root.addEventListener('keydown', onKeyDown);
    list.addEventListener('pointermove', onPointerMove);
    return () => {
      observer.disconnect();
      root.removeEventListener('keydown', onKeyDown);
      list.removeEventListener('pointermove', onPointerMove);
    };
  }, [onSelect]);
  return <span ref={marker} hidden />;
}

function NoMatch() {
  const search = useCommandState((s) => s.search).trim();
  return <>No pull request, repo or page matches &ldquo;{search}&rdquo;.</>;
}

/** Key hints and the number of results (read out as it changes). */
function PaletteFooter() {
  const count = useCommandState((s) => s.filtered.count);
  return (
    <div className="flex items-center justify-between gap-4 border-t border-border px-3 py-2 text-xs text-muted-foreground">
      <p className="flex flex-wrap items-center gap-1.5 pointer-coarse:hidden max-sm:hidden">
        <Kbd>↑</Kbd>
        <Kbd>↓</Kbd>
        <span>to move</span>
        <span aria-hidden="true">·</span>
        <Kbd>↵</Kbd>
        <span>to open</span>
        <span aria-hidden="true">·</span>
        <Kbd>esc</Kbd>
        <span>to close</span>
      </p>
      <p aria-live="polite" className="tabular ml-auto font-mono">
        {count} {count === 1 ? 'result' : 'results'}
      </p>
    </div>
  );
}
