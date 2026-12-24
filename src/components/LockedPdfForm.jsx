/**
 * LockedPdfForm.jsx: the password box on the "This PDF is locked" card.
 * `onUnlock(password)` rejects with the words to show when it did not open.
 */
import { useState } from 'react';
import { DIALOG_FIELD_STYLE } from './DialogCard.jsx';
import Spinner from './Spinner';
import { ToolError } from '../tools/errors.js';

export default function LockedPdfForm({ onUnlock, onBack }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError('');
    try {
      await onUnlock(password);
    } catch (failure) {
      setError(failure instanceof ToolError ? failure.message : 'Couldn’t unlock this PDF. Try again.');
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} data-locked-pdf-form="true">
      <input
        type="password"
        autoFocus
        autoComplete="off"
        className="dialog-prompt-input"
        style={{ ...DIALOG_FIELD_STYLE, maxWidth: 280, margin: '0 auto' }}
        value={password}
        placeholder="Password"
        aria-label="Password for this PDF"
        aria-invalid={error ? 'true' : undefined}
        onChange={(event) => { setPassword(event.target.value); setError(''); }}
      />
      <p role="alert" style={{ minHeight: 18, margin: '8px 0 12px', color: 'var(--danger-text)', fontSize: 12, lineHeight: '18px' }}>{error}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }}>
        <button type="button" className="hub-btn dialog-touch-pad" onClick={onBack}>Back to documents</button>
        <button type="submit" className="hub-btn hub-btn--primary dialog-touch-pad" disabled={busy || !password}>
          {busy ? (<><Spinner size={12} color="currentColor" />Opening…</>) : 'Open'}
        </button>
      </div>
    </form>
  );
}
