/* The phone's Signature drawer (KAL-1064): the saved signatures, and Add
   signature, which takes the drawer's place until it is saved or left. The
   saving is SignatureCard's, the computer's card. */
import { useRef, useState } from 'react';
import Icon from '../Icons';
import SignaturePad, { SIGNATURE_PAD_H, SIGNATURE_PAD_W } from '../signature/SignaturePad.jsx';
import {
  SIGNATURE_FONTS,
  SIGNATURE_INKS,
  SIGNATURE_SIZE,
  SIGNATURE_WIDTH,
  drawnSignature,
  fontCss,
  signatureFontReady,
  typedSignature,
} from '../signature/signaturePicture.js';
import { useBackLayer } from '../utils/backNavigation.js';
import PhoneSheet from './PhoneSheet.jsx';
import SheetColorPicker from './SheetColorPicker.jsx';
import { SheetPlainSwatches, SheetRow, SheetScaleSlider, SheetSection, SheetSegmented, SheetSizeField } from './MobileToolSheetControls.jsx';
import { SheetActions, SheetButton, SheetInput, SheetSay, SheetTakeover } from './SheetForm.jsx';
import './SignatureSheet.css';

const HOW = [{ value: 'draw', label: 'Draw' }, { value: 'type', label: 'Type' }];
const FONTS = SIGNATURE_FONTS.map((f) => ({ value: f.id, label: f.label }));

/** The line's width, or the lettering's size: a slider and a field. */
function SizeRow({ label, range, unit, value, onChange }) {
  const { stops, decimals } = range;
  return (
    <SheetRow label={label} className="is-marked">
      <SheetScaleSlider ariaLabel={label} stops={stops} decimals={decimals} value={value} unit={unit} onSlide={onChange} onRelease={onChange} />
      <SheetSizeField label={`${label} (${unit})`} value={value} min={stops[0]} max={stops[stops.length - 1]} decimals={decimals} unit={unit} onCommit={(next) => onChange(Number(next))} />
    </SheetRow>
  );
}

