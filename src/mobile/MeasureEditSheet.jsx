/* The phone's drawer for one picked measurement (KAL-1064): its label, what its
   caption shows, its scale and how the caption looks. Every value and its rules
   are MeasureEditPopover's, the computer's card. Each change is on the page at
   once, so the drawer has no button that finishes it. */
import { useState } from 'react';
import Icon from '../Icons';
import PhoneSheet from './PhoneSheet.jsx';
import { SheetPlainSwatches, SheetRow, SheetSection, SheetSegmented } from './MobileToolSheetControls.jsx';
import { SheetActions, SheetButton, SheetCells, SheetInput, SheetTakeover } from './SheetForm.jsx';
import SheetColorPicker from './SheetColorPicker.jsx';
import { CaptionSample } from './FormSamples.jsx';
import './MeasureEditSheet.css';

const SECTIONS = [{ value: 'text', label: 'Text', ariaLabel: 'Caption color' }, { value: 'bg', label: 'Background', ariaLabel: 'Caption background' }];
const percent = (value) => `${Math.round(value * 100)}%`;

/** Which readings the caption shows: any number of them, so each is a switch. */
function CaptionLines({ lines }) {
  const many = lines.length > 3;
  return (
    <SheetRow label="Show" className={many ? 'is-tall' : ''}>
      <div className={`mobile-tool-sheet__seg${many ? ' is-grid-3' : ''}`} role="group" aria-label="Show in caption">
        {lines.map((line) => (
          <button
            key={line.id}
            type="button"
            aria-pressed={line.on}
            className={line.on ? 'is-active' : ''}
            disabled={line.disabled}
            data-measure-edit-field={line.id}
            onClick={line.toggle}
          >
            <span>{line.name}</span>
          </button>
        ))}
      </div>
    </SheetRow>
  );
}

/** Every scale at once, in the drawer's own place until Done. */
function ScaleList({ scale, onDone }) {
  // Its own drawer takes over from here, and comes back to the measurement.
  const leaveFor = (go) => () => { onDone(); go(); };
  const pick = (value) => { scale.pick(value); onDone(); };
  const [page, ...rest] = scale.options;
  return (
    <div className="mobile-sheet-picker" data-measure-edit-scales="true">
      <header className="mobile-sheet-picker__header">
        <strong>Scale</strong>
        <button type="button" onClick={onDone}>Done</button>
      </header>
      <div className="measure-sheet__scales">
        <SheetCells ariaLabel="Page scale" across={1} value={scale.value} options={[page]} onPick={pick} />
        <SheetCells ariaLabel="Its own scale" across={3} value={scale.value} options={rest} onPick={pick} />
      </div>
      <SheetActions>
        {scale.edit && <SheetButton data-measure-edit-scale-edit="true" onClick={leaveFor(scale.edit)}>Edit scale</SheetButton>}
        <SheetButton data-measure-edit-scale-add="true" onClick={leaveFor(scale.add)}>Add scale</SheetButton>
      </SheetActions>
    </div>
  );
}

