/* The phone's Signature drawer (KAL-1064): the saved signatures, and Add
   signature, which takes the drawer's place until it is saved or left. The
   saving is SignatureCard's, the computer's card. */
import { useRef, useState } from 'react';
import Icon from '../Icons';
import SignaturePad, { SIGNATURE_PAD_H, SIGNATURE_PAD_W } from '../signature/SignaturePad.jsx';
import {
  SIGNATURE_FONTS,
  SIGNATURE_INKS,
  SIGNATURE_WIDTHS,
  drawnSignature,
  fontCss,
  signatureFontReady,
  typedSignature,
} from '../signature/signaturePicture.js';
import PhoneSheet from './PhoneSheet.jsx';
import { SheetPlainSwatches, SheetRow, SheetSegmented } from './MobileToolSheetControls.jsx';
import { SheetActions, SheetButton, SheetInput, SheetSay, SheetTakeover } from './SheetForm.jsx';
import './SignatureSheet.css';

const HOW = [{ value: 'draw', label: 'Draw' }, { value: 'type', label: 'Type' }];
const WIDTHS = SIGNATURE_WIDTHS.map((w) => ({
  value: w.id,
  ariaLabel: w.label,
  preview: <svg width="26" height="14" aria-hidden="true"><path d="M3 7H23" stroke="currentColor" strokeWidth={w.px + 0.5} strokeLinecap="round" /></svg>,
}));
const FONTS = SIGNATURE_FONTS.map((f) => ({ value: f.id, label: f.label }));

function AddSignature({ userName, onSave, onBack }) {
  const [how, setHow] = useState('draw');
  const [inkId, setInkId] = useState('black');
  const [widthId, setWidthId] = useState('medium');
  const [fontId, setFontId] = useState(SIGNATURE_FONTS[0].id);
  const [strokes, setStrokes] = useState([]);
  const [text, setText] = useState(userName);
  const [title, setTitle] = useState('');
  const ink = SIGNATURE_INKS.find((i) => i.id === inkId).hex;
  const lineWidth = SIGNATURE_WIDTHS.find((w) => w.id === widthId).px;
  const drawing = how === 'draw';
  const ready = drawing ? strokes.some((s) => s.length) : Boolean(text.trim());
  const saving = useRef(false);
  const save = async () => {
    if (!ready || saving.current) return;
    saving.current = true;
    if (!drawing) await signatureFontReady(fontId, text);
    saving.current = false;
    const picture = drawing
      ? drawnSignature(strokes, { width: SIGNATURE_PAD_W, height: SIGNATURE_PAD_H, ink, lineWidth })
      : typedSignature(text, { fontId, ink });
    // A typed one is called by its own name.
    if (picture) onSave({ title: (drawing ? title.trim() : text.trim()) || 'Signature', ...picture });
  };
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
          </>
        ) : (
          <span className="signature-add__typed" style={{ font: fontCss(fontId, 42), color: ink }} aria-hidden="true">{text.trim() || 'Your name'}</span>
        )}
      </div>
      <div className="signature-add__row">
        <SheetPlainSwatches
          ariaLabel="Ink"
          value={ink}
          colors={SIGNATURE_INKS.map((i) => ({ color: i.hex, label: i.label, props: { 'data-signature-choice': i.id } }))}
          onPick={(hex) => setInkId(SIGNATURE_INKS.find((i) => i.hex === hex).id)}
        />
        {drawing
          ? <SheetSegmented key="width" ariaLabel="Pen width" value={widthId} options={WIDTHS} onChange={setWidthId} />
          : <SheetSegmented key="font" ariaLabel="Lettering" value={fontId} options={FONTS} onChange={setFontId} />}
      </div>
      <div className="sheet-slot" key={`${how}-slot`}>
        {drawing ? (
          <SheetRow label="Title">
            <SheetInput aria-label="Title" placeholder="Signature" maxLength={60} value={title} data-signature-title="true" enterKeyHint="done" onChange={(event) => setTitle(event.target.value)} />
          </SheetRow>
        ) : (
          <SheetRow label="Name">
            <SheetInput aria-label="Name" placeholder="Your name" maxLength={60} value={text} data-signature-name="true" enterKeyHint="done" onChange={(event) => setText(event.target.value)} />
          </SheetRow>
        )}
      </div>
      <SheetActions>
        <SheetButton onClick={onBack}>Back</SheetButton>
        {drawing && <SheetButton disabled={!strokes.length} onClick={() => setStrokes([])}>Clear</SheetButton>}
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
      <SheetTakeover open={adding}>
        <AddSignature userName={userName} onBack={() => setAdding(false)} onSave={(row) => { if (onAdd(row)) setAdding(false); }} />
      </SheetTakeover>
    </PhoneSheet>
  );
}