function AddSignature({ userName, onSave, onBack }) {
  const [how, setHow] = useState('draw');
  const [ink, setInk] = useState(SIGNATURE_INKS[0].hex);
  const [picking, setPicking] = useState(false);
  const [lineWidth, setLineWidth] = useState(SIGNATURE_WIDTH.start);
  const [size, setSize] = useState(SIGNATURE_SIZE.start);
  const [fontId, setFontId] = useState(SIGNATURE_FONTS[0].id);
  const [strokes, setStrokes] = useState([]);
  const [text, setText] = useState(userName);
  const [title, setTitle] = useState('');
  const drawing = how === 'draw';
  useBackLayer(picking, () => setPicking(false));
  const ready = drawing ? strokes.some((s) => s.length) : Boolean(text.trim());
  const saving = useRef(false);
  const save = async () => {
    if (!ready || saving.current) return;
    saving.current = true;
    if (!drawing) await signatureFontReady(fontId, text);
    saving.current = false;
    const picture = drawing
      ? drawnSignature(strokes, { width: SIGNATURE_PAD_W, height: SIGNATURE_PAD_H, ink, lineWidth })
      : typedSignature(text, { fontId, ink, size });
    // A typed one is called by its own name.
    if (picture) onSave({ title: (drawing ? title.trim() : text.trim()) || 'Signature', ...picture });
  };
  if (picking) {
    return (
      <SheetColorPicker
        insideSelector=".mobile-tool-sheet"
        config={{ title: 'Color', color: ink, opacity: 1, showOpacity: false, firstPreset: 'none', onChange: (hex) => setInk(hex) }}
        onDone={() => setPicking(false)}
      />
    );
  }
  return (
    <div className="sheet-form signature-add" data-signature-dialog="true">
      <header className="mobile-tool-sheet__header">
        <strong>Add signature</strong>
        <SheetSegmented kind="tab" ariaLabel="How to sign" value={how} options={HOW} onChange={setHow} />
      </header>
      <div className="signature-add__pad" key={how}>
        {drawing ? (
          <>
            <SignaturePad strokes={strokes} setStrokes={setStrokes} ink={ink} lineWidth={lineWidth} />
            <span className="signature-add__line" data-empty={strokes.length ? undefined : ''} aria-hidden="true">Sign here</span>
            <button type="button" className="signature-add__clear" disabled={!strokes.length} onClick={() => setStrokes([])}>Clear</button>
          </>
        ) : (
          // As big as it will be on the page, until the drawer is too small for it.
          <span className="signature-add__typed" style={{ font: fontCss(fontId, size), color: ink }} aria-hidden="true">{text.trim() || 'Your name'}</span>
        )}
      </div>
      <SheetSection>
        {/* Next to the lettering it sets: on a small phone the keyboard leaves room for these two. */}
        {drawing ? (
          <SheetRow key="title" label="Title">
            <SheetInput aria-label="Title" placeholder="Signature" maxLength={60} value={title} data-signature-title="true" enterKeyHint="done" onChange={(event) => setTitle(event.target.value)} />
          </SheetRow>
        ) : (
          <SheetRow key="name" label="Name">
            <SheetInput aria-label="Name" placeholder="Your name" maxLength={60} value={text} data-signature-name="true" enterKeyHint="done" onChange={(event) => setText(event.target.value)} />
          </SheetRow>
        )}
        <SheetRow label="Color">
          <SheetPlainSwatches
            ariaLabel="Ink"
            value={ink}
            colors={SIGNATURE_INKS.map((i) => ({ color: i.hex, label: i.label, props: { 'data-signature-choice': i.id } }))}
            onPick={setInk}
            onCustom={() => setPicking(true)}
          />
        </SheetRow>
        {drawing
          ? <SizeRow key="width" label="Width" range={SIGNATURE_WIDTH} unit="pt" value={lineWidth} onChange={setLineWidth} />
          : <SizeRow key="size" label="Size" range={SIGNATURE_SIZE} unit="pt" value={size} onChange={setSize} />}
        <SheetRow label="Style">
          <div className="sheet-dims" inert={drawing}>
            <SheetSegmented ariaLabel="Lettering" value={fontId} options={FONTS} onChange={setFontId} />
          </div>
        </SheetRow>
      </SheetSection>
      <SheetActions>
        <SheetButton onClick={onBack}>Back</SheetButton>
        <SheetButton kind="main" disabled={!ready} data-signature-save="" onClick={save}>Save</SheetButton>
      </SheetActions>
    </div>
  );
}

export default function SignatureSheet({ open, items, onPick, onRemove, onAdd, onClose, userName = '' }) {
  const [adding, setAdding] = useState(false);
  if (!open && adding) setAdding(false);
  return (
    <PhoneSheet open={open} onClose={onClose} title="Signature" className="signature-sheet" data-signature-card="">
      <div className="sheet-form">
        {items.length > 0 ? (
          <>
            <div className="signature-sheet__list" role="group" aria-label="Saved signatures">
              {items.map(({ row, item }) => (
                <div key={row.id} className="signature-sheet__tile">
                  <button type="button" aria-label={`Place ${row.title}`} data-signature-id={row.id} onClick={() => onPick(item)}>
                    <img src={row.src} alt="" draggable={false} />
                    <span>{row.title}</span>
                  </button>
                  <button type="button" className="signature-sheet__remove" aria-label={`Delete ${row.title}`} data-signature-remove={row.id} onClick={() => onRemove(row, item)}>
                    <Icon name="trash" size={16} color="currentColor" />
                  </button>
                </div>
              ))}
            </div>
            <SheetSay>Tap one to put it on the page.</SheetSay>
          </>
        ) : (
          <div className="signature-sheet__none">
            <Icon name="signature" size={40} color="currentColor" />
            <SheetSay>No signatures yet. Draw one with your finger, or type your name.</SheetSay>
          </div>
        )}
        <SheetActions>
          <SheetButton kind={items.length ? '' : 'main'} data-signature-add="true" onClick={() => setAdding(true)}>
            <Icon name="plus" size={18} color="currentColor" />Add signature
          </SheetButton>
        </SheetActions>
      </div>
      <SheetTakeover open={adding} onBack={() => setAdding(false)}>
        <AddSignature userName={userName} onBack={() => setAdding(false)} onSave={(row) => { if (onAdd(row)) setAdding(false); }} />
      </SheetTakeover>
    </PhoneSheet>
  );
}
