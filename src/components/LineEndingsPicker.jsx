// Nightly 'line-endings': Drawboard's Endings control for the Line and Arrow
// tools. A Start | End switch over all ten heads, each shown once, in two even
// rows of five that fill the width (owner 2026-12-30, KAL-1064: a quick row
// above the full grid showed the first five twice). Each tile draws the head
// the page will draw (the same spec, Drawboard's sizes) and is named by the
// shared tooltip chip.
//
// It works on the one picked line when there is one (the change is an Undo
// step on that mark) and otherwise on the tool's own remembered ends.
import { useState } from 'react';
import { LINE_ENDING_GRID_ORDER, LINE_ENDING_NAMES } from './Callout/types.js';
import {
  LINE_ENDING_SET_DRAWBOARD,
  arrowheadShapePathD,
  buildArrowheadRenderSpec,
  lineEndingBodyInset,
} from '../utils/lineRenderHelpers.js';
import { parsePickedLineEnds, setLineEndingDefault, useLineEndingDefaults } from '../utils/lineEndingDefaults.js';
import { TRANSFORM_SELECTION_EVENT } from '../utils/transformSelectionEvent.js';
import { useSlidingChoice } from '../mobile/useSlidingChoice.js';
import MorphingSvg from './MorphingSvg.jsx';
import AnnotationDropdown from './AnnotationDropdown.jsx';
import './LineEndingsPicker.css';

/**
 * The ends the picker shows and what a pick does: the picked line's own heads
 * (api.selectedLineEnds) or the tool's remembered ones. Null when neither.
 */
export function useLineEndingsControl(api, tool) {
  const defaults = useLineEndingDefaults(tool);
  const picked = parsePickedLineEnds(api?.selectedLineEnds);
  // An app that keeps the ends itself (Walkthru, mobile/ToolDrawer.jsx).
  if (api?.host) return api.host.endings || null;
  if (picked) {
    return {
      start: picked.start,
      end: picked.end,
      pick: (side, style) => {
        // Several marks: every picked line takes the head, in one Undo step.
        if (typeof api?.setGroupLineEnding === 'function') { api.setGroupLineEnding(side, style); return; }
        window.dispatchEvent(new CustomEvent(TRANSFORM_SELECTION_EVENT, {
          detail: { pageNumber: picked.pageNumber, op: 'ending', side, style },
        }));
        // The mark just drawn stays picked while its tool is armed; the pick
        // is then the tool's setting too, as the other style controls do.
        if (api?.activeTool === tool) setLineEndingDefault(tool, side, style);
      },
    };
  }
  if (!defaults) return null;
  return { start: defaults.start, end: defaults.end, pick: (side, style) => setLineEndingDefault(tool, side, style) };
}

function headShapes(spec, color, keyPrefix, tip) {
  // Both ends share a name, so a head picked for the other end travels there.
  const name = { 'data-m': 'head', 'data-at': tip };
  return (spec.shapes || []).map((shape, i) => (shape.type === 'circle'
    ? <circle key={`${keyPrefix}${i}`} {...name} cx={shape.cx} cy={shape.cy} r={shape.r} fill={shape.fill === 'none' ? 'none' : color} stroke={shape.stroke === 'none' ? 'none' : color} strokeWidth={shape.strokeWidth} />
    : <path key={`${keyPrefix}${i}`} {...name} d={arrowheadShapePathD(shape)} fill={shape.fill === 'none' ? 'none' : color} stroke={shape.stroke === 'none' ? 'none' : color} strokeWidth={shape.strokeWidth} strokeLinejoin="miter" strokeLinecap="butt" strokeMiterlimit={4} />));
}

