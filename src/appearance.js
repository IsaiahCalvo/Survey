// src/appearance.js - Settings -> General -> Appearance: Light, Dark or Match
// system (KAL-907 follow-up, owner 2026-12-17: the three suite apps offer the
// same theme choices).
//
// The shared rule for Survey, Walkthru and Plot (docs/suite/SUITE-RULES.md,
// "Light and dark"):
//   - the choice is saved on this device only, under `kalvoe.appearance`
//     ("light" | "dark" | "system"), never on the account;
//   - until the user picks, the app is dark;
//   - the mode sits on <html> as data-theme="light" or "dark", with
//     color-scheme to match, and every colour name reads it from there
//     (src/styles/tokens.css, html[data-theme="light"]);
//   - index.html sets it before the first paint, so a reload never flashes
//     the other mode (keep the key and the logic there the same; tests/
//     appearanceSetting.test.mjs checks);
//   - Match system follows the device's light / dark setting while the app
//     is open.

export const APPEARANCE_KEY = 'kalvoe.appearance';
export const APPEARANCE_CHOICES = Object.freeze(['light', 'dark', 'system']);
export const DEFAULT_APPEARANCE = 'dark';
// Fired on window when this tab changes the choice.
export const APPEARANCE_CHANGED_EVENT = 'kalvoe:appearance-changed';
// The ground colour of each mode: the browser bar, the phone status strip and
// the page behind the app before it draws (tokens.css --surface-0).
export const THEME_COLORS = Object.freeze({ dark: '#131315', light: '#f4f4f6' });

const DARK_QUERY = '(prefers-color-scheme: dark)';

function safeStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function safeMatchMedia() {
  return typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia.bind(globalThis) : null;
}

export function normalizeAppearance(value) {
  return APPEARANCE_CHOICES.includes(value) ? value : DEFAULT_APPEARANCE;
}

export function readAppearance(storage = safeStorage()) {
  try { return normalizeAppearance(storage?.getItem(APPEARANCE_KEY)); } catch { return DEFAULT_APPEARANCE; }
}

// The device's own mode. With no way to ask (an old webview), dark.
export function systemTheme(matchMedia = safeMatchMedia()) {
  try {
    const query = matchMedia?.(DARK_QUERY);
    if (!query || typeof query.matches !== 'boolean') return 'dark';
    return query.matches ? 'dark' : 'light';
  } catch { return 'dark'; }
}

// 'light' or 'dark' for a choice.
export function resolveTheme(appearance, matchMedia = safeMatchMedia()) {
  const choice = normalizeAppearance(appearance);
  return choice === 'system' ? systemTheme(matchMedia) : choice;
}

// Put a mode on the page. Returns the mode.
export function applyTheme(theme, doc = typeof document !== 'undefined' ? document : null) {
  const mode = theme === 'light' ? 'light' : 'dark';
  const root = doc?.documentElement;
  if (!root) return mode;
  root.setAttribute('data-theme', mode);
  if (root.style) root.style.colorScheme = mode;
  doc.querySelector?.('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[mode]);
  doc.querySelector?.('meta[name="color-scheme"]')?.setAttribute('content', mode);
  return mode;
}

// The mode the page is in now (for another maker's widget that only takes
// "light" or "dark", such as the Turnstile check).
export function currentTheme(doc = typeof document !== 'undefined' ? document : null) {
  const set = doc?.documentElement?.getAttribute?.('data-theme');
  if (set === 'light' || set === 'dark') return set;
  return resolveTheme(readAppearance());
}

// Apply the saved choice. Returns the mode.
export function applyAppearance({
  doc = typeof document !== 'undefined' ? document : null,
  storage = safeStorage(),
  matchMedia = safeMatchMedia(),
} = {}) {
  return applyTheme(resolveTheme(readAppearance(storage), matchMedia), doc);
}

// Save a choice and show it at once. Returns the saved choice.
export function writeAppearance(value, {
  doc = typeof document !== 'undefined' ? document : null,
  storage = safeStorage(),
  matchMedia = safeMatchMedia(),
  target = globalThis,
} = {}) {
  const choice = normalizeAppearance(value);
  try { storage?.setItem(APPEARANCE_KEY, choice); } catch { /* blocked storage: still applies for this visit */ }
  applyTheme(resolveTheme(choice, matchMedia), doc);
  try {
    if (typeof target?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      target.dispatchEvent(new CustomEvent(APPEARANCE_CHANGED_EVENT, { detail: { appearance: choice } }));
    }
  } catch { /* no events here */ }
  return choice;
}

// Follow the device (Match system) and other tabs (the storage event) for the
// whole visit. Safe to call more than once. Returns a function that stops it.
export function installAppearance({
  doc = typeof document !== 'undefined' ? document : null,
  storage = safeStorage(),
  matchMedia = safeMatchMedia(),
  target = globalThis,
} = {}) {
  const reapply = () => applyAppearance({ doc, storage, matchMedia });
  const stops = [];
  let query = null;
  try { query = matchMedia?.(DARK_QUERY) || null; } catch { query = null; }
  const onSystem = () => { if (readAppearance(storage) === 'system') reapply(); };
  if (query) {
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onSystem);
      stops.push(() => query.removeEventListener('change', onSystem));
    } else if (typeof query.addListener === 'function') {
      // Safari before 14.
      query.addListener(onSystem);
      stops.push(() => query.removeListener(onSystem));
    }
  }
  const onStorage = (event) => { if (!event || event.key === APPEARANCE_KEY || event.key === null) reapply(); };
  if (typeof target?.addEventListener === 'function') {
    target.addEventListener('storage', onStorage);
    stops.push(() => target.removeEventListener('storage', onStorage));
  }
  reapply();
  return () => { for (const stop of stops) stop(); };
}
