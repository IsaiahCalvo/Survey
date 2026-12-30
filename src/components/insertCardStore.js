// Whether the Stamp and the Signature card stand open. In its own file, not in
// the cards, so the bars that open them don't bring the cards into the first
// download: those come with the viewer (loadPDFViewerModule in AppShell.jsx).
import { useSyncExternalStore } from 'react';
import { disarmLibraryItem, getArmedLibraryItem } from '../markLibrary/markLibraryPlacement.js';
import { isStampPresetItem } from '../markLibrary/stampPresetId.js';

export const SIGNATURE_ITEM_PREFIX = 'signature:';
const isSignatureItem = (item) => String(item?.id || '').startsWith(SIGNATURE_ITEM_PREFIX);

/** Closing a card lets go of what was picked in it. */
function cardStore(isItsItem) {
  const listeners = new Set();
  let open = false;
  const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
  const isOpen = () => open;
  const setOpen = (next) => {
    const value = Boolean(next);
    if (value === open) return;
    open = value;
    if (!value && isItsItem(getArmedLibraryItem()?.item)) disarmLibraryItem();
    listeners.forEach((listener) => listener());
  };
  const useOpen = () => useSyncExternalStore(subscribe, isOpen, () => false);
  return { isOpen, setOpen, useOpen };
}

const stamp = cardStore(isStampPresetItem);
export const isStampPickerOpen = stamp.isOpen;
export const setStampPickerOpen = stamp.setOpen;
export const useStampPickerOpen = stamp.useOpen;

const signature = cardStore(isSignatureItem);
export const isSignatureCardOpen = signature.isOpen;
export const setSignatureCardOpen = signature.setOpen;
export const useSignatureCardOpen = signature.useOpen;
