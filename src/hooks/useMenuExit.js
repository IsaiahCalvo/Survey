// src/hooks/useMenuExit.js
//
// A menu its caller simply unmounts (Home's New menu, a document row's More
// and right-click menu, a project row's More menu) vanished in one frame at
// full opacity on Escape, a click outside or a picked row (#2365). The suite
// wants the menu exit (SUITE-RULES "Motion": --motion-menu-exit, 80 ms, ease
// in), which MotionPresence gives a menu whose parent keeps it mounted.
//
// Give the menu's root ref to useMenuExit. When React takes the menu away,
// the same node is laid back in the page, lifeless (aria-hidden, inert, no
// pointer events), marked data-motion-state="closing" so motion.css and
// hub.css play the exit, and removed once it has played. Under Reduce motion
// the exit time is 0 and the menu goes at once, as before.

import { useLayoutEffect } from 'react';
import { exitMs } from '../utils/motion.js';
import { afterExit } from '../utils/safariFirstFrames.js';

export function playMenuExit(node, parent, before = null) {
  return playExit(node, parent, before, 'menu');
}

// The same for a dialog its caller unmounts (#2409, #2407): the scrim and its
// card play the 120 ms dialog exit (motion.css: the scrim fades, the card
// fades and shrinks to 0.98).
export function playExit(node, parent, before = null, kind = 'menu') {
  if (!node || node.isConnected || !parent?.isConnected) return null;
  const ms = exitMs(kind);
  if (!(ms > 0)) return null;
  node.removeAttribute('id');
  node.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  // A test that finds the menu again by its test id finds the new one only.
  node.removeAttribute('data-testid');
  node.querySelectorAll('[data-testid]').forEach((el) => el.removeAttribute('data-testid'));
  node.setAttribute('data-motion-state', 'closing');
  node.setAttribute('data-motion-kind', kind);
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('inert', '');
  node.style.pointerEvents = 'none';
  if (before && before.parentNode === parent) parent.insertBefore(node, before);
  else parent.appendChild(node);
  // Only a floating menu fades where it was. One laid out in the page would
  // hold its space and then let go of it: take it away at once, as before.
  if (!isFloating(node)) {
    node.remove();
    return null;
  }
  let gone = false;
  const drop = () => {
    if (gone) return;
    gone = true;
    node.remove();
  };
  const ended = (event) => { if (event.target === node) drop(); };
  node.addEventListener('animationend', ended);
  // A busy page can start the exit late; the backstop counts from its start.
  let callOff = afterExit(drop, ms + 50);
  node.addEventListener('animationstart', (event) => {
    if (event.target !== node) return;
    callOff();
    callOff = afterExit(drop, ms + 50);
  });
  return node;
}

function isFloating(node) {
  if (typeof getComputedStyle !== 'function' || typeof Element === 'undefined' || !(node instanceof Element)) return true;
  const cs = getComputedStyle(node);
  return (cs.position === 'fixed' || cs.position === 'absolute') && cs.display !== 'none' && cs.visibility !== 'hidden';
}

/**
 * Give a dialog's root (its scrim) the dialog exit when it leaves the page:
 * its caller unmounts it, or it renders nothing once `open` turns false.
 */
export function useDialogExit(ref, open = true) {
  useLayoutEffect(() => {
    if (!open) return undefined;
    const node = ref.current;
    const parent = node?.parentNode || null;
    return () => {
      queueMicrotask(() => playExit(node, parent, null, 'dialog'));
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

export default function useMenuExit(ref) {
  useLayoutEffect(() => {
    const node = ref.current;
    const parent = node?.parentNode || null;
    // React detaches the node after this cleanup runs; lay it back then.
    return () => {
      queueMicrotask(() => playMenuExit(node, parent));
    };
  // The menu is remounted for each opening.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
