// The Hold to shape switch. It has its own file so the menus that show it, which
// load with the app, don't bring the shape reader along (holdToShape.js).

export const HOLD_TO_SHAPE_KEY = 'survey:hold-to-shape';

function readHoldToShapePreference() {
  try { return globalThis.localStorage?.getItem(HOLD_TO_SHAPE_KEY) !== 'false'; } catch { return true; }
}

export function setHoldToShapeEnabled(enabled) {
  try { globalThis.localStorage?.setItem(HOLD_TO_SHAPE_KEY, String(enabled)); } catch { /* keep the session preference */ }
  sessionPreference = enabled;
}

let sessionPreference = readHoldToShapePreference();
export function isHoldToShapeEnabled() {
  return sessionPreference;
}
