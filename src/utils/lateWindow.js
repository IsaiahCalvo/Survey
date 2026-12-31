// Windows and panels whose code comes after the first screen (KAL-1051).
//
// React.lazy threw when that code could not be fetched, and the throw reached
// the app's error screen: opening Share or Settings for the first time with no
// internet took the open document off the screen. Here a window that can't load
// says why and closes, and a panel says why in its own box and fills in once
// the connection is back. A little after the page is up, all of them are
// fetched one by one, so most work with no internet from then on.
import { createElement, useEffect, useRef } from 'react';
import { fetchAhead } from './fetchAhead.js';
import { canFetchChunksNow, preloadedComponent, retryingLazy } from './preloadedComponent.js';
import { isModuleLoadFailure } from './exportFailureMessage.js';
import { showToast } from './toast.js';

const importers = new Set();
let warming = false;
const missed = new Set();
let rounds = 0;
const WARM_AFTER_MS = 6000;
// Code that did not come is asked for again later, a few times at most.
const WARM_AGAIN_MS = [30_000, 60_000, 120_000, 300_000];

function warm(afterMs = WARM_AFTER_MS) {
  if (warming || typeof window === 'undefined') return;
  warming = true;
  const idle = window.requestIdleCallback || ((fn) => window.setTimeout(fn, 200));
  const gone = () => typeof window === 'undefined';
  // A test's page can be taken down before this wait is over.
  const next = () => gone() || idle(() => {
    if (gone()) return;
    // Offline: go on once the connection is back.
    if (!canFetchChunksNow()) { warming = false; window.addEventListener('online', () => warm(), { once: true }); return; }
    // A person saving data: leave them until they are asked for.
    if (window.navigator?.connection?.saveData) { warming = false; return; }
    const [importer] = importers;
    if (!importer) {
      warming = false;
      missed.forEach((late) => importers.add(late));
      missed.clear();
      const again = importers.size ? WARM_AGAIN_MS[rounds] : 0;
      rounds = importers.size ? rounds + 1 : 0;
      if (again) warm(again);
      return;
    }
    importers.delete(importer);
    fetchAhead(importer).catch(() => { missed.add(importer); }).then(next);
  });
  window.setTimeout(next, afterMs);
}

/** Code a press needs that is not a window: fetched with the rest, a little after the page is up. */
export function warmLater(...more) {
  more.forEach((importer) => importers.add(importer));
  rounds = 0;
  warm();
}

// A button whose own code can't be fetched did nothing at all. Say why, when
// a press is what asked for it.
if (typeof window !== 'undefined') window.addEventListener?.('unhandledrejection', ({ reason }) => {
  if (!isModuleLoadFailure(reason)) return;
  if (window.navigator?.userActivation?.isActive !== false) showToast(lateWindowWords('this'), 'error');
});

// Never asked for while offline: a browser remembers a failed fetch of code
// for the life of the page. `undefined` is a stale deploy (lazyPanel.jsx).
// Once it has come, it is there for good, offline too.
function guarded(importer, pick) {
  let component = null;
  const load = () => {
    if (component) return Promise.resolve(component);
    if (!canFetchChunksNow()) return Promise.reject(new Error('offline'));
    return importer().then((module) => {
      component = (module && pick(module)) || null;
      if (!component) throw new Error('This part of the app was updated.');
      return component;
    });
  };
  load.loaded = () => component;
  return load;
}

/** Why it did not open, and what to do. */
export function lateWindowWords(name) {
  return canFetchChunksNow()
    ? `Couldn’t open ${name}. Reload the page and try again.`
    : `Couldn’t open ${name}. You’re offline, and it needs a connection the first time. Connect and try again.`;
}

const isShut = (props) => props.isOpen === false || props.open === false;

/**
 * A window (dialog). `load` fetches it early; `Component` renders at once when
 * it is in memory. If it can't be fetched: a message, and its own close.
 */
export function lateDialog(importer, name, pick = (module) => module.default) {
  function CouldNotOpen(props) {
    const shut = isShut(props);
    const propsRef = useRef(props);
    propsRef.current = props;
    useEffect(() => {
      if (shut) return;
      showToast(lateWindowWords(name), 'error');
      const { onClose, onCancel } = propsRef.current;
      (onClose || onCancel)?.();
    }, [shut]);
    return null;
  }
  const late = preloadedComponent(guarded(importer, pick), (component) => component, CouldNotOpen);
  // Through its own `load`, so the window knows its code is here.
  warmLater(late.load);
  return late;
}

/** A panel or a part of a page, under its caller's Suspense. It says why in its place. */
export function latePanel(importer, name, pick = (module) => module.default) {
  function CouldNotShow({ retry }) {
    const offline = !canFetchChunksNow();
    useEffect(() => {
      window.addEventListener('online', retry);
      return () => window.removeEventListener('online', retry);
    }, [retry]);
    return createElement('div', { role: 'status', 'data-late-panel-missing': 'true', style: { padding: '16px', color: 'var(--text-2)', font: '13px/1.45 var(--font-ui)', maxWidth: 320 } }, [
      createElement('div', { key: 'why' }, offline
        ? `You’re offline, and ${name} needs a connection the first time. It opens here once you’re connected.`
        : lateWindowWords(name)),
      offline ? null : createElement('button', { key: 'reload', type: 'button', className: 'hub-btn hub-btn--primary', style: { marginTop: 10 }, onClick: () => window.location.reload() }, 'Reload page'),
    ]);
  }
  const load = guarded(importer, pick);
  warmLater(load);
  return Object.assign(retryingLazy(() => load().then((component) => ({ default: component })), CouldNotShow, load.loaded), { load });
}
