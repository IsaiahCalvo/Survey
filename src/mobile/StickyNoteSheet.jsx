/* The phone's Note drawer (KAL-1064). Its state is StickyNoteDialog's, the
   computer's card. */
import { useState } from 'react';
import { NOTE_COLORS, NOTE_TEXT_MAX } from '../utils/stickyNote.js';
import PhoneSheet from './PhoneSheet.jsx';
import { SheetPlainSwatches, SheetRow, SheetSection } from './MobileToolSheetControls.jsx';
import { SheetActions, SheetButton, SheetTakeover } from './SheetForm.jsx';
import SheetColorPicker from './SheetColorPicker.jsx';
import { NoteSample } from './FormSamples.jsx';

export default function StickyNoteSheet({ open, mode, title, readOnly, text, onType, color, onColor, onSubmit, onClose }) {
  const [picking, setPicking] = useState(false);
  if (!open && picking) setPicking(false);
  return (
    <PhoneSheet open={open} onClose={onClose} title="Note" label={title} data-sticky-note-dialog={mode}>
      <div className="sheet-form">
        <NoteSample color={color} words={text.trim().length} />
        <textarea
          // Typing is all a new note is for: the keyboard comes up with it.
          data-autofocus={mode === 'create' && !readOnly ? '' : undefined}
          className="sheet-area"
          aria-label="Note"
          placeholder="Write a note"
          maxLength={NOTE_TEXT_MAX}
          readOnly={readOnly}
          value={text}
          onChange={(event) => onType(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); onSubmit(); }
          }}
        />
        {!readOnly && (
          <SheetSection>
            <SheetRow label="Color">
              <SheetPlainSwatches
                ariaLabel="Color"
                value={color}
                colors={NOTE_COLORS.map((c) => ({ color: c.hex, label: c.label, props: { 'data-sticky-note-colour': c.id } }))}
                onPick={onColor}
                onCustom={() => setPicking(true)}
              />
            </SheetRow>
          </SheetSection>
        )}
        {!readOnly && (
          <SheetActions>
            <SheetButton kind="main" data-sticky-note-submit="" onClick={onSubmit}>{mode === 'edit' ? 'Save' : 'Add note'}</SheetButton>
          </SheetActions>
        )}
      </div>
      <SheetTakeover open={picking} onBack={() => setPicking(false)}>
        <SheetColorPicker
          insideSelector=".mobile-tool-sheet"
          config={{ title: 'Color', color, opacity: 1, showOpacity: false, firstPreset: 'none', onChange: (hex) => onColor(hex.toUpperCase()) }}
          onDone={() => setPicking(false)}
        />
      </SheetTakeover>
    </PhoneSheet>
  );
}
