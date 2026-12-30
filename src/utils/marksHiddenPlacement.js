// Where the desktop "Marks hidden" notice stands (#1969). Kept apart from
// the component so node tests can load it.
export const MARKS_HIDDEN_PHONE_QUERY = 'screen and (max-device-width: 599px) and (pointer: coarse), screen and (max-device-height: 599px) and (pointer: coarse), screen and (max-device-width: 599px) and (hover: none), screen and (max-device-height: 599px) and (hover: none), screen and (max-device-width: 599px) and (any-pointer: coarse) and (max-device-aspect-ratio: 5/9), screen and (max-device-height: 599px) and (any-pointer: coarse) and (min-device-aspect-ratio: 9/5)';
export const MARKS_HIDDEN_BOTTOM_CHROME = ['.sheet-set-bar:not(.is-phone)', '.pinned-dock-shell.is-bottom'];
const BASE_BOTTOM = 24;
const GAP = 8;

// Distance from the window's bottom edge the chip needs, or null for the CSS
// default. `rects` are the visible bottom bars' boxes.
export function marksHiddenChipBottom(rects, innerHeight) {
  let top = innerHeight;
  for (const rect of rects) {
    if (!rect || rect.height <= 0 || rect.width <= 0) continue;
    if (rect.bottom > innerHeight + 2 || rect.top <= innerHeight / 2) continue;
    top = Math.min(top, rect.top);
  }
  if (top >= innerHeight) return null;
  return Math.max(BASE_BOTTOM, Math.round(innerHeight - top) + GAP);
}

