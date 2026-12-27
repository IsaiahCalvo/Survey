import { useEffect, useRef } from 'react';
import {
  TEXT_ALIGN_CELLS,
  TEXT_ALIGN_GLYPH_SIZE,
  TEXT_ALIGN_GLYPH_STOPS,
  TEXT_ALIGN_NO_ROOM_HINT,
  textAlignCellIndex,
  textAlignKeyMove,
  textAlignRowIsLive,
} from '../utils/textAlignGrid.js';
import './TextAlignGrid.css';

/** The button's drawing: nine spots, the current one lit (none when mixed). */
export function TextAlignGlyph({ textAlign, verticalAlign, mixed = false, size = TEXT_ALIGN_GLYPH_SIZE }) {
  const current = mixed ? -1 : textAlignCellIndex(textAlign, verticalAlign);
  return (
    <svg
      className="text-align-glyph"
      width={size}
      height={size}
      viewBox={`0 0 ${TEXT_ALIGN_GLYPH_SIZE} ${TEXT_ALIGN_GLYPH_SIZE}`}
      aria-hidden="true"
      focusable="false"
    >
      {TEXT_ALIGN_CELLS.map((cell, index) => (
        <circle
          key={cell.label}
          className={`text-align-glyph__dot${index === current ? ' is-current' : ''}`}
          cx={TEXT_ALIGN_GLYPH_STOPS[index % 3]}
          cy={TEXT_ALIGN_GLYPH_STOPS[Math.floor(index / 3)]}
          r="2"
        />
      ))}
    </svg>
  );
}

/**
 * The card's nine spots. One press sets left / right and up / down together
 * (`onPick({ textAlign, verticalAlign })`), so it is one undo step.
 * `canMoveUpDown` false (a box that hugs its words) dims the two rows that
 * would do nothing. `tip(label, side)` gives the app's own tooltip.
 * `focusOnOpen` puts the keyboard on the current spot.
 */
export default function TextAlignGrid({
  textAlign,
  verticalAlign,
  mixed = false,
  canMoveUpDown = true,
  onPick,
  tip = () => ({}),
  focusOnOpen = false,
}) {
  const gridRef = useRef(null);
  const current = textAlignCellIndex(textAlign, verticalAlign);
  const isLive = (row) => textAlignRowIsLive(row, { verticalAlign, canMoveUpDown });
  const isLiveRef = useRef(isLive);
  isLiveRef.current = isLive;

  useEffect(() => {
    if (focusOnOpen) gridRef.current?.children[current]?.focus({ preventScroll: true });
  // Only as the card opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Heard on the document first: the page behind nudges the picked mark on an
  // arrow key.
  useEffect(() => {
    const onKeyDown = (event) => {
      const cells = Array.from(gridRef.current?.children || []);
      const at = cells.indexOf(event.target);
      if (at < 0) return;
      const next = textAlignKeyMove(event.key, at, (row) => isLiveRef.current(row));
      if (next == null) return;
      event.preventDefault();
      event.stopPropagation();
      cells[next]?.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    <div ref={gridRef} className="text-align-grid" role="menu" aria-label="Text alignment" data-text-align-grid="">
      {TEXT_ALIGN_CELLS.map((cell, index) => {
        const live = isLive(cell.verticalAlign);
        return (
          <button
            key={cell.label}
            type="button"
            role="menuitemradio"
            className="text-align-grid__cell"
            aria-label={cell.label}
            aria-checked={!mixed && index === current}
            aria-disabled={live ? undefined : 'true'}
            tabIndex={index === current ? 0 : -1}
            data-text-align-cell={`${cell.verticalAlign}-${cell.textAlign}`}
            {...tip(live ? cell.label : TEXT_ALIGN_NO_ROOM_HINT, 'below')}
            onClick={() => {
              if (live) onPick?.({ textAlign: cell.textAlign, verticalAlign: cell.verticalAlign });
            }}
          >
            <span className="text-align-grid__dot" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
