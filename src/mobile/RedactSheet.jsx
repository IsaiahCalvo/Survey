/* The last stop before a permanent redaction, on a phone (KAL-1064). While it
   works, nothing closes it. */
import BusyLabel from '../components/BusyLabel';
import PhoneSheet from './PhoneSheet.jsx';
import { SheetActions, SheetButton, SheetProblem, SheetSay } from './SheetForm.jsx';
import { RedactSample } from './FormSamples.jsx';

export default function RedactSheet({ open, count, busy, progress, error, onClose, onConfirm }) {
  return (
    <PhoneSheet open={open} onClose={onClose} locked={busy} role="alertdialog" title="Redact">
      {(close) => (
        <div className="sheet-form">
          <RedactSample />
          <SheetSay big>
            This removes {count === 1 ? '1 area' : `${count} areas`} for good and saves a new PDF. You can&apos;t get {count === 1 ? 'it' : 'them'} back.
          </SheetSay>
          <SheetSay role="status">
            {progress ? `Page ${Math.max(1, progress.pageNumber)} of ${progress.pageCount}…` : 'Your open PDF and its marks stay as they are.'}
          </SheetSay>
          <SheetProblem>{error}</SheetProblem>
          <SheetActions>
            <SheetButton disabled={busy} onClick={() => close()}>Cancel</SheetButton>
            <SheetButton kind="danger" className="is-wide" disabled={busy} onClick={onConfirm}>
              <BusyLabel busy={busy} doing="Redacting…">Redact and export</BusyLabel>
            </SheetButton>
          </SheetActions>
        </div>
      )}
    </PhoneSheet>
  );
}
