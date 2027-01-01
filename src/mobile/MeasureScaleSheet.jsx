/* The phone's Page scale drawer (KAL-1064). Every value and its rules are
   MeasureScaleDialog's, the computer's card. Scale and Units are the two tabs
   on the title's line. A scale of your own takes the drawer's place until Done;
   for one measurement (Add scale, Edit scale) or a line you drew, it is the
   Scale tab itself. */
import { useState } from 'react';
import Icon from '../Icons';
import {
  CUSTOM_SCALE_TITLE_MAX,
  DECIMAL_PRECISIONS,
  FRACTION_PRECISIONS,
  MEASURE_DISPLAYS,
  PAPER_UNITS,
  isFractionalDisplay,
} from '../utils/measure/measureFormat.js';
import { MEASURE_PRESETS, MEASURE_UNITS } from '../utils/measure/measureScale.js';
import PhoneSheet from './PhoneSheet.jsx';
import { SheetRow, SheetSection, SheetSegmented } from './MobileToolSheetControls.jsx';
import { SheetActions, SheetButton, SheetCells, SheetInput, SheetProblem, SheetSay, SheetSwitch, SheetTakeover } from './SheetForm.jsx';
import './MeasureScaleSheet.css';

const TABS = [{ value: 'scale', label: 'Scale' }, { value: 'units', label: 'Units' }];
// Short on the cell, whole for a screen reader.
const SHORT_UNITS = { infrac: 'in ½', ftin: 'ft-in' };
const UNITS = MEASURE_DISPLAYS.map((d) => ({ value: d.id, label: SHORT_UNITS[d.id] || d.id, ariaLabel: d.label }));
const LINE_UNITS = Object.keys(MEASURE_UNITS).map((u) => ({ value: u, label: MEASURE_UNITS[u].label, props: { 'data-measure-unit-option': u } }));

// The same size told another way (40 ft, drawn, and 1" = 5'-1 15/16") is no change.
const sizeOf = (scale) => scale.ptPerUnit / MEASURE_UNITS[scale.unit].inches;
const sameSize = (a, b) => Math.abs(sizeOf(a) / sizeOf(b) - 1) < 0.002;

/** A scale of your own: so much on paper is so much on site. */
function CustomScale({ custom }) {
  return (
    <div className="scale-sheet__fields">
      <SheetRow label="On paper">
        <div className="scale-sheet__pair">
          <SheetInput inputMode="decimal" aria-label="Drawing measurement" data-measure-custom-paper="true" value={custom.paper} onChange={(e) => custom.setPaper(e.target.value)} />
          <SheetSegmented ariaLabel="Drawing unit" value={custom.paperUnit} options={PAPER_UNITS.map((u) => ({ value: u, label: u }))} onChange={custom.setPaperUnit} />
        </div>
      </SheetRow>
      <SheetRow label="On site">
        <SheetInput
          unit={custom.realUnit}
          inputMode={custom.fractional ? 'text' : 'decimal'}
          aria-label="Real distance"
          data-measure-custom-real="true"
          placeholder={custom.fractional ? `8' 6"` : '10'}
          value={custom.real}
          onChange={(e) => custom.setReal(e.target.value)}
        />
      </SheetRow>
      <SheetRow label="Name">
        <SheetInput
          aria-label="Name"
          data-measure-custom-title="true"
          maxLength={CUSTOM_SCALE_TITLE_MAX}
          placeholder={custom.titleHint || 'Scale name'}
          value={custom.title}
          onChange={(e) => custom.setTitle(e.target.value)}
        />
      </SheetRow>
    </div>
  );
}

function SavedScales({ custom }) {
  if (!custom.saved.length) return null;
  return (
    <SheetSection label="Your scales">
      <div className="scale-sheet__saved" role="radiogroup" aria-label="Custom scale" data-measure-custom-scales="true">
        {custom.saved.map((saved, i) => (
          <div key={`${saved.label}-${i}`} data-on={custom.savedIndex === i ? '' : undefined}>
            <button type="button" role="radio" aria-checked={custom.savedIndex === i} data-measure-custom-scale={i} onClick={() => custom.pickSaved(saved)}>{saved.label}</button>
            <button type="button" aria-label={`Remove ${saved.label}`} data-measure-custom-scale-remove={i} onClick={() => custom.removeSaved(i)}>
              <Icon name="close" size={12} color="currentColor" />
            </button>
          </div>
        ))}
      </div>
    </SheetSection>
  );
}

