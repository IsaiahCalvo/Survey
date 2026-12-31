import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icons';
import { isPhoneLayout } from '../utils/layoutMode.js';
import { getChromeInsets, subscribeChromeInsets } from '../utils/chromeInsets.js';
import { toastShift } from '../utils/toastShift.js';
import { exitMs, MOTION_MS, prefersReducedMotion } from '../utils/motion.js';
import { createToastStore } from '../utils/toastQueue.js';
import { measureStripRect } from '../utils/viewerTopOverlay.js';
import { TOAST_USER_DISMISS_EVENT } from '../utils/toast';
import './ToastHost.css';
import { useTooltip, withOwnHandlers } from './Tooltip';

// KAL-57 — single mounted host for the in-app toast bus (see utils/toast.js).
// Listens for 'app-toast' events, stacks them bottom-center, auto-dismisses
// each, and dismisses on click.
//
// Phone (owner report 2026-09-30, toast half-hidden behind the status bar):
// the host is portalled to <body> because the phone frame pins every
// `#root > div` to the full viewport height (hub.css, mobilePdfViewer.css);
// as a child of #root this box was stretched to 100% tall, so `bottom: 24`
// pushed its top 24px ABOVE the screen. On <=720px screens the stack moves to
// the top, just under the app's top bar and the safe area (.app-toast-host in
// styles.css), clear of the dock, the bottom sheets and the keyboard.
//
// Visual language follows docs/design/design.md (master plan decision 3: ONE
// feedback system). Owner 2026-10-02 (UI consistency audit): every toast is
// the app's one calm alert (tokens.css --alert-*): a soft tint inside a thin
// edge all the way round, on the opaque panel surface. It used to be a 3px
// coloured bar down the left side, gold for news. Now news is the plain
// surface and hairline (no gold); only trouble and caution carry a colour.
//
// Drawboard shell audit, Chunk A (2026-10-13), the timing and motion
// (src/utils/toastQueue.js holds the clock):
//   - info / success stay 3 s, error / warn 9 s (it was 4.5 s for all). A
//     caller can pass its own duration (showToast's third argument).
//   - Hovering a toast (or tabbing to its button) pauses its clock.
//   - It slides 8px and fades in over 150 ms (--motion-toast) and back out in
//     120 ms (--motion-toast-exit); under reduced motion it just appears and
//     goes. Up from the bottom on desktop, down from the top bar on a phone.
//   - An optional action button ({ label, onClick }, e.g. Undo) runs once and
//     closes the toast. The viewer / Home "Undo" toasts (UndoToast +
//     useUndoToast) keep their own 5 s / 6 s clock and their own place; while
//     one is up on desktop this stack moves up above it (ToastHost.css).
//   - 'app-toast-dismiss' ({ id }) takes a toast down early (dismissToast()).

const TYPE_CLASS = { info: 'info', success: 'success', error: 'error', warn: 'warn' };
// The phone's top bars (viewer header, the tool-settings / Survey strip under
// it, whose Done a sticky toast used to cover, home header) and the banners hung under
// the viewer header ("Document locked", the storage / sync-failure banner, which
// sits above this stack at z 100020). Their measured bottom edge feeds
// --app-toast-chrome-bottom so the stack lands right under whichever is on
// screen, wherever the shell put it (see .app-toast-host).
const PHONE_TOP_CHROME_SELECTORS = ['.mobile-pdf-header', '.mobile-pdf-properties', '.survey-hub .header', '.document-lock-banner', '.storage-banner'];

const DESKTOP_BOTTOM_CHROME_SELECTORS = ['.sheet-set-bar', '.pinned-dock-shell.is-bottom', '.marks-hidden-chip', '.measure-no-scale-chip'];