export default function MeasureEditSheet({ open, preview, stroke, label, depth, leader, lines, scale, segments, place, size, pt, look, onClose }) {
  const [listOpen, setListOpen] = useState(false);
  const [section, setSection] = useState('text');
  const [picking, setPicking] = useState(false);
  if (!open && picking) setPicking(false);
  const field = (input) => ({
    ref: input.ref,
    value: input.value,
    enterKeyHint: 'done',
    onChange: (event) => input.type(event.target.value),
    onBlur: () => input.commit(),
    onKeyDown: (event) => {
      input.keyDown(event);
      // The keyboard's Done key puts the keyboard away.
      if (event.key === 'Enter') event.currentTarget.blur();
    },
  });
  const onText = section === 'text';
  return (
    <PhoneSheet open={open} onClose={onClose} title="Measurement" className="measure-sheet" data-measure-edit-popover="true">
      <div className="sheet-form">
        <CaptionSample lines={preview} stroke={stroke} place={place?.value} pt={pt ? pt.saved : size.px} look={look} />
        <SheetSection>
          <SheetRow label="Label">
            <SheetInput {...field(label)} aria-label="Label" placeholder="Add a label" maxLength={label.max} data-measure-edit-label="" />
          </SheetRow>
          {depth && (
            <SheetRow label="Depth">
              <SheetInput className="is-short" {...field(depth)} unit={depth.unit} aria-label={`Depth (${depth.unit})`} inputMode="decimal" data-measure-edit-depth="" />
            </SheetRow>
          )}
          <CaptionLines lines={lines} />
          {scale && (
            <SheetRow label="Scale">
              <button
                type="button"
                className="mobile-sheet-counts__row is-well measure-sheet__scale"
                aria-haspopup="dialog"
                aria-label={`Scale: ${scale.name}. Change scale`}
                data-measure-edit-scale={scale.value}
                onClick={() => setListOpen(true)}
              >
                <strong>{scale.name}</strong>
                <Icon name="chevronRight" size={16} color="currentColor" />
              </button>
            </SheetRow>
          )}
        </SheetSection>
        <SheetSection>
          {segments && (
            <SheetRow label="Sides">
              <SheetSegmented ariaLabel="Segment captions" value={segments.value} options={segments.options} onChange={segments.pick} />
            </SheetRow>
          )}
          {place && (
            <SheetRow label="Caption">
              <SheetSegmented ariaLabel="Caption place" value={place.value} options={place.options} onChange={place.pick} />
            </SheetRow>
          )}
          {pt ? (
            <SheetRow label="Size">
              <div className="measure-sheet__pair">
                <SheetInput {...field(pt)} unit="pt" aria-label="Caption size (pt)" inputMode="decimal" data-measure-edit-caption-pt="" />
                <strong>Leader</strong>
                <SheetInput {...field(leader)} unit="pt" aria-label="Leader (pt)" inputMode="decimal" data-measure-edit-leader="" />
              </div>
            </SheetRow>
          ) : (
            <SheetRow label="Size">
              <SheetSegmented ariaLabel="Caption size" value={size.px} options={size.options} onChange={size.pick} />
            </SheetRow>
          )}
        </SheetSection>
        {look && (
          <SheetSection
            label="Color"
            aside={<SheetSegmented kind="tab" className="is-compact" ariaLabel="Caption color section" value={section} options={SECTIONS} onChange={setSection} />}
          >
            <div className="measure-sheet__colors" key={section}>
              {onText ? (
                <SheetPlainSwatches even ariaLabel="Caption color" value={look.color || 'auto'} colors={look.colors} onPick={look.pickColor} customLabel="Any caption color" onCustom={() => setPicking(true)} />
              ) : (
                <SheetPlainSwatches even ariaLabel="Caption background" value={look.bg || 'none'} colors={look.bgs} onPick={look.pickBg} customLabel="Any background color" onCustom={() => setPicking(true)} />
              )}
            </div>
            {/* See-through is the background's alone: with none, or on the
                words, the row dims and stays. */}
            <div className="sheet-dims" inert={onText || !look.bg}>
              <SheetRow label="Opacity">
                <SheetSegmented
                  ariaLabel="Background opacity"
                  value={look.bgOpacity}
                  options={look.bgOpacities.map((value) => ({ value, label: percent(value) }))}
                  onChange={look.pickBgOpacity}
                />
              </SheetRow>
            </div>
          </SheetSection>
        )}
      </div>
      {look && (
        <SheetTakeover open={picking} onBack={() => setPicking(false)}>
          <SheetColorPicker
            insideSelector=".mobile-tool-sheet"
            config={{
              title: onText ? 'Caption color' : 'Background',
              color: (onText ? look.color : look.bg) || (onText ? stroke : '#FFFFFF'),
              opacity: 1,
              showOpacity: false,
              firstPreset: 'none',
              onChange: (hex) => (onText ? look.pickColor(hex) : look.pickBg(hex)),
            }}
            onDone={() => setPicking(false)}
          />
        </SheetTakeover>
      )}
      {scale && <SheetTakeover open={listOpen} onBack={() => setListOpen(false)}><ScaleList scale={scale} onDone={() => setListOpen(false)} /></SheetTakeover>}
    </PhoneSheet>
  );
}