export default function MeasureScaleSheet({
  markMode, pageNumber, pageCount, currentScale, scale, hint, plusOn, line, preset, custom, units, reach, onCalibrate, onSubmit, onCancel,
}) {
  const [tab, setTab] = useState('scale');
  const [making, setMaking] = useState(false);
  const doneMaking = () => { setMaking(false); if (!scale) custom.turnOff(); };
  const title = markMode === 'edit' ? 'Edit scale' : markMode ? 'Add scale' : 'Page scale';
  const own = Boolean(markMode); // the scale typed here is the drawer's whole job
  // A recent scale that is already a cell below, or one of your own, is not told twice.
  const recent = preset.recent
    .map((r, i) => ({ ...r, i }))
    .filter((r) => !MEASURE_PRESETS.some((p) => p.label === r.label) && !custom.saved.some((s) => s.label === r.label))
    .slice(0, 3);
  const cells = [
    ...MEASURE_PRESETS.map((p) => ({ value: p.id, label: p.label, props: { 'data-measure-preset-option': p.id } })),
    ...(plusOn ? [{ value: 'custom', label: 'Custom', props: { 'data-measure-scale-kind-option': 'custom' } }] : []),
  ];
  const chosen = custom.on ? 'custom' : preset.recentPick != null ? null : preset.id;
  const steps = (isFractionalDisplay(units.display) ? FRACTION_PRECISIONS : DECIMAL_PRECISIONS)
    .map((p) => ({ value: p.value, label: p.label }));
  let words;
  if (own) words = 'For this measurement. It stays under Your scales.';
  else if (line) words = `How long is the line you drew? It is ${line.paper}.`;
  else if (currentScale && scale && !sameSize(currentScale, scale)) words = `Page ${pageNumber} goes from ${currentScale.label} to ${scale.label}`;
  else if (currentScale) words = `Page ${pageNumber} is at ${currentScale.label}`;
  else words = `Page ${pageNumber} has no scale yet.`;
  const typing = own || line;
  return (
    <PhoneSheet
      open
      onClose={onCancel}
      title={title}
      label={own ? title : 'Set page scale'}
      className="scale-sheet"
      data-measure-scale-dialog="true"
      headerEnd={plusOn ? <SheetSegmented kind="tab" ariaLabel="Page scale" value={tab} options={TABS} onChange={setTab} /> : null}
    >
      <form className="sheet-form" onSubmit={(event) => { event.preventDefault(); if (scale) onSubmit(event); }}>
        <div className="scale-sheet__tabs">
          <div inert={tab !== 'scale'} data-on={tab === 'scale' ? '' : undefined}>
            <SheetSay key={words}>{words}</SheetSay>
            {line && (
              <SheetSection>
                <SheetRow label="Length">
                  <SheetInput
                    unit={MEASURE_UNITS[line.unit].label}
                    data-autofocus=""
                    aria-label="Real length of the line you drew"
                    aria-invalid={Boolean(hint)}
                    data-measure-real-length="true"
                    placeholder={line.unit === 'ft' ? `20' 6"` : '0'}
                    value={line.real}
                    onChange={(e) => line.setReal(e.target.value)}
                  />
                </SheetRow>
                <SheetProblem>{hint}</SheetProblem>
                <div className="scale-sheet__gap" />
                <SheetCells ariaLabel="Unit" across={6} value={line.unit} options={LINE_UNITS} onPick={line.setUnit} />
              </SheetSection>
            )}
            {own && <SheetSection><CustomScale custom={custom} /><SheetProblem>{hint}</SheetProblem></SheetSection>}
            {!typing && (
              <>
                <SheetSection>
                  <SheetCells
                    ariaLabel="Scale"
                    data-measure-preset="true"
                    across={4}
                    value={chosen}
                    options={cells}
                    onPick={(id) => {
                      if (id === 'custom') { custom.turnOn(); setMaking(true); } else preset.pick(id);
                    }}
                  />
                </SheetSection>
                {recent.length > 0 && (
                  <SheetSection className="scale-sheet__recent">
                    <SheetRow label="Recent">
                      <SheetCells
                        ariaLabel="Recent scale"
                        data-measure-recent="true"
                        across={recent.length}
                        value={custom.on ? null : preset.recentPick}
                        options={recent.map((r) => ({ value: r.i, label: r.label, props: { 'data-measure-recent-option': r.i } }))}
                        onPick={preset.pickRecent}
                      />
                    </SheetRow>
                  </SheetSection>
                )}
                <button type="button" className="scale-sheet__draw" data-measure-start-calibrate="true" onClick={onCalibrate}>
                  <Icon name="ruler" size={18} color="currentColor" />
                  <span>Draw a line you know the length of</span>
                  <Icon name="chevronRight" size={16} color="currentColor" />
                </button>
              </>
            )}
          </div>
          {plusOn && (
            <div inert={tab !== 'units'} data-on={tab === 'units' ? '' : undefined}>
              <SheetSay>How measurements read.</SheetSay>
              <SheetSection>
                <SheetCells ariaLabel="Units" data-measure-display="true" across={5} value={units.display} options={UNITS} onPick={units.setDisplay} />
              </SheetSection>
              <SheetSection>
                <SheetRow label="Round to">
                  <SheetSegmented ariaLabel="Precision" value={units.precision} options={steps} onChange={units.setPrecision} />
                </SheetRow>
                {!own && (
                  <>
                    <SheetSwitch checked={reach.resetOwn} onChange={reach.setResetOwn} data-measure-apply-existing="true">Change measurements on their own scale too</SheetSwitch>
                    <SheetSwitch checked={reach.setDefault} onChange={reach.setSetDefault} data-measure-set-default="true">Start new drawings at this scale</SheetSwitch>
                  </>
                )}
              </SheetSection>
            </div>
          )}
        </div>
        {pageCount > 1 && !own && (
          <SheetRow label="Apply to">
            <SheetSegmented
              ariaLabel="Apply to"
              value={reach.allPages ? 'all' : 'page'}
              options={[{ value: 'page', label: 'This page' }, { value: 'all', label: `All ${pageCount} pages` }]}
              onChange={(next) => reach.setAllPages(next === 'all')}
            />
          </SheetRow>
        )}
        <SheetActions>
          <SheetButton kind="main" type="submit" data-measure-apply="true" disabled={!scale}>{markMode === 'edit' ? 'Save' : markMode ? 'Add' : 'Apply'}</SheetButton>
        </SheetActions>
      </form>
      <SheetTakeover open={making} onBack={doneMaking}>
        <div className="mobile-sheet-picker">
          <header className="mobile-sheet-picker__header">
            <strong>Custom scale</strong>
            <button type="button" onClick={doneMaking}>Done</button>
          </header>
          <div className="sheet-form scale-sheet__own" data-measure-custom-row="true">
            <CustomScale custom={custom} />
            <SheetProblem>{hint}</SheetProblem>
            <SavedScales custom={custom} />
          </div>
        </div>
      </SheetTakeover>
    </PhoneSheet>
  );
}
