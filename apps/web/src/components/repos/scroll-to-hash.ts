'use client';

import { useEffect, useRef } from 'react';

/**
 * Links to a section of a tab (`#budget`, `#digest`, `#hotspots`) land before
 * its data has loaded, so the browser finds nothing to scroll to. Once `ready`,
 * scroll to the hash when it is one of `anchors`, once per visit.
 */
export function useScrollToHashOnce(ready: boolean, anchors: readonly string[]) {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    const id = window.location.hash.slice(1);
    if (!anchors.includes(id)) return;
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
  }, [ready, anchors]);
}
