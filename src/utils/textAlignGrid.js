/**
 * textAlignGrid.js — the one text alignment control (KAL-1024).
 *
 * Where the words sit in their box is ONE choice of nine spots, not two rows
 * of three icons: a button that draws the nine spots with the current one lit,
 * and a card with the same nine to pick from. Survey holds this file;
 * Walkthru and Plot carry it byte for byte, so it imports nothing.
 *
 * A box that hugs its words has nowhere to move them up or down. The two rows
 * that would do nothing are then dimmed (rowIsLive), so a pick never looks
 * broken.
 */

export const TEXT_ALIGN_COLUMNS = Object.freeze(['left', 'center', 'right']);
export const TEXT_ALIGN_ROWS = Object.freeze(['top', 'middle', 'bottom']);

/** Said by the dimmed rows of a box that hugs its words. */
export const TEXT_ALIGN_NO_ROOM_HINT = 'Make the box taller to move text up or down';

const COLUMN_WORDS = { left: 'left', center: 'center', right: 'right' };
const ROW_WORDS = { top: 'Top', middle: 'Middle', bottom: 'Bottom' };

export const textAlignColumn = (value) => (TEXT_ALIGN_COLUMNS.includes(value) ? value : 'left');
export const textAlignRow = (value, fallback = 'top') => (TEXT_ALIGN_ROWS.includes(value) ? value : fallback);

/** "Top left", "Middle center", "Bottom right". */
export function textAlignLabel(textAlign, verticalAlign) {
  return `${ROW_WORDS[textAlignRow(verticalAlign)]} ${COLUMN_WORDS[textAlignColumn(textAlign)]}`;
}

/** The button's name: "Text alignment, top left", or "..., mixed". */
export function textAlignButtonLabel(textAlign, verticalAlign, mixed = false) {
  return `Text alignment, ${mixed ? 'mixed' : textAlignLabel(textAlign, verticalAlign).toLowerCase()}`;
}

/** The nine spots, in reading order. */
export const TEXT_ALIGN_CELLS = Object.freeze(TEXT_ALIGN_ROWS.flatMap((verticalAlign) => (
  TEXT_ALIGN_COLUMNS.map((textAlign) => Object.freeze({
    textAlign,
    verticalAlign,
    label: textAlignLabel(textAlign, verticalAlign),
  }))
)));

export const textAlignCellIndex = (textAlign, verticalAlign) => (
  TEXT_ALIGN_ROWS.indexOf(textAlignRow(verticalAlign)) * 3
  + TEXT_ALIGN_COLUMNS.indexOf(textAlignColumn(textAlign))
);

/** Can this row be picked? The row in force always can (its left / right). */
export const textAlignRowIsLive = (row, { verticalAlign, canMoveUpDown = true }) => (
  canMoveUpDown || row === textAlignRow(verticalAlign)
);

/**
 * The spot an arrow, Home or End key moves to from `index`, or null for any
 * other key. It stops at the card's edges and steps over dimmed rows.
 */
export function textAlignKeyMove(key, index, isLive = () => true) {
  const row = Math.floor(index / 3);
  const column = index % 3;
  if (key === 'ArrowLeft') return row * 3 + Math.max(0, column - 1);
  if (key === 'ArrowRight') return row * 3 + Math.min(2, column + 1);
  if (key === 'Home') return row * 3;
  if (key === 'End') return row * 3 + 2;
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return null;
  const step = key === 'ArrowUp' ? -1 : 1;
  for (let next = row + step; next >= 0 && next <= 2; next += step) {
    if (isLive(TEXT_ALIGN_ROWS[next])) return next * 3 + column;
  }
  return index;
}

/**
 * Is there spare height to move the words in? `outerHeight` is the box, `pad`
 * its top (and bottom) inset, `textHeight` the words' own height, all in page
 * units. Under two units a move could not be seen.
 */
export const TEXT_ALIGN_ROOM_MIN = 2;
export function hasTextAlignRoom({ outerHeight, textHeight, pad = 0 }) {
  const room = Number(outerHeight) - 2 * Number(pad) - Number(textHeight);
  return Number.isFinite(room) ? room > TEXT_ALIGN_ROOM_MIN : true;
}

/** The button's drawing: dot centers on a 16 x 16 square. */
export const TEXT_ALIGN_GLYPH_SIZE = 16;
export const TEXT_ALIGN_GLYPH_STOPS = Object.freeze([3, 8, 13]);
