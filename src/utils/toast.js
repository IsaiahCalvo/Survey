// src/utils/toast.js
//
// KAL-57 — lightweight global toast bus. `showToast()` dispatches an event that
// <ToastHost> (mounted once at the app root) renders as a non-blocking pill.
// This is the in-app replacement for native `alert()`: same fire-and-forget
// semantics (alert() never returned a value either), but it doesn't freeze the
// thread or look like a browser system dialog.
//
// type: 'info' | 'success' | 'error' | 'warn' — controls the tint and how long
// the toast stays (Drawboard shell audit 2026-10-13: info / success 3 s,
// error / warn 9 s; src/utils/motion.js TOAST_DURATION_MS).
// Default 'error' because the large majority of the call sites we replaced were
// failure / "couldn't do that" messages; pass 'success'/'info' explicitly for
// the positive ones.
//
// options (all optional, added 2026-10-13):
//   action   { label, onClick, id? }  one button (e.g. Undo). Give actions
//                                on distinct targets different ids if their
//                                messages can be identical.
//   onEvict  function            called if the queue drops the toast, never
//                                on expiry, dismissal or an action click.
//   duration ms                  overrides the per-type time; <= 0 or Infinity
//                                keeps it until dismissToast(id) or a click.
//   id       string              your own id (to dismiss it later).
//   keep     string              shown after the message on one line, never
//                                split (a password read off the toast).
// Returns the toast id (or null when nothing was shown).

const newId = () => `${Math.round(performance.now())}-${Math.random().toString(36).slice(2, 8)}`;

export function showToast(message, type = 'error', options = {}) {
  if (typeof window === 'undefined' || message == null || message === '') return null;
  const opts = options && typeof options === 'object' ? options : {};
  // Unique enough to key the React list and de-dupe rapid repeats.
  const id = opts.id != null ? String(opts.id) : newId();
  try {
    const detail = { message: String(message), type, id };
    if (opts.action && typeof opts.action.onClick === 'function') {
      detail.action = { label: String(opts.action.label || 'Undo'), onClick: opts.action.onClick };
      if (opts.action.id != null) detail.action.id = String(opts.action.id);
    }
    if (typeof opts.onEvict === 'function') detail.onEvict = opts.onEvict;
    if (opts.duration !== undefined) detail.duration = opts.duration;
    if (opts.keep != null && opts.keep !== '') detail.keep = String(opts.keep);
    // passThrough: a prompt that points at the page (Page comment) lets taps
    // through to what is under it instead of taking them (#1968).
    if (opts.passThrough === true) detail.passThrough = true;
    window.dispatchEvent(new CustomEvent('app-toast', { detail }));
  } catch (_e) {
    // Last-ditch fallback so a notification is never silently lost if event
    // dispatch is somehow unavailable (very old webview, SSR).
    try { console.warn('[toast]', message); } catch (_e2) { /* swallow */ }
  }
  return id;
}

/**
 * Fired on window ({ detail: { id } }, the caller's id) when the user taps a
 * toast away. A sticky toast that stands for something on screen (Smart fill's
 * preview outline) listens so the tap takes that down too; on a phone the tap
 * is the only Cancel the toast offers.
 */
export const TOAST_USER_DISMISS_EVENT = 'app-toast-user-dismiss';

/** Take a toast down early (it plays its exit). Unknown ids are ignored. */
export function dismissToast(id) {
  if (typeof window === 'undefined' || id == null) return;
  try {
    window.dispatchEvent(new CustomEvent('app-toast-dismiss', { detail: { id: String(id) } }));
  } catch (_e) { /* nothing to take down */ }
}
