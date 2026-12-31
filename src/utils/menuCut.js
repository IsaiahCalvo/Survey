// A menu too tall for the screen scrolls, and a finger sees no scrollbar. When
// its bottom edge lands between two rows it looks whole, and its last row (often
// Delete) is never found. So the edge is set to run through the middle of a row:
// half a row says there is more below (KAL-1076).
const ROWS = '[role^="menuitem"], [role="option"]';

/** The height that ends the menu mid-row, at most `room`; null when it all fits. */
export function menuCutHeight(menu, room = menu.clientHeight) {
  if (menu.scrollHeight <= room + 1) return null;
  let cut = null;
  for (const row of menu.querySelectorAll(ROWS)) {
    const middle = row.offsetTop + row.offsetHeight / 2;
    if (middle > room) break;
    cut = middle;
  }
  return cut === null ? null : Math.round(cut);
}
