// Change password on accounts.kalvoe.com, for all three apps. The current
// password is checked first: an open session alone, on a computer left
// unlocked, must not change it. An account made with Google or Microsoft has
// no password yet, so it only sets one.
import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../supabaseClient';
import PasswordRequirements from '../components/PasswordRequirements';
import BusyLabel from '../components/BusyLabel.jsx';
import TurnstileWidget, { TURNSTILE_ENABLED } from '../components/TurnstileWidget';
import { WRONG_PASSWORD_MESSAGE, authErrorMessage, secondStepErrorMessage, validateNewPassword } from '../components/authFlow.js';
import { provenFactors } from '../utils/secondStep.js';

function Field({ id, label, value, onChange, autoComplete, disabled, children }) {
  return (
    <div className="auth-form-group">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="password"
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        required
      />
      {children}
    </div>
  );
}

export default function ChangePasswordCard({ user, backLabel, onLeave }) {
  const { signIn, updatePassword, resetPassword, session, changePasswordWithCode } = useAuth();
  const twoStep = provenFactors(session?.user).length > 0;
  const [code, setCode] = useState('');
  const [linkSent, setLinkSent] = useState(false);
  const [hasPassword, setHasPassword] = useState(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaNonce, setCaptchaNonce] = useState(0);
  const [captchaBroken, setCaptchaBroken] = useState(false);

  useEffect(() => {
    let left = false;
    supabase.auth.getUserIdentities().then(({ data }) => {
      if (!left) setHasPassword(!data?.identities || data.identities.some((row) => row.provider === 'email'));
    }, () => { if (!left) setHasPassword(true); });
    return () => { left = true; };
  }, [user.id]);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const invalid = validateNewPassword(next, again, { email: user.email });
    if (invalid) { setError(invalid); return; }
    if (hasPassword && next === current) { setError('Your new password must be different from your current one.'); return; }
    if (hasPassword && TURNSTILE_ENABLED && !captchaToken && !captchaBroken) {
      setError('Please complete the "I\'m human" check below, then try again.');
      return;
    }
    if (hasPassword && twoStep && code.length !== 6) { setError('Enter the 6 numbers from your authenticator app.'); return; }
    setError('');
    setBusy(true);
    try {
      if (hasPassword && twoStep) {
        try {
          await changePasswordWithCode(next, { email: user.email, currentPassword: current, code, captchaToken });
        } finally {
          setCode('');
          setCaptchaToken('');
          setCaptchaNonce((n) => n + 1);
        }
      } else if (hasPassword) {
        try {
          await signIn(user.email, current, captchaToken);
        } finally {
          setCaptchaToken('');
          setCaptchaNonce((n) => n + 1);
        }
      }
      if (!hasPassword || !twoStep) await updatePassword(next, hasPassword ? { currentPassword: current } : {});
      setDone(true);
      supabase.functions.invoke('send-profile-change-notification', { body: { changedFields: ['password'] } }).catch(() => {});
    } catch (err) {
      // An older sign-in with no password to check: prove it is them by email.
      if (hasPassword === false && err?.code === 'reauthentication_needed') {
        const sent = await resetPassword(user.email).then(() => true, () => false);
        if (sent) { setLinkSent(true); return; }
      }
      if (err?.code === 'mfa_verification_failed') { setError(secondStepErrorMessage(err)); return; }
      const words = authErrorMessage(err, "Couldn't change your password. Please try again.");
      setError(words === WRONG_PASSWORD_MESSAGE ? 'Your current password is incorrect.' : words);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <>
        <p className="accounts-note" role="status">Your new password works in Survey, Walkthru and Plot.</p>
        <button type="button" className="accounts-main" onClick={onLeave}>{backLabel}</button>
      </>
    );
  }

  if (linkSent) {
    return (
      <>
        <p className="accounts-note" role="status">We sent a link to {user.email}. Open it to choose your password.</p>
        <button type="button" className="accounts-main" onClick={onLeave}>{backLabel}</button>
      </>
    );
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      {/* Password managers match the new password to this account by it. */}
      <input type="email" name="username" autoComplete="username" value={user.email || ''} readOnly hidden />
      {hasPassword === false && <p className="accounts-note">You sign in with Google or Microsoft. You can add a password too.</p>}
      {error && <div role="alert" className="auth-error">{error}</div>}
      {hasPassword !== false && (
        <Field id="currentPassword" label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" disabled={busy} />
      )}
      <Field id="newPassword" label="New password" value={next} onChange={setNext} autoComplete="new-password" disabled={busy}>
        <PasswordRequirements password={next} email={user.email} inline />
      </Field>
      <Field id="confirmPassword" label="Confirm new password" value={again} onChange={setAgain} autoComplete="new-password" disabled={busy} />
      {hasPassword && twoStep && (
        <div className="auth-form-group">
          <label htmlFor="passwordCode">Code from your authenticator app</label>
          <input
            id="passwordCode"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            disabled={busy}
            required
          />
        </div>
      )}
      {hasPassword && (
        <TurnstileWidget key={captchaNonce} onToken={setCaptchaToken} onError={() => setCaptchaBroken(true)} action="account" />
      )}
      <button type="submit" className="auth-submit-btn" disabled={busy || hasPassword === null}>
        <BusyLabel busy={busy} doing="Saving…">Change password</BusyLabel>
      </button>
      <div className="accounts-foot">
        {hasPassword ? <a href={`/forgot-password${window.location.search}`}>Forgot your current password?</a> : <span />}
        <button type="button" onClick={onLeave} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
