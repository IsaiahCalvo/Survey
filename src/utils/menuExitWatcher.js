/**
 * menuExitWatcher.js — every floating menu fades out on the menu exit time
 * instead of vanishing in one frame (#2365; SUITE-RULES "Motion":
 * --motion-menu-exit, 80 ms, ease in).
 *
 * Most menus are simply unmounted by their caller, so React takes the node
 * away in one commit and nothing is left to animate. MotionPresence and
 * useMenuExit fix that one menu at a time; this catches the rest in one
 * place, the way keepOnScreen.js keeps every menu inside the window: when a
 * menu ([role="menu"], .hub-menu, a rail's .rail-flyout card or an AnchoredPopover) is taken out of the page, the same node is
 * laid back where it was, lifeless and marked closing, and removed once its
 * exit has played (hooks/useMenuExit.js playMenuExit). The observer runs
 * before the next paint, so the menu never blinks.
 *
 * Left alone: a menu inside something else that went (that thing's own exit,
 * or none, decides), one already closing, one laid out in the page rather than
 * floating, the right-click menu on marks (found again by its marker while it
 * is open, so it must leave at once) and any menu inside
 * data-menu-exit="off". Under Reduce motion nothing is laid back.
 *
 * Installed once at the app root (main.jsx). Pure DOM, no React.
 */
import { playMenuExit } from '../hooks/useMenuExit.js';

export const MENU_EXIT_SELECTOR = '[role="menu"], .hub-menu, .rail-flyout, [data-anchored-popover]';
const SKIP_SELECTOR = '[data-motion-state], [data-annotation-context-menu], [data-menu-exit="off"]';

/** Whether a node just taken out of the page should play the menu exit. Pure, for tests. */
export function wantsMenuExit(node) {
  if (!node || node.nodeType !== 1 || typeof node.matches !== 'function') return false;
  if (!node.matches(MENU_EXIT_SELECTOR)) return false;
  if (node.matches(SKIP_SELECTOR)) return false;
  // A card whose menu has just played its own exit (ExportMenu) goes at once.
  return !node.querySelector?.('[data-menu-exit="off"], [data-motion-state="closing"]');
}

/** Watch the page; returns a function that stops watching. */
export function installMenuExit({ root = typeof document !== 'undefined' ? document.body : null } = {}) {
  if (!root || typeof MutationObserver === 'undefined') return () => {};
  const observer = new MutationObserver((records) => {
    records.forEach((record) => {
      if (record.type !== 'childList' || record.removedNodes.length === 0) return;
      const parent = record.target;
      if (!parent?.isConnected || parent.closest?.('[data-menu-exit="off"]')) return;
      record.removedNodes.forEach((node) => {
        if (!wantsMenuExit(node) || node.isConnected) return;
        playMenuExit(node, parent, record.nextSibling);
      });
    });
  });
  observer.observe(root, { childList: true, subtree: true });
  return () => observer.disconnect();
}
