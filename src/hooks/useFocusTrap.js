/**
 * useFocusTrap.js — the app's single modal keyboard-accessibility primitive.
 *
 * Named export `useFocusTrap(containerRef, isOpen, { onEscape, autoFocus })`.
 * While `isOpen`, it gives a dialog the four behaviours a keyboard-only user
 * needs, none of which the browser provides for a div-based overlay:
 *
 *   1. Tab / Shift-Tab cycle only through the container's focusable controls,
 *      so focus can never land on the page behind the overlay. The trap moves
 *      focus itself on every Tab, so Safari (whose own Tab skips buttons)
 *      steps the same way as every other browser (#2402).
 *   2. Escape calls `onEscape` (usually the modal's own close handler).
 *   3. On open, focus moves to the first sensible control inside the dialog.
 *   4. On close, focus returns to whatever element opened the dialog.
 *
 * UX intent: a dialog is a hard modal context — everything behind it is inert
 * until it's dismissed, and dismissing it puts the user back exactly where they
 * were. Reference behaviour: the native <dialog showModal()> contract, which we
 * can't use directly because these overlays are portalled/animated divs.
 *
 * Opting out of the initial focus move (e.g. a purely informational banner)
 * is `autoFocus: false`. To choose which control gets that initial focus, mark
 * it `data-autofocus` — otherwise the first text field wins, then the first
 * focusable element of any kind (close buttons included, as a last resort).
 *
 * `avoidTextFields: true` (phone bottom sheets, KAL-66/KAL-460): focus lands
 * on the first control that is NOT a text field, else on the container itself
 * (give it tabIndex={-1}) — on a phone, focusing a field throws the keyboard
 * up over the sheet before the person asked to type.
 *
 * `returnFocus: false`: for a card that a press on the page opened. A press on
 * the page leaves focus on whatever button was used last, so giving it back
 * would ring that button and the next Enter would press it.
 */
import { useEffect, useRef } from 'react';
import { openModalStack } from './modalStack.js';
import './modalKeyGuard.js';
import { notifyBackLayersChanged } from '../utils/backNavigation.js';
import { focusQuietly } from '../utils/quietFocus.js';
import { leaveStepToBrowser, nextTabStop, tabbableOrder } from './trapTabStep.js';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

// Visible + focusable only: display:none / hidden subtrees report a zero-size
// client rect, and aria-hidden branches are invisible to assistive tech.
const isReachable = (el) => (
  !el.hasAttribute('disabled')
  && el.getAttribute('aria-hidden') !== 'true'
  && !el.closest('[aria-hidden="true"]')
  && (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0)
);

// The last few controls that had focus, newest last, so a dialog can give
// focus back to the control that led to it when its opener is gone.
const focusHistory = [];
let watchingFocus = false;
function watchFocusHistory() {
  if (watchingFocus || typeof document === 'undefined') return;
  watchingFocus = true;
  document.addEventListener('focusin', (event) => {
    const el = event.target;
    if (!el || el === document.body || el.nodeType !== 1) return;
    const at = focusHistory.indexOf(el);
    if (at !== -1) focusHistory.splice(at, 1);
    focusHistory.push(el);
    if (focusHistory.length > 8) focusHistory.shift();
  }, true);
}

// A control focus can go back to: still in the page, not inside the dialog
// that is closing, and not in a part of the page that is leaving (a closing
// menu's copy) or hidden from assistive tech.
const canTakeFocusBack = (el, container) => Boolean(
  el?.isConnected
  && (typeof document === 'undefined' || el !== document.body)
  && typeof el.focus === 'function'
  && !(container && container.contains(el))
  && !el.closest('[inert], [aria-hidden="true"], [data-motion-state="closing"]')
);

// From the first import, so the control that led to the first dialog is known.
watchFocusHistory();

/** Where focus goes when a dialog closes. Exported for tests. */
export function returnFocusTarget(opener, container, history = focusHistory) {
  if (canTakeFocusBack(opener, container)) return opener;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (canTakeFocusBack(history[i], container)) return history[i];
  }
  return opener;
}

const focusableWithin = (container) => (
  container ? Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isReachable) : []
);

// Open dialogs, oldest first. Dismiss rule R5 (owner 2026-09-23,
// src/components/dismissRules.js): Escape closes only the TOPMOST window, so
// only the last-opened trap answers Escape and Tab. Before this, every open
// trap listened on window/capture and two stacked dialogs closed together.
// The list is shared with src/home/useModalFocusTrap.js (see modalStack.js).
const openTraps = openModalStack;

