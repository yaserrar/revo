'use client';

import { useEffect, useState } from 'react';

/**
 * The element named by the URL hash (`#rule-<id>`, `#checks`) once a panel's
 * data has loaded: the browser's own jump runs before the list exists. Scrolls
 * it into view and returns the hash (without `#`) so the panel can open
 * "Show more" and highlight the row. Follows later hash changes too.
 */
export function useHashTarget(ready: boolean): string | null {
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    const read = () =>
      setTarget(window.location.hash ? decodeURIComponent(window.location.hash.slice(1)) : null);
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [ready]);

  useEffect(() => {
    if (!target) return;
    // After the render that opened "Show more".
    const frame = requestAnimationFrame(() =>
      document.getElementById(target)?.scrollIntoView({ block: 'start' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return target;
}
