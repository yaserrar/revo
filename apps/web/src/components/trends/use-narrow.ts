'use client';

import { useMediaQuery } from '~/hooks/use-media-query';

/** Below Tailwind's `sm` (640 px). */
const NARROW = '(max-width: 639.98px)';
/** Tailwind's `lg` (1024 px) and up. */
const WIDE = '(min-width: 1024px)';

/** True on phone widths; false on the server (the wide layout). */
export const useNarrow = (): boolean => useMediaQuery(NARROW);

/** True from `lg` up, where the overview hero spans two tile rows; false on the server. */
export const useWide = (): boolean => useMediaQuery(WIDE);
