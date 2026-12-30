// How many dots the screen has per CSS pixel, now. It changes while the app is
// open: a browser zoom (Ctrl and +), or the window moved to a sharper screen.
// Read once at the start, a sheet stayed at the old density and looked blurred
// until a reload (KAL-1053).
import { useSyncExternalStore } from 'react';

const density = () => (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);
const listeners = new Set();
let query = null;
let last = density();

const check = () => {
  if (density() === last) return;
  last = density();
  watchQuery();
  for (const listener of [...listeners]) listener();
};
// A browser zoom resizes the window; a move to another screen may not, so the
// media query for the density of the moment is watched too.
function watchQuery() {
  query?.removeEventListener?.('change', check);
  query = listeners.size ? window.matchMedia?.(`(resolution: ${last}dppx)`) || null : null;
  query?.addEventListener?.('change', check);
}

export function watchScreenDensity(listener) {
  if (typeof window === 'undefined') return () => {};
  listeners.add(listener);
  if (listeners.size === 1) {
    last = density();
    window.addEventListener('resize', check);
    watchQuery();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    window.removeEventListener('resize', check);
    watchQuery();
  };
}

/** The screen's density, at most `max` (a sheet gains nothing past 2). */
export const useScreenDensity = (max = 2) => Math.min(useSyncExternalStore(watchScreenDensity, density, () => 1), max);
