'use client';

import { createContext, useContext } from 'react';

/**
 * How ⌘K items navigate: closes the palette, asks first when a form has
 * unsaved changes, and moves focus into the page after the move.
 * Provided by `CommandMenu`; groups added through its `extra` slot use it.
 */
export const PaletteNavigationContext = createContext<((href: string) => void) | null>(null);

export function usePaletteNavigate(): (href: string) => void {
  const navigate = useContext(PaletteNavigationContext);
  if (!navigate) throw new Error('usePaletteNavigate needs to be inside CommandMenu');
  return navigate;
}
