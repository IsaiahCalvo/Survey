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

export function playMenuExit(node, parent) {
  if (!node || node.isConnected || !parent?.isConnected) return null;
  const ms = exitMs('menu');
  if (!(ms > 0)) return null;
  node.removeAttribute('id');
  node.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  node.setAttribute('data-motion-state', 'closing');
  node.setAttribute('data-motion-kind', 'menu');
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('inert', '');
  node.style.pointerEvents = 'none';
  parent.appendChild(node);
  let gone = false;
  const drop = () => {
    if (gone) return;
    gone = true;
    node.remove();
  };
  const ended = (event) => { if (event.target === node) drop(); };
  node.addEventListener('animationend', ended);
  setTimeout(drop, ms + 50);
  return node;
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
