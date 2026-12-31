// Nightly 'signature-tool' (Drawboard PDF Pro push 2026-11-12,
// drawboard-trial/pdf-pro/apps-side-by-side.md A8).
//
//   - The Text group's Signature button opens a card with the saved
//     signatures and an Add tile.
//   - Add opens a dialog: Draw (a pad, any color, a width, Clear) or
//     Type (a name in one of three styles, any color and size), a title, then Save. With
//     'phone-sign' a Phone tab shows a QR code; what the phone draws lands
//     on the Draw pad.
//   - Pick a signature (blue ring), then click the page: it lands centred on
//     the click and stays picked, so each further click signs again. Esc or
//     another tool lets go. Or drag a tile onto the page: it lands where it
//     is let go. A finger only pans (house rule), so a tap on a
//     tile drops it in the middle of the page in view.
// Placement is the mark library's (markLibraryPlacement.js): a picture mark,
// one save, one Undo step, and the new signature becomes the selection.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icons';
import AnyColorSwatch from './AnyColorSwatch.jsx';
import DialogCard, { DIALOG_FIELD_STYLE, DIALOG_LABEL_STYLE } from './DialogCard.jsx';
import MotionPresence from './MotionPresence.jsx';
import { watchRightCardFrame } from './SelectionQuickBar.jsx';
import { withOwnHandlers } from './Tooltip.jsx';
import {
  armLibraryItem,
  disarmLibraryItem,
  getArmedLibraryItem,
  placeLibraryItem,
  subscribeLibraryPlacement,
  watchLibraryPressDrag,
} from '../markLibrary/markLibraryPlacement.js';
import { insertedImageItem } from '../utils/insertedImage.js';
import { getSignatureStore } from '../signature/signatureStore.js';
import { isFeatureOn } from '../featureFlags';
import PhoneSignPanel from './PhoneSignPanel.jsx';
import SignaturePad, { SIGNATURE_PAD_H, SIGNATURE_PAD_W } from '../signature/SignaturePad.jsx';
import {
  SIGNATURE_FONTS,
  SIGNATURE_INKS,
  SIGNATURE_SIZE,
  SIGNATURE_WIDTH,
  drawnSignature,
  fontCss,
  isOwnInk,
  signatureFontReady,
  typedSignature,
} from '../signature/signaturePicture.js';
import './SelectionPropertiesPanel.css';
import './SignatureCard.css';
import '../signature/signatureFonts.css';
import { SIGNATURE_ITEM_PREFIX, setSignatureCardOpen, useSignatureCardOpen } from './insertCardStore.js';
import { useBackLayer } from '../utils/backNavigation.js';
import SignatureSheet from '../mobile/SignatureSheet.jsx';

const useArmedId = () => useSyncExternalStore(
  subscribeLibraryPlacement,
  () => getArmedLibraryItem()?.item?.id || null,
  () => null,
);

/** A saved signature as the placement's item (a picture mark). */
export function signatureItem(row) {
  const item = insertedImageItem({ src: row.src, pixelWidth: row.width, pixelHeight: row.height, name: row.title });
  if (!item) return null;
  const object = item.payload?.items?.[0]?.object;
  if (object) object.data = { ...(object.data || {}), signature: true };
  return { ...item, id: `${SIGNATURE_ITEM_PREFIX}${row.id}` };
}

const PAD_W = SIGNATURE_PAD_W;
const PAD_H = SIGNATURE_PAD_H;

/** The line's width, or the lettering's size: a slider and a field. */
function SizeRow({ label, range, value, onChange }) {
  const { stops, decimals } = range;
  const [min, max] = [stops[0], stops[stops.length - 1]];
  const [draft, setDraft] = useState(null);
  const step = decimals ? 0.5 : 1;
  const settle = () => {
    const next = Number(draft);
    if (draft?.trim() && Number.isFinite(next)) onChange(Number(Math.min(max, Math.max(min, next)).toFixed(decimals)));
    setDraft(null);
  };
  return (
    <div className="signature-size">
      <span className="signature-size__label">{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
      <label className="signature-size__field">
        <input
          type="text"
          inputMode="decimal"
          aria-label={`${label} (pt)`}
          value={draft ?? value}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={settle}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); settle(); } }}
        />
        <span aria-hidden="true">pt</span>
      </label>
    </div>
  );
}