export default function ToastHost() {
  const tip = useTooltip();
  const storeRef = useRef(null);
  if (storeRef.current === null) {
    storeRef.current = createToastStore({ exitMs: () => exitMs('toast') });
  }
  const [toasts, setToasts] = useState(() => storeRef.current.getToasts());
  const hostRef = useRef(null);
  const overSheetRef = useRef(new Set());

  useEffect(() => {
    const store = storeRef.current;
    const off = store.subscribe(setToasts);
    const onToast = (event) => {
      const detail = event?.detail || {};
      if (!detail.message) return;
      const id = store.add(detail);
      // Raised by the open Export sheet itself (an export error): this one
      // shows over the sheet; the page's own toasts wait behind it.
      if (id && document.querySelector('.pdft-card')) overSheetRef.current.add(id);
    };
    const onDismiss = (event) => {
      const id = event?.detail?.id;
      if (id != null) store.dismiss(String(id));
    };
    window.addEventListener('app-toast', onToast);
    window.addEventListener('app-toast-dismiss', onDismiss);
    return () => {
      window.removeEventListener('app-toast', onToast);
      window.removeEventListener('app-toast-dismiss', onDismiss);
      off();
    };
  }, []);

  // The store lives as long as the host; clear its timers when it unmounts.
  useEffect(() => () => storeRef.current?.dispose(), []);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const isElementVisible = (el) => {
      try {
        const style = window.getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') return false;
        // A tool strip that is sliding in starts at opacity 0 (mobile-strip-in):
        // it is coming, so the stack makes room for where it will rest.
        if (Number(style.opacity) === 0) return Boolean(el.getAnimations?.().some((anim) => anim.animationName === 'mobile-strip-in'));
        return true;
      } catch {
        return true;
      }
    };
    const updatePlacement = () => {
      if (isPhoneLayout()) {
        host.style.removeProperty('--app-toast-bottom');
        host.style.removeProperty('--app-toast-shift');
        delete host.dataset.bottomClear;
        let chromeBottom = 0;
        PHONE_TOP_CHROME_SELECTORS.forEach((selector) => {
          document.querySelectorAll(selector).forEach((el) => {
            // The copy of a tool strip that is leaving (MobileStripPresence)
            // is not a bar.
            if (el.hasAttribute('data-strip-ghost') || !isElementVisible(el)) return;
            // Where it comes to rest: the strip and the banners slide and
            // glide with a `translate` (measureStripRect takes it back out).
            const rect = measureStripRect(el);
            // Visible, and a TOP bar (not some other element sharing the class).
            if (rect.height > 0 && rect.top < window.innerHeight / 3) {
              chromeBottom = Math.max(chromeBottom, rect.bottom);
            }
          });
        });
        if (chromeBottom > 0) host.style.setProperty('--app-toast-chrome-bottom', `${Math.round(chromeBottom)}px`);
        else host.style.removeProperty('--app-toast-chrome-bottom');
        return;
      }
      // Desktop (#1788): lift the toast stack cleanly above any bottom-centered
      // viewer pill (e.g. .sheet-set-bar) so hints like "Click the page where the
      // comment goes." never cover the document name.
      let minChromeTop = window.innerHeight;
      DESKTOP_BOTTOM_CHROME_SELECTORS.forEach((selector) => {
        document.querySelectorAll(selector).forEach((el) => {
          if (!isElementVisible(el)) return;
          const rect = el.getBoundingClientRect();
          if (rect.height > 0 && rect.width > 0 && rect.bottom <= window.innerHeight + 2 && rect.top > window.innerHeight / 2) {
            minChromeTop = Math.min(minChromeTop, rect.top);
          }
        });
      });
      if (minChromeTop < window.innerHeight) {
        const clearance = Math.max(24, Math.round(window.innerHeight - minChromeTop) + 12);
        host.style.setProperty('--app-toast-bottom', `${clearance}px`);
        host.dataset.bottomClear = '1';
      } else {
        host.style.removeProperty('--app-toast-bottom');
        delete host.dataset.bottomClear;
      }
      // In a small window the middle lies partly over an open side panel, and
      // a notice that stays ("You are offline") covered History there.
      const insets = document.documentElement.classList.contains('survey-viewer-open') ? getChromeInsets() : {};
      const shift = toastShift({
        width: host.offsetWidth,
        window: window.innerWidth,
        left: parseFloat(insets.left) || 0,
        right: Math.max(parseFloat(insets.right) || 0, parseFloat(insets.rightPanel) || 0),
      });
      if (shift) host.style.setProperty('--app-toast-shift', `${shift}px`);
      else host.style.removeProperty('--app-toast-shift');
    };
    updatePlacement();
    window.addEventListener('resize', updatePlacement);
    // The header can wrap after resize or when a PDF's page count arrives.
    // Measure the final row so a notice never intercepts a navigation tap.
    const header = document.querySelector('.mobile-pdf-header');
    const observer = header && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(updatePlacement) : null;
    observer?.observe(header);
    // A tool strip, the Survey strip or a banner can come or go under the
    // header while a toast is up (pick Draw with the try-out notice showing):
    // re-measure on the next frame, so the notice never covers the strip. On
    // a desk the sheet bar does the same when another document opens under a
    // toast ("Deleted v2. v1 is current again." sat on it).
    // Only while a toast is up, and at most once a frame.
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; updatePlacement(); });
    };
    const chromeObserver = toasts.length > 0 && typeof MutationObserver !== 'undefined'
      ? new MutationObserver(schedule) : null;
    chromeObserver?.observe(document.body, { childList: true, subtree: true });
    const offInsets = toasts.length > 0 ? subscribeChromeInsets(schedule) : null;
    return () => {
      offInsets?.();
      observer?.disconnect();
      chromeObserver?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', updatePlacement);
    };
  }, [toasts]);

  // The toasts that stay glide to their new places (owner 2026-12-02: nothing
  // is shoved): when one comes or goes, or the stack moves (below), each is
  // drawn from where it was and eases there by FLIP (a
  // transform, over --motion-toast). It used to animate the stack's `bottom`
  // and let the toasts jump.
  const toastTopsRef = useRef(new Map());
  // animate = false only takes the toasts' places (after a window resize).
  const glideToasts = useCallback((animate = true) => {
    const host = hostRef.current;
    if (!host) { toastTopsRef.current = new Map(); return; }
    const box = host.getBoundingClientRect();
    const hostTop = box.top;
    const mid = Math.round(box.left + box.width / 2);
    const reduce = prefersReducedMotion();
    const next = new Map();
    host.querySelectorAll('[data-toast-id]').forEach((el) => {
      // offsetTop ignores the toast's own enter / exit `translate`.
      const top = hostTop + el.offsetTop;
      const id = el.dataset.toastId;
      next.set(id, { top, mid });
      const prev = toastTopsRef.current.get(id);
      if (!animate || prev == null || reduce || typeof el.animate !== 'function') return;
      // A glide still running hands over from where the toast is drawn now.
      let shown = 0;
      let shownX = 0;
      el.getAnimations?.().forEach((anim) => {
        if (anim.id !== 'toast-glide') return;
        try { const at = new DOMMatrixReadOnly(getComputedStyle(el).transform); shown = at.m42 || 0; shownX = at.m41 || 0; } catch { /* from its place */ }
        anim.cancel();
      });
      const delta = prev.top + shown - top;
      const deltaX = prev.mid + shownX - mid;
      if (Math.abs(delta) < 0.5 && Math.abs(deltaX) < 1.5) return;
      const anim = el.animate(
        [{ transform: `translate(${deltaX}px, ${delta}px)` }, { transform: 'none' }],
        { duration: MOTION_MS.toast, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' },
      );
      anim.id = 'toast-glide';
    });
    toastTopsRef.current = next;
  }, []);
  // After the placement above, so a lifted stack glides too.
  useLayoutEffect(() => { glideToasts(); }, [toasts, glideToasts]);
  // The stack can also move with no toast coming or going (the Undo toast or
  // the Survey panel's footer lifting it, the bottom document bar): while
  // toasts are up, a frame that finds the stack moved (both edges shifted
  // alike) glides them there. A window resize only takes the new places, so
  // the next toast never flies in from where the old window had them.
  const hasToasts = toasts.length > 0;
  useEffect(() => {
    if (!hasToasts || typeof window.requestAnimationFrame !== 'function') return undefined;
    let frame = 0;
    let last = null;
    let resized = false;
    const edges = () => {
      const rect = hostRef.current?.getBoundingClientRect();
      return rect ? { top: rect.top, bottom: rect.bottom, mid: rect.left + rect.width / 2 } : null;
    };
    const tick = () => {
      const now = edges();
      if (resized) {
        resized = false;
        glideToasts(false);
      } else if (now && last) {
        const moved = now.top - last.top;
        if ((Math.abs(moved) >= 0.5 && Math.abs(moved - (now.bottom - last.bottom)) < 0.5) || Math.abs(now.mid - last.mid) >= 1.5) glideToasts(true);
      }
      last = now;
      frame = window.requestAnimationFrame(tick);
    };
    const onResize = () => { resized = true; };
    window.addEventListener('resize', onResize);
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, [hasToasts, glideToasts]);

  if (!toasts.length) return null;
  const store = storeRef.current;

  return createPortal(
    // Placement (bottom-centre on desktop, under the top bar on a phone) and
    // the look are in ToastHost.css / styles.css (.app-toast-host).
    <div ref={hostRef} className="app-toast-host">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`app-toast app-toast--${TYPE_CLASS[t.type] || 'info'}${t.action ? ' app-toast--has-action' : ''}`}
          data-state={t.leaving ? 'closing' : 'open'}
          data-toast-id={t.id}
          data-over-sheet={overSheetRef.current.has(t.id) ? 'true' : undefined}
          data-toast-pass-through={t.passThrough ? 'true' : undefined}
          // #1968: a prompt that points at the page takes no taps.
          style={t.passThrough ? { pointerEvents: 'none' } : undefined}
          role="status"
          aria-live="polite"
          aria-hidden={t.leaving ? 'true' : undefined}
          onClick={(event) => {
            event.stopPropagation();
            store.dismiss(t.id);
            window.dispatchEvent(new CustomEvent(TOAST_USER_DISMISS_EVENT, { detail: { id: t.key } }));
          }}
          {...withOwnHandlers(tip('Dismiss', 'above'), {
            onPointerDown: (event) => {
              event.stopPropagation();
              store.pause(t.id);
            },
            onMouseEnter: () => store.pause(t.id),
            onMouseLeave: () => store.resume(t.id),
            onFocus: () => store.pause(t.id),
            onBlur: () => store.resume(t.id),
          })}
        >
          {/* #1982: a caution shows an icon with its words, never by colour
              alone (SUITE-RULES: Survey's gold sits close to warn). */}
          {t.type === 'warn' ? (
            <span className="app-toast__icon" data-toast-icon="warn" aria-hidden="true">
              <Icon name="warningTriangle" size={16} color="currentColor" />
            </span>
          ) : null}
          <span className="app-toast__message">{t.message}{t.keep ? <> <span className="app-toast__keep">{t.keep}</span></> : null}</span>
          {t.action ? (
            <button
              type="button"
              className="app-toast__action"
              disabled={t.leaving}
              onClick={(event) => {
                event.stopPropagation();
                store.runAction(t.id);
              }}
            >
              {t.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>,
    document.body
  );
}
