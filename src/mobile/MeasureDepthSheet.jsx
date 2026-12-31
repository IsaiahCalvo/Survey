/* The phone's drawer for a Volume's depth and a Wall area's height (KAL-1064).
   Its state and its rules are MeasureDepthDialog's, the computer's card. */
import PhoneSheet from './PhoneSheet.jsx';
import { SheetRow, SheetSection } from './MobileToolSheetControls.jsx';
import { SheetActions, SheetButton, SheetInput, SheetProblem, SheetSay } from './SheetForm.jsx';
import { SheetPreview } from './ToolSheetSample.jsx';

const ARROW = {
  volume: { d: 'M70 34V82M65 34H75M65 82H75', x: 62, y: 63 },
  wallArea: { d: 'M42 34V78M37 34H47M37 78H47', x: 34, y: 60 },
};

export default function MeasureDepthSheet({ kind, title, value, onType, unit, scale, hint, ready, onUse, onClose }) {
  const wall = kind === 'wallArea';
  const arrow = ARROW[wall ? 'wallArea' : 'volume'];
  const label = wall ? 'Height' : 'Depth';
  const use = (event) => { event?.preventDefault(); if (ready) onUse(); };
  return (
    <PhoneSheet open onClose={onClose} title={title} label={`${title} ${label.toLowerCase()}`} data-measure-depth-dialog="true">
      <form className="sheet-form" onSubmit={use}>
        <SheetPreview kind="measure" measure={wall ? 'wall' : 'volume'}>
          <path d={arrow.d} fill="none" stroke="var(--text-1)" strokeWidth="1.5" />
          <text x={arrow.x} y={arrow.y} textAnchor="end" fill="var(--text-1)" fontFamily="var(--font-ui)" fontWeight="600" fontSize="13">
            {ready && value.trim().length <= 6 ? value.trim() : '?'}
          </text>
        </SheetPreview>
        <SheetSay>
          {wall ? 'Outline length × height' : 'Area × depth'}
          {scale ? ` · page scale ${scale.label}` : ' · no page scale yet'}
        </SheetSay>
        <SheetSection>
          <SheetRow label={label}>
            <SheetInput
              className="is-short"
              unit={unit}
              aria-label={`${wall ? 'Wall height' : 'Depth'} (${unit})`}
              data-measure-depth="true"
              // Not a number field: it turned 8,5 into 85 (KAL-975).
              inputMode="decimal"
              enterKeyHint="done"
              aria-invalid={Boolean(hint)}
              placeholder="0"
              value={value}
              onChange={(event) => onType(event.target.value)}
            />
          </SheetRow>
          <div data-measure-hint="true"><SheetProblem>{hint}</SheetProblem></div>
        </SheetSection>
        <SheetActions>
          <SheetButton kind="main" type="submit" data-measure-depth-apply="true" disabled={!ready}>Use</SheetButton>
        </SheetActions>
      </form>
    </PhoneSheet>
  );
}