export function AddSignatureDialog({ onClose, onSaved, userId = null, userName = '', phone = false }) {
  const [tab, setTab] = useState('draw');
  // Nightly 'phone-sign': a Phone tab with a QR code (signature/phoneSign.js).
  // Not on a phone, where you draw right here.
  const [phoneSignOn] = useState(() => !phone && isFeatureOn('phone-sign'));
  const tabs = phoneSignOn ? [['draw', 'Draw'], ['type', 'Type'], ['phone', 'Phone']] : [['draw', 'Draw'], ['type', 'Type']];
  const [title, setTitle] = useState('Signature');
  const [ink, setInk] = useState(SIGNATURE_INKS[0].hex);
  const [lineWidth, setLineWidth] = useState(SIGNATURE_WIDTH.start);
  const [size, setSize] = useState(SIGNATURE_SIZE.start);
  const [strokes, setStrokes] = useState([]);
  const [text, setText] = useState(userName);
  const [fontId, setFontId] = useState(SIGNATURE_FONTS[0].id);
  const savingRef = useRef(false);
  const ready = tab === 'draw' ? strokes.some((s) => s.length) : tab === 'type' && Boolean(text.trim());
  const save = async () => {
    if (!ready || savingRef.current) return;
    savingRef.current = true;
    if (tab === 'type') await signatureFontReady(fontId, text);
    savingRef.current = false;
    const picture = tab === 'draw'
      ? drawnSignature(strokes, { width: PAD_W, height: PAD_H, ink, lineWidth })
      : typedSignature(text, { fontId, ink, size });
    if (!picture) return;
    const row = getSignatureStore(userId).add({ title: title.trim() || 'Signature', ...picture });
    if (row) onSaved?.(row);
    onClose();
  };
  return (
    <DialogCard
      title="Add signature"
      onClose={onClose}
      width={500}
      atRoot
      zIndex={30000}
      as="form"
      cardProps={{ 'data-signature-dialog': 'true', onSubmit: (event) => { event.preventDefault(); save(); } }}
      footer={(
        <>
          <button type="button" className="hub-btn dialog-touch-pad" onClick={onClose}>Cancel</button>
          <button type="submit" className="hub-btn hub-btn--primary dialog-touch-pad" disabled={!ready}>Save</button>
        </>
      )}
    >
      <div className="signature-dialog">
        <div className="signature-tabs" role="tablist" aria-label="How to sign">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              data-signature-tab={id}
              // Focus starts here, not in the Title: on a phone that would raise
              // the keyboard over the pad you came to draw on.
              data-autofocus={tab === id ? 'true' : undefined}
              className={`signature-tabs__tab${tab === id ? ' is-active' : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {tab !== 'phone' && <div className="signature-dialog__row">
          <div className="signature-choice" role="group" aria-label="Color">
            {SIGNATURE_INKS.map((option) => (
              <button
                key={option.id}
                type="button"
                className="signature-ink"
                style={{ background: option.hex }}
                aria-label={option.label}
                aria-pressed={ink === option.hex}
                data-ink-swatch=""
                data-signature-choice={option.id}
                onClick={() => setInk(option.hex)}
              />
            ))}
            <AnyColorSwatch color={ink} own={isOwnInk(ink)} onColor={setInk} />
          </div>
          {tab === 'type' && (
            <input
              type="text"
              className="signature-name"
              value={text}
              maxLength={60}
              // With your own name in it there is nothing to type: no phone keyboard.
              autoFocus={!userName}
              aria-label="Name"
              placeholder="Your name"
              data-signature-name="true"
              style={DIALOG_FIELD_STYLE}
              onChange={(event) => setText(event.target.value)}
            />
          )}
          {tab === 'draw' && (
            <button type="button" className="hub-btn signature-clear" onClick={() => setStrokes([])} disabled={!strokes.length}>Clear</button>
          )}
        </div>}
        {tab === 'phone' && (
          <PhoneSignPanel onStrokes={(next) => { setStrokes(next); setTab('draw'); }} />
        )}
        {tab === 'phone' ? null : tab === 'draw' ? (
          <SignaturePad strokes={strokes} setStrokes={setStrokes} ink={ink} lineWidth={lineWidth} />
        ) : (
          <div className="signature-fonts" role="radiogroup" aria-label="Style">
            {SIGNATURE_FONTS.map((font) => (
              <button
                key={font.id}
                type="button"
                role="radio"
                aria-checked={fontId === font.id}
                aria-label={font.label}
                data-signature-font={font.id}
                className="signature-fonts__option"
                style={{ font: fontCss(font.id, Math.min(size, 40)), color: ink }}
                onClick={() => setFontId(font.id)}
              >
                {text.trim() || 'Your name'}
              </button>
            ))}
          </div>
        )}
        {tab === 'draw' && <SizeRow label="Width" range={SIGNATURE_WIDTH} value={lineWidth} onChange={setLineWidth} />}
        {tab === 'type' && <SizeRow label="Size" range={SIGNATURE_SIZE} value={size} onChange={setSize} />}
        {tab !== 'phone' && (
          <label style={{ display: 'block' }}>
            <span style={DIALOG_LABEL_STYLE}>Title</span>
            <input
              type="text"
              value={title}
              maxLength={60}
              data-signature-title="true"
              style={DIALOG_FIELD_STYLE}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
        )}
      </div>
    </DialogCard>
  );
}

const closeCard = () => setSignatureCardOpen(false);

// The copy that plays the exit is found by nothing.
const LEAVING_PROPS = Object.freeze({ 'data-signature-card': undefined, 'data-mark-library-panel': undefined });

export default function SignatureCard({ enabled = false, phone = false, tip = null, userId = null, userName = '' }) {
  const isOpen = useSignatureCardOpen();
  const armedId = useArmedId();
  const store = getSignatureStore(userId);
  const rows = useSyncExternalStore(store.subscribe, store.get, store.get);
  const items = useMemo(() => rows.map((row) => ({ row, item: signatureItem(row) })).filter((x) => x.item), [rows]);
  const [frame, setFrame] = useState(null);
  const [adding, setAdding] = useState(false);
  const pointerTypeRef = useRef('mouse');
  // A press that moved into a drag (dropped where it is let go) is not a pick.
  const dragPressRef = useRef(null);
  const active = enabled && isOpen && !phone;

  useEffect(() => {
    if (!active) return undefined;
    return watchRightCardFrame(false, setFrame);
  }, [active]);

  useEffect(() => {
    if (!active || adding) return undefined;
    const onKey = (event) => {
      if (event.key !== 'Escape' || armedId) return;
      setSignatureCardOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, armedId, adding]);

  useBackLayer(active, closeCard);

  useEffect(() => () => setSignatureCardOpen(false), []);
  useEffect(() => { if (!active) setAdding(false); }, [active]);

  const pick = useCallback((item) => {
    if (pointerTypeRef.current === 'touch') { placeLibraryItem(item, { center: true }); return; }
    if (getArmedLibraryItem()?.item?.id === item.id) disarmLibraryItem();
    else armLibraryItem(item, { keep: true });
  }, []);

  if (!enabled || typeof document === 'undefined') return null;
  if (phone) {
    return (
      <SignatureSheet
        open={isOpen}
        items={items}
        // The drawer goes away, so the signature it placed is in sight.
        onPick={(item) => { if (placeLibraryItem(item, { center: true })) closeCard(); }}
        onRemove={(row) => store.remove(row.id)}
        onAdd={(row) => store.add(row)}
        onClose={closeCard}
        userName={userName}
      />
    );
  }
  const shown = Boolean(active && frame);
  // It glides in and out as the Properties card does.
  const presence = (card) => createPortal(
    <MotionPresence open={shown} kind="panel" closingProps={LEAVING_PROPS}>{card}</MotionPresence>,
    document.body,
  );
  if (!shown) return <>{presence(null)}</>;
  const chip = typeof tip === 'function' ? tip : () => ({});
  return (
    <>
      {presence(
        <section
          className="props-panel props-panel--glides signature-card"
          data-signature-card=""
          data-mark-library-panel=""
          aria-label="Signature"
          style={{ top: frame.top, right: frame.right, '--card-slide': `${-frame.slide}px` }}
        >
          <header className="props-panel__header">
            <div className="props-panel__heading"><div className="props-panel__count">Signature</div></div>
            <button
              type="button"
              className="props-panel__icon-button"
              aria-label="Close"
              onClick={() => setSignatureCardOpen(false)}
              {...chip('Close', 'below')}
            >
              <Icon name="close" size={16} color="currentColor" />
            </button>
          </header>
          <div className="props-panel__body">
            <div className="signature-card__list" role="listbox" aria-label="Saved signatures">
              {items.map(({ row, item }) => (
                <div key={row.id} className="signature-card__slot">
                  <button
                    type="button"
                    role="option"
                    aria-selected={armedId === item.id}
                    aria-label={row.title}
                    className="signature-card__tile"
                    data-signature-id={row.id}
                    {...withOwnHandlers(
                      chip(`${row.title}: pick or drag onto the page`, 'below'),
                      {
                        onPointerDown: (event) => {
                          pointerTypeRef.current = event.pointerType || 'mouse';
                          dragPressRef.current = watchLibraryPressDrag(event, item);
                        },
                      },
                    )}
                    onClick={() => {
                      const dragged = dragPressRef.current?.dragging;
                      dragPressRef.current = null;
                      if (!dragged) pick(item);
                    }}
                  >
                    <img src={row.src} alt="" draggable={false} />
                    <span className="signature-card__title">{row.title}</span>
                  </button>
                  <button
                    type="button"
                    className="props-panel__icon-button signature-card__remove"
                    aria-label={`Delete ${row.title}`}
                    data-signature-remove={row.id}
                    onClick={() => {
                      if (armedId === item.id) disarmLibraryItem();
                      store.remove(row.id);
                    }}
                    {...chip('Delete', 'below')}
                  >
                    <Icon name="trash" size={14} color="currentColor" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="signature-card__add"
                data-signature-add="true"
                onClick={() => {
                  // Nothing stays picked under the dialog: a press on it must not sign the page.
                  disarmLibraryItem();
                  setAdding(true);
                }}
              >
                <Icon name="plus" size={16} color="currentColor" />
                <span>Add signature</span>
              </button>
            </div>
          </div>
        </section>,
      )}
      {adding && (
        <AddSignatureDialog
          userId={userId}
          userName={userName}
          phone={phone}
          onClose={() => setAdding(false)}
          onSaved={(row) => {
            // A new signature is picked at once, ready to place.
            const item = signatureItem(row);
            if (item) armLibraryItem(item, { keep: true });
          }}
        />
      )}
    </>
  );
}
