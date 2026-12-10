'use client';

import { useSyncExternalStore } from 'react';

/** Tailwind's `sm` (640 px) and up. */
export const SM_UP = '(min-width: 640px)';

/** Whether a media query matches now, kept in sync; false on the server and during hydration. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
