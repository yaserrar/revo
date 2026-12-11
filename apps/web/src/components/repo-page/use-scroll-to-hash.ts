'use client';

import { useEffect } from 'react';

/** How long a section linked by `#id` may take to load before the page stops waiting for it. */
const WAIT_MS = 10_000;
/** Once the section is shown, how long the page must stay still before it is left alone. */
const SETTLE_MS = 800;
/** Anything the reader does that means they now choose where the page is. */
const USER_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * Scrolls to the element named by the URL fragment (`?tab=flow#stale`) once it
 * exists: tab panels load their data after mounting, so it watches the page
 * until the section appears, then keeps it at the top while the sections above
 * it finish loading and change height (until the page settles, the reader
 * scrolls, clicks or types, or 10 s pass). A closed `<details>` target is
 * opened once. Runs again when `key` changes (the tab) and on `hashchange`
 * (in-page `#` links).
 */
export function useScrollToHash(key: string) {
  useEffect(() => {
    let mutations: MutationObserver | null = null;
    let resizes: ResizeObserver | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      mutations?.disconnect();
      resizes?.disconnect();
      mutations = null;
      resizes = null;
      clearTimeout(timer);
      clearTimeout(settle);
      for (const type of USER_EVENTS) window.removeEventListener(type, stop);
    };
    const follow = () => {
      stop();
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      let opened: Element | null = null;
      const align = () => {
        const el = document.getElementById(id);
        if (!el) return;
        if (el !== opened) {
          if (el instanceof HTMLDetailsElement) el.open = true;
          opened = el;
        }
        el.scrollIntoView({ block: 'start' });
        clearTimeout(settle);
        settle = setTimeout(stop, SETTLE_MS);
      };
      mutations = new MutationObserver(align);
      mutations.observe(document.body, { childList: true, subtree: true });
      resizes = new ResizeObserver(align);
      resizes.observe(document.body);
      for (const type of USER_EVENTS) window.addEventListener(type, stop, { passive: true });
      timer = setTimeout(stop, WAIT_MS);
      align();
    };
    follow();
    window.addEventListener('hashchange', follow);
    return () => {
      stop();
      window.removeEventListener('hashchange', follow);
    };
  }, [key]);
}
