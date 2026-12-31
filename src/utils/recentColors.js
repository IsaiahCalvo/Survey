/**
 * Recent colours for the shared CompactColorPicker (Drawboard gap #7).
 *
 * The last few colours the user picked, newest first, kept per device in
 * localStorage. Storage can be missing or throw (private windows, blocked site
 * data, node tests), so every access is wrapped and the picker simply shows no
 * recent row when nothing can be read.
 */
export const RECENT_COLORS_KEY = 'survey.recentColors.v1';
export const RECENT_COLORS_MAX = 8;

const HEX_RE = /^#?([0-9a-fA-F]{6})$/;

/** '#abc123' / 'ABC123' -> '#ABC123'; anything else (transparent, rgba) -> null. */
export const normaliseRecentColor = (value) => {
    const m = HEX_RE.exec(String(value ?? '').trim());
    return m ? `#${m[1].toUpperCase()}` : null;
};

// What a hex box holds after typing or pasting: the hex digits alone, six at
// most, so a pasted "#112299" is the colour and not "##112299".
export const hexDigits = (text) => String(text ?? '').replace(/[^0-9a-f]/gi, '').slice(0, 6);

/** Pure: put `color` at the front, drop its older copy, cap the list. */
export const pushRecentColor = (list, color, max = RECENT_COLORS_MAX) => {
    const hex = normaliseRecentColor(color);
    const clean = (Array.isArray(list) ? list : []).map(normaliseRecentColor).filter(Boolean);
    if (!hex) return clean.slice(0, max);
    return [hex, ...clean.filter((c) => c !== hex)].slice(0, max);
};

const defaultStorage = () => {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
};

export const loadRecentColors = (storage = defaultStorage()) => {
    try {
        const raw = storage?.getItem(RECENT_COLORS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return pushRecentColor(parsed, null);
    } catch {
        return [];
    }
};

// Every row that shows the recent colours reads this one list, so a colour
// picked in one drawer is in all of them at once.
let shown = null;
const listeners = new Set();
const show = (list) => {
    shown = list;
    listeners.forEach((tell) => tell());
};

/** For useSyncExternalStore: the list as it stands, the same array until it changes. */
export const recentColorsNow = () => {
    if (!shown) shown = loadRecentColors();
    return shown;
};
export const watchRecentColors = (tell) => {
    listeners.add(tell);
    return () => { listeners.delete(tell); };
};

/**
 * Records a colour and returns the new list (still returned if saving fails).
 * `instead` is a colour to take out for it: trying five shades in one visit to
 * the picker keeps the one you settled on, not all five.
 */
export const rememberRecentColor = (color, storage = defaultStorage(), { instead = null } = {}) => {
    const dropped = normaliseRecentColor(instead);
    const before = loadRecentColors(storage).filter((c) => c !== dropped);
    const next = pushRecentColor(before, color);
    try { storage?.setItem(RECENT_COLORS_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    show(next);
    return next;
};
