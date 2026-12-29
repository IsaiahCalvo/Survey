/**
 * Prints a hidden frame and gives the keyboard back. The frame has to be
 * focused to print, and it stays on the page a while after; until then every
 * shortcut and everything typed went to it (KAL-1037).
 */
export function printFrame(frame) {
  const before = document.activeElement;
  try {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  } finally {
    window.focus();
    frame.blur();
    if (before && before !== document.body) before.focus?.({ preventScroll: true });
  }
}
