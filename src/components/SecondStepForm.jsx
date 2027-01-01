/**
 * SecondStepForm.jsx: the code from the person's authenticator app (KAL-1086).
 *
 * Shown in the sign-in card once the password (or Google, or Microsoft) is
 * right and the account has two-step sign-in on, and on the reset-password
 * page. `recovery` also offers the one code for a lost phone.
 */
import { useRef, useState } from 'react';
import BusyLabel from './BusyLabel.jsx';
import { secondStepErrorMessage } from './authFlow.js';

export default function SecondStepForm({ onCode, onRecoveryCode = null, onLeave = null, leaveLabel = 'Use another account', action = 'Continue' }) {
  const [lost, setLost] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef(null);

  const send = async (value) => {
    if (busy) return;
    if (!lost && value.length !== 6) { setError('Enter the 6 numbers from your authenticator app.'); return; }
    if (lost && !value.trim()) { setError('Enter your recovery code.'); return; }
    setError('');
    setBusy(true);
    try {
      await (lost ? onRecoveryCode(value) : onCode(value));
    } catch (err) {
      setError(secondStepErrorMessage(err));
      setCode('');
      setBusy(false);
      // The field was off while it sent, which drops the keyboard's place.
      requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    }
  };

  const change = (event) => {
    if (lost) { setCode(event.target.value); return; }
    const digits = event.target.value.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6) send(digits);
  };

  const swap = () => { setLost(!lost); setCode(''); setError(''); };

  return (
    <form className="auth-form" data-second-step onSubmit={(event) => { event.preventDefault(); send(code); }}>
      {error && <div role="alert" className="auth-error">{error}</div>}
      <div className="auth-form-group">
        <label htmlFor="secondStepCode">{lost ? 'Recovery code' : 'Code from your authenticator app'}</label>
        <input
          key={lost ? 'recovery' : 'code'}
          ref={input}
          id="secondStepCode"
          type="text"
          inputMode={lost ? 'text' : 'numeric'}
          autoComplete={lost ? 'off' : 'one-time-code'}
          autoCapitalize={lost ? 'characters' : 'none'}
          autoCorrect="off"
          spellCheck={false}
          placeholder={lost ? 'XXXXX-XXXXX-XXXXX-XXXXX' : '123456'}
          value={code}
          onChange={change}
          disabled={busy}
          autoFocus
        />
      </div>
      {lost && <p className="auth-terms-note">This turns two-step sign-in off. You can turn it on again with your new phone.</p>}
      <button type="submit" className="auth-submit-btn" disabled={busy}>
        <BusyLabel busy={busy} doing="Checking…">{action}</BusyLabel>
      </button>
      {(onRecoveryCode || onLeave) && (
        <div className="auth-second-step-foot">
          {onRecoveryCode && (
            <button type="button" className="auth-link-btn" onClick={swap} disabled={busy}>
              {lost ? 'Use my authenticator app' : 'Lost your phone?'}
            </button>
          )}
          {onLeave && <button type="button" className="auth-link-btn" onClick={onLeave} disabled={busy}>{leaveLabel}</button>}
        </div>
      )}
    </form>
  );
}
