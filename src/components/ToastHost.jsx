import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icons';
import { isPhoneLayout } from '../utils/layoutMode.js';
import { exitMs } from '../utils/motion.js';
import { createToastStore } from '../utils/toastQueue.js';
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

const DESKTOP_BOTTOM_CHROME_SELECTORS = ['.sheet-set-bar', '.pinned-dock-shell.is-bottom'];

export default function ToastHost() {
  const tip = useTooltip();
  const storeRef = useRef(null);
  if (storeRef.current === null) {
    storeRef.current = createToastStore({ exitMs: () => exitMs('toast') });
  }
  const [toasts, setToasts] = useState(() => storeRef.current.getToasts());
  const hostRef = useRef(null);

  useEffect(() => {
    const store = storeRef.current;
    const off = store.subscribe(setToasts);
    const onToast = (event) => {
      const detail = event?.detail || {};
      if (!detail.message) return;
      store.add(detail);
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
        return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) !== 0;
      } catch {
        return true;
      }
    };
    const updatePlacement = () => {
      if (isPhoneLayout()) {
        host.style.removeProperty('--app-toast-bottom');
        delete host.dataset.bottomClear;
        let chromeBottom = 0;
        PHONE_TOP_CHROME_SELECTORS.forEach((selector) => {
          document.querySelectorAll(selector).forEach((el) => {
            if (!isElementVisible(el)) return;
            const rect = el.getBoundingClientRect();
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
    };
    updatePlacement();
    window.addEventListener('resize', updatePlacement);
    return () => window.removeEventListener('resize', updatePlacement);
  }, [toasts]);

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