/** A short line with its two heads, drawn with Drawboard's sizes. */
export function LineEndsSample({ start = 'none', end = 'none', width = 32, height = 20, w = 1.4, color = 'currentColor', dash = null, cap = 'round', morph = false }) {
  const y = height / 2;
  // Slash crosses the endpoint by 3.59 stroke widths plus its round cap.
  const inset = style => style === 'slash' ? Math.ceil(4.1 * w) : 3;
  const left = inset(start);
  const right = width - inset(end);
  const geometry = LINE_ENDING_SET_DRAWBOARD;
  const startSpec = buildArrowheadRenderSpec(start, left, y, 180, color, w, { geometry });
  const endSpec = buildArrowheadRenderSpec(end, right, y, 0, color, w, { geometry });
  const box = { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': true, focusable: 'false' };
  const drawing = (
    <>
      <line
        data-m="line"
        x1={left + lineEndingBodyInset(start, w, geometry)} y1={y}
        x2={right - lineEndingBodyInset(end, w, geometry)} y2={y}
        stroke={color} strokeWidth={w} strokeLinecap={cap} strokeDasharray={dash || undefined}
      />
      {headShapes(startSpec, color, 's', `${left} ${y}`)}
      {headShapes(endSpec, color, 'e', `${right} ${y}`)}
    </>
  );
  return morph ? <MorphingSvg look={`${start}|${end}`} ms={200} {...box}>{drawing}</MorphingSvg> : <svg {...box}>{drawing}</svg>;
}

/** One tile's drawing: the head on the end being picked. */
export function LineEndingSample({ style, side = 'end', ...rest }) {
  return side === 'start' ? <LineEndsSample start={style} {...rest} /> : <LineEndsSample end={style} {...rest} />;
}

/**
 * The toolbar's Endings pill (desktop): draws the line with both heads and
 * opens the picker. Its own component so the picker's hook has a home.
 */
export function LineEndingsMenu({ api, tool, tip, compact = false }) {
  const [open, setOpen] = useState(false);
  const control = useLineEndingsControl(api, tool);
  if (!control) return null;
  return (
    <AnnotationDropdown
      compact={compact}
      open={open}
      onOpenChange={setOpen}
      label="Endings"
      value={`${control.start}|${control.end}`}
      triggerContent="Ends"
      dataMarker="data-line-endings-menu"
      preview={<LineEndsSample start={control.start} end={control.end} width={22} height={14} w={1} />}
      width="var(--chrome-field-w-arrowhead)"
      contentClassName="line-endings-popover"
    >
      <LineEndingsPicker control={control} tip={tip} />
    </AnnotationDropdown>
  );
}

// `side` fixes the end being picked (a callout has one head): no switch then.
export default function LineEndingsPicker({ control, tip, compact = false, title = 'Endings', side: onlySide = null }) {
  const [pickedSide, setSide] = useState('end');
  const side = onlySide || pickedSide;
  const current = side === 'start' ? control?.start : control?.end;
  const grid = useSlidingChoice(current, '.is-current');
  const ends = useSlidingChoice(side, '.is-current');
  if (!control) return null;
  // Lines that do not share a head ('mixed') show none pressed.
  const tile = (style) => {
    const name = LINE_ENDING_NAMES[style] || style;
    const pressed = style === current;
    return (
      <button
        key={style}
        type="button"
        className={`line-endings__tile${pressed ? ' is-current' : ''}`}
        aria-label={name}
        aria-pressed={pressed}
        data-line-ending={style}
        {...(tip ? tip(name, 'below') : {})}
        onClick={() => control.pick(side, style)}
      >
        <LineEndingSample style={style} side={side} morph />
      </button>
    );
  };
  return (
    <div className={`line-endings${compact ? ' line-endings--compact' : ''}`} data-line-endings="true">
      <div className="line-endings__head">
        <span className="line-endings__title">{title}</span>
        {!onlySide && <div ref={ends} className="line-endings__switch" role="group" aria-label="Which end">
          {['start', 'end'].map((value) => (
            <button
              key={value}
              type="button"
              className={`line-endings__side${side === value ? ' is-current' : ''}`}
              aria-pressed={side === value}
              data-line-ending-side={value}
              onClick={() => setSide(value)}
            >
              {value === 'start' ? 'Start' : 'End'}
            </button>
          ))}
        </div>}
      </div>
      <div ref={grid} className="line-endings__grid" role="group" aria-label={onlySide ? title : side === 'start' ? 'Start ending' : 'End ending'}>
        {LINE_ENDING_GRID_ORDER.map(tile)}
      </div>
    </div>
  );
}

/** The picker with its own control, for the phone sheet and the panel. */
export function LineEndingsPanel({ api, tool, tip, compact = false }) {
  const control = useLineEndingsControl(api, tool);
  return <LineEndingsPicker control={control} tip={tip} compact={compact} />;
}
