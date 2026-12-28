import { useEffect } from 'react';

/**
 * On a phone, a card that floats over the page (Stamp, Signature) goes away on
 * a press outside it, as every phone menu does. Left open, it covered half of
 * the Share menu and the More menu that a press on the rail opened under it.
 *
 * `toggleLabel` names the tool button that opens and shuts the card itself: a
 * press there is the button's to answer. A press in a dialog or menu that the
 * card opened leaves the card alone.
 */
export function pressClosesCard(target, { cardSelector, toggleLabel }) {
  if (!target || typeof target.closest !== 'function') return false;
  if (target.closest(cardSelector)) return false;
  if (target.closest('[role="dialog"], [role="alertdialog"], .dialog-card')) return false;
  return target.closest('button')?.getAttribute?.('aria-label') !== toggleLabel;
}

export function useCloseCardOnPressOutside(active, close, { cardSelector, toggleLabel }) {
  useEffect(() => {
    if (!active) return undefined;
    const onClick = (event) => {
      if (pressClosesCard(event.target, { cardSelector, toggleLabel })) close();
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [active, close, cardSelector, toggleLabel]);
}
