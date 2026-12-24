/**
 * Asks for the password of a PDF being added (lockedPdfUpload.js). `request`
 * is { name, bytes, resolve } or null; it resolves to the unlocked bytes, or
 * null when the file is skipped.
 */
import { useState } from 'react';
import DialogCard, { DIALOG_FIELD_STYLE, DIALOG_LABEL_STYLE } from '../components/DialogCard.jsx';
import Spinner from '../components/Spinner';
import { Z_INDEX } from '../theme';
import { ToolError } from '../tools/errors.js';

export default function LockedPdfDialog({ request }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const skip = () => request.resolve(null);
  const submit = async (event) => {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError('');
    try {
      const [{ unlockPdf }, { runQpdf }] = await Promise.all([import('../tools/qpdf.js'), import('../tools/browser.js')]);
      request.resolve(await unlockPdf(runQpdf, request.bytes, { password }));
    } catch (failure) {
      setError(failure instanceof ToolError ? failure.message : 'Couldn’t unlock this PDF. Try again.');
      setBusy(false);
    }
  };
  return (
    <DialogCard
      as="form"
      title="This PDF is locked"
      message={<span style={{ overflowWrap: 'anywhere' }}>Type the password of “{request.name}” to add it. The file keeps its password.</span>}
      onClose={skip}
      busy={busy}
      zIndex={Z_INDEX.modalOverlay + 1}
      cardProps={{ onSubmit: submit, 'data-locked-pdf-add': '' }}
      footer={(
        <>
          <button type="button" className="hub-btn dialog-touch-pad" onClick={skip} disabled={busy}>Skip this file</button>
          <button type="submit" className="hub-btn hub-btn--primary dialog-touch-pad" style={{ minWidth: 64, justifyContent: 'center' }} disabled={busy || !password} aria-busy={busy || undefined}>
            {busy ? <Spinner size={12} color="currentColor" /> : 'Add'}
          </button>
        </>
      )}
    >
      <label style={{ display: 'block' }}>
        <span style={DIALOG_LABEL_STYLE}>Password</span>
        <input
          type="password"
          autoFocus
          autoComplete="off"
          className="dialog-prompt-input"
          style={DIALOG_FIELD_STYLE}
          value={password}
          aria-invalid={error ? 'true' : undefined}
          onChange={(event) => { setPassword(event.target.value); setError(''); }}
        />
      </label>
      <p role="alert" style={{ minHeight: 18, margin: '8px 0 0', color: 'var(--danger-text)', fontSize: 12, lineHeight: '18px' }}>{error}</p>
    </DialogCard>
  );
}
