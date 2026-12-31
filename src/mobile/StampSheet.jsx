/*
 * The phone's Stamp drawer (KAL-1064): Drawing | Site | Saved.
 *
 * Drawing is Drawboard's twelve review words, Site the ones a site walk needs,
 * and Saved the marks you keep yourself (the Library, which had a tab of its
 * own in the middle drawer). "My name and the date" swaps the Drawing stamps
 * for the ones that sign themselves (reviewStamps.js).
 *
 * A tap drops the stamp in the middle of the page in view and the drawer
 * slides away, so the stamp shows and a second tap can't stack another.
 */
import { useMemo, useState } from 'react';
import { isFeatureOn } from '../featureFlags.js';
import MarkLibraryPanel from '../markLibrary/MarkLibraryPanel.jsx';
import { markLibraryStore } from '../markLibrary/markLibraryStore.js';
import { placeLibraryItem } from '../markLibrary/markLibraryPlacement.js';
import { SITE_STAMP_PRESETS, STAMP_PRESETS, stampPresetItems } from '../markLibrary/drawboardStamps.js';
import { reviewStampItems, reviewStampPreviewItem } from '../markLibrary/reviewStamps.js';
import { SheetSegmented } from './SheetSegmented.jsx';
import PhoneSheet from './PhoneSheet.jsx';
import './StampSheet.css';

const SIGNED_KEY = 'survey.stampSigned';
const readSigned = () => { try { return localStorage.getItem(SIGNED_KEY) === '1'; } catch { return false; } };

function StampGrid({ label, items, onPick }) {
  return (
    <div className="stamp-sheet__grid" role="group" aria-label={label}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-label={item.name}
          data-stamp-preset={item.id.slice(item.id.indexOf(':') + 1)}
          onClick={() => onPick(item)}
        >
          <span style={item.color ? { color: item.color } : undefined}>
            <b>{item.name.toUpperCase()}</b>
            {item.signature && <small>{item.signature}</small>}
          </span>
        </button>
      ))}
    </div>
  );
}

// In the plain stamps' own order, so the switch moves none of them.
const placeOf = (item) => STAMP_PRESETS.findIndex((preset) => preset.label === item.name.toUpperCase());
const signedIn = () => Boolean(markLibraryStore.getState().userId);
const signedItems = () => reviewStampItems()
  .sort((a, b) => placeOf(a) - placeOf(b))
  .map((item) => ({
    ...item,
    signature: reviewStampPreviewItem(item, { authorName: markLibraryStore.getState().authorName, signedIn: signedIn() }).payload.items[0].object.text.split('\n')[1],
  }));

function StampSheetBody({ close }) {
  const [tab, setTab] = useState('drawing');
  const [canSign] = useState(() => isFeatureOn('review-stamps'));
  const [canSave] = useState(() => isFeatureOn('mark-library'));
  const [signed, setSigned] = useState(() => canSign && readSigned());
  const drawing = useMemo(() => (signed ? signedItems() : stampPresetItems()), [signed]);
  const site = useMemo(() => stampPresetItems(SITE_STAMP_PRESETS), []);
  const pick = (item) => { if (placeLibraryItem(item, { center: true })) close(); };
  const toggleSigned = () => {
    setSigned(!signed);
    try { localStorage.setItem(SIGNED_KEY, signed ? '0' : '1'); } catch { /* kept for this visit only */ }
  };
  return (
    <>
      <SheetSegmented
        kind="tab"
        ariaLabel="Stamps"
        value={tab}
        options={[
          { value: 'drawing', label: 'Drawing' },
          { value: 'site', label: 'Site' },
          ...(canSave ? [{ value: 'saved', label: 'Saved' }] : []),
        ]}
        onChange={setTab}
      />
      <div className="stamp-sheet__body" key={tab}>
        {tab === 'drawing' && (
          <>
            <StampGrid key={String(signed)} label="Drawing stamps" items={drawing} onPick={pick} />
            {canSign && (
              <button type="button" role="switch" aria-checked={signed} className="page-grid-settings__switch stamp-sheet__signed" onClick={toggleSigned}>
                <span>{signedIn() ? 'My name and the date' : 'The date'}</span>
                <span className="page-grid-settings__knob" aria-hidden="true" />
              </button>
            )}
          </>
        )}
        {tab === 'site' && <StampGrid label="Site stamps" items={site} onPick={pick} />}
        {tab === 'saved' && <MarkLibraryPanel phone savedOnly onPlaced={() => close()} />}
      </div>
    </>
  );
}

export default function StampSheet({ open, onClose }) {
  return (
    <PhoneSheet open={open} onClose={onClose} title="Stamp" className="stamp-sheet" data-stamp-picker="">
      {(close) => <StampSheetBody close={close} />}
    </PhoneSheet>
  );
}
