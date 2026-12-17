// src/suiteLook.js - the suite look: shared greys and Survey's gold (KAL-663; gold again since 2026-11-24).
//
// Survey, Walkthru and Plot share one colour set (docs/suite/SUITE-RULES.md,
// "One colour set"). The values live in src/styles/tokens.css under
// html[data-look="suite"]; this file only decides whether that attribute is
// on. Light or dark is a separate choice, Settings -> General -> Appearance
// (src/appearance.js, KAL-907 follow-up 2026-12-17: the three apps offer the
// same Light / Dark / Match system choices, dark until the user picks).
//
// Nightly first: the look is on only where the beta flag 'one-look' is on.
// Without the flag nothing here touches the page and Survey keeps the palette
// it had.
//
// index.html reads the saved look key before the first paint, so a reload
// never flashes the old colours. Keep the key name here and there the same
// (tests/suiteLook.test.mjs checks).
import { FLAGS_CHANGED_EVENT, isFeatureOn } from './featureFlags.js';
import {
  THEME_COLORS, applyAppearance, currentTheme as appearanceTheme, installAppearance,
} from './appearance.js';

export const SUITE_LOOK_FLAG = 'one-look';
// The Appearance setting's key from before Survey went dark only
// (2026-11-24). Nothing reads it; it is cleared. The setting is back under the
// suite's shared key, kalvoe.appearance (src/appearance.js).
export const OLD_APPEARANCE_KEY = 'survey:appearance';
// '1' while the look is on, so index.html can set it before the app loads.
export const LOOK_CACHE_KEY = 'survey:look';
// The browser bar and the phone status strip in dark mode: the ground colour.
// The light one is THEME_COLORS.light (src/appearance.js).
export const THEME_COLOR = THEME_COLORS.dark;

function safeStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export function isSuiteLookOn(options) {
  return isFeatureOn(SUITE_LOOK_FLAG, options);
}

// The mode the page is in, 'light' or 'dark'. For the few things that can't
// read a colour name, such as another maker's widget that only takes "light"
// or "dark".
export function currentTheme(doc) {
  return appearanceTheme(doc);
}

// Put the look (or its absence) on the page, and the saved light / dark
// choice with it. Returns the mode while the look is on, or null when it is
// off. The light / dark choice applies either way, so the setting always
// does what it says.
export function applySuiteLook({
  doc = typeof document !== 'undefined' ? document : null,
  storage = safeStorage(),
  on = isSuiteLookOn({ storage }),
  matchMedia,
} = {}) {
  const root = doc?.documentElement;
  if (!root) return null;
  try { storage?.removeItem(OLD_APPEARANCE_KEY); } catch { /* blocked storage */ }
  const mode = applyAppearance({ doc, storage, ...(matchMedia ? { matchMedia } : {}) });
  if (!on) {
    root.removeAttribute('data-look');
    try { storage?.removeItem(LOOK_CACHE_KEY); } catch { /* blocked storage */ }
    return null;
  }
  root.setAttribute('data-look', 'suite');
  try { storage?.setItem(LOOK_CACHE_KEY, '1'); } catch { /* blocked storage */ }
  return mode;
}

// Called at load (src/main.jsx). The look follows the flag for the whole
// visit: a server answer that turns 'one-look' on or off (a stale saved
// "off" on a first load, a rollback) puts it on or takes it off at once,
// not on the next reload (Codex, PR 1994).
let followingFlags = false;
export function installSuiteLook({ target = globalThis } = {}) {
  if (!followingFlags && typeof target?.addEventListener === 'function') {
    followingFlags = true;
    target.addEventListener(FLAGS_CHANGED_EVENT, () => applySuiteLook());
    // Match system follows the device, and another tab's choice shows here.
    installAppearance({ target });
  }
  return applySuiteLook();
}
