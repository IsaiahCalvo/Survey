/**
 * BlankPageDialog.jsx: the page menu's "Blank page, pick size…" (KAL-1001,
 * the same card as Walkthru's). A paper size (or this page's size), which way
 * up, and above or below the page the menu acted on.
 */
import { useState } from 'react';
import DialogCard, { DIALOG_LABEL_STYLE } from './DialogCard.jsx';
import ValueSelect from './ValueSelect.jsx';
import { ChoiceRow, ORIENTATIONS } from '../home/NewDocumentDialog.jsx';
import { BLANK_PAGE_SIZES, blankPageBox } from '../utils/blankPdf.js';

const SAME = 'same';
const SIZE_OPTIONS = [
  { value: SAME, label: 'Same as this page' },
  ...BLANK_PAGE_SIZES.map((s) => ({ value: s.id, label: s.label })),
];
const PLACES = [
  { id: 'above', label: 'Above' },
  { id: 'below', label: 'Below' },
];

export default function BlankPageDialog({ pageNumber, onAdd, onClose }) {
  const [sizeId, setSizeId] = useState(SAME);
  const [orientation, setOrientation] = useState('portrait');
  const [place, setPlace] = useState('below');
  const same = sizeId === SAME;
  const add = (event) => {
    event.preventDefault();
    onClose();
    onAdd(place === 'above' ? pageNumber - 1 : pageNumber, same ? null : blankPageBox(sizeId, orientation));
  };
  return (
    <DialogCard
      atRoot
      zIndex={30000}
      as="form"
      title="Add blank page"
      onClose={onClose}
      width={340}
      cardProps={{ onSubmit: add, 'data-blank-page-dialog': 'true' }}
      footer={(
        <>
          <button type="button" className="hub-btn dialog-touch-pad" onClick={onClose}>Cancel</button>
          <button type="submit" className="hub-btn hub-btn--primary dialog-touch-pad">Add</button>
        </>
      )}
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <div>
          <span style={DIALOG_LABEL_STYLE} aria-hidden="true">Size</span>
          <ValueSelect label="Size" value={sizeId} options={SIZE_OPTIONS} onChange={setSizeId} />
        </div>
        <ChoiceRow label="Orientation" options={ORIENTATIONS} value={same ? null : orientation} onChange={setOrientation} disabled={same} />
        <ChoiceRow label="Where" options={PLACES} value={place} onChange={setPlace} />
      </div>
    </DialogCard>
  );
}
