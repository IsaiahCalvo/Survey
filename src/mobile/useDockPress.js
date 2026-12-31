import { useEffect, useRef } from 'react';

/**
 * The bar under a phone drawer stays lit. A press on it opens that button's own
 * panel, so the drawer goes: never two at once (KAL-1064). A locked drawer does
 * what a tap beside it does and stays, with nothing opened over it.
 */
export function useDockPress(open, leave, locked) {
  const latest = useRef(null);
  latest.current = { leave, locked };
  useEffect(() => {
    if (!open) return undefined;
    const onPress = (event) => {
      if (!event.target.closest?.('.mobile-pdf-dock button')) return;
      if (latest.current.locked) event.stopPropagation();
      latest.current.leave();
    };
    document.addEventListener('click', onPress, true);
    return () => document.removeEventListener('click', onPress, true);
  }, [open]);
}
