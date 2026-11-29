// Nightly 'suite-match' (owner 2026-11-29): the calmer View card.
//
// Owner: "at the very bottom there's five options, they don't seem
// horizontally distributed evenly because i guess it's like the amount of
// text ... it looks crowded, i don't know if we can simplify it a little
// more." With the flag the view buttons on the card's foot are five equal
// cells, each an icon over one short word; the full name stays the button's
// tooltip and accessible name. Walkthru's View card copies the same layout
// (apps/web/src/components/viewer/view-card.tsx there).
//
// Pure, so tests can check the words (tests/viewCardCalm.test.mjs). The
// layout itself is CSS: ViewStripMenu.css, `.view-drawer[data-calm='true']`.

/** The calm card's one-word labels, by the button's full name. */
export const VIEW_TOGGLE_SHORT_WORDS = Object.freeze({
  Paper: 'Paper',
  'Thin lines': 'Lines',
  'Page grid': 'Grid',
  'Dark pages': 'Dark',
  'Hide marks': 'Hide',
  // Not on the card today (the drawer leaves them out); named so a later
  // return keeps to one word.
  Snapping: 'Snap',
  'On the page': 'Pins',
});

/** The calm grid always has this many equal columns, so a cell is the same
 * size whichever Nightly buttons are shown. */
export const VIEW_TOGGLE_COLUMNS = 5;

/** The word under a view button's icon: one short word when calm. */
export function viewToggleWord(word, calm = false) {
  if (!calm) return word;
  return VIEW_TOGGLE_SHORT_WORDS[word] || word;
}