const TEXT_FIELD = /^(INPUT|TEXTAREA|SELECT)$/;

export const useFocusTrap = (containerRef, isOpen, { onEscape, autoFocus = true, avoidTextFields = false, returnFocus = true } = {}) => {
  const trapTokenRef = useRef(null);
  if (!trapTokenRef.current) trapTokenRef.current = { containerRef };
  // Callers commonly pass an inline arrow for onEscape, so the key effect below
  // re-runs on most renders. Opener capture and the initial focus move live in
  // their own isOpen-only effect so neither repeats mid-dialog.
  const openerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    openerRef.current = document.activeElement;
    const token = trapTokenRef.current;
    openTraps.push(token); notifyBackLayersChanged();

    // Move focus in. Tried synchronously first, then retried on a timer for
    // dialogs whose content arrives a tick late (portals, lazy panels).
    // Deliberately a timer and not requestAnimationFrame: rAF is throttled to
    // never in a hidden/background tab, which would silently skip the move.
    let retryTimer = 0;
    const moveFocusIn = () => {
      const container = containerRef.current;
      if (!container || container.contains(document.activeElement)) return true;
      const focusable = focusableWithin(container);
      const preferred = container.querySelector('[data-autofocus]')
        || (avoidTextFields
          ? (focusable.find((el) => !TEXT_FIELD.test(el.tagName))
            || (container.hasAttribute('tabindex') ? container : null))
          : (focusable.find((el) => TEXT_FIELD.test(el.tagName)) || focusable[0]));
      // A sheet still sliding in must not be scrolled by the focus move. Nor may
      // a tick box low in a long card pull it down: Set page scale opened on a
      // small phone with its first choices out of sight (KAL-1018).
      const holdStill = avoidTextFields || /^(checkbox|radio)$/.test(preferred?.type || '');
      preferred?.focus?.(holdStill ? { preventScroll: true } : undefined);
      return Boolean(preferred);
    };
    if (autoFocus && !moveFocusIn()) {
      retryTimer = setTimeout(moveFocusIn, 0);
    }

    return () => {
      const index = openTraps.indexOf(token);
      if (index !== -1) openTraps.splice(index, 1); notifyBackLayersChanged();
      if (retryTimer) clearTimeout(retryTimer);
      if (!returnFocus) { openerRef.current = null; return; }
      // #2407 / #2409: the opener may be gone by now (a menu row), or focus
      // may already have been inside the dialog when it opened (an autoFocus
      // field): then go back to the last control outside it that can still
      // take focus (the Share or export button, the Wall area button).
      openerRef.current = returnFocusTarget(openerRef.current, containerRef.current);
      // Back to the opener without popping its tooltip chip (quietFocus.js).
      focusQuietly(openerRef.current);
      openerRef.current = null;
    };
  }, [containerRef, isOpen, autoFocus, avoidTextFields, returnFocus]);

  useEffect(() => {
    if (!isOpen) return undefined;

    // Capture phase so the dialog wins over app-level hotkeys, and
    // stopPropagation so an Escape aimed at this dialog doesn't also cancel
    // whatever tool/selection is live underneath it.
    const handleKey = (e) => {
      if (openTraps.length && openTraps[openTraps.length - 1] !== trapTokenRef.current) return;
      if (e.key === 'Escape') {
        // A field with its own cancel action consumes the first Escape.
        if (e.isComposing || (containerRef.current?.contains(e.target) && e.target?.hasAttribute?.('data-cancel-edit-on-escape'))) return;
        // stopImmediatePropagation: a dialog underneath listens on this same
        // window/capture phase and must not close with it (R5).
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        onEscape?.();
        return;
      }
      if (e.key !== 'Tab') return;

      const container = containerRef.current;
      if (!container) return;
      const focusable = focusableWithin(container);
      if (!focusable.length) {
        // Nothing to land on — keep focus pinned rather than letting it escape.
        e.preventDefault();
        return;
      }

      // Move focus ourselves on every Tab, wrapping at both ends (#2402):
      // Safari's own Tab skips buttons, so leaving the middle steps to the
      // browser walked out of the dialog from a text field.
      const next = nextTabStop(tabbableOrder(focusable), document.activeElement, e.shiftKey, container);
      if (leaveStepToBrowser(container, document.activeElement, next, e.shiftKey)) return;
      e.preventDefault();
      next?.focus();
    };

    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [containerRef, isOpen, onEscape]);
};

