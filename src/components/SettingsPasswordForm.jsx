/**
 * Change password inside Settings, for where the accounts page can't be used
 * in place: the desktop and phone apps, and an address off kalvoe.com. In a
 * browser on kalvoe.com, and with two-step sign-in on, Settings opens the
 * accounts page instead (SettingsSecurity.jsx).
 */
import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { sendProfileChangeNote } from '../services/profileChangeNote.js';
import { AUTH_SERVER_HICCUP_MESSAGE, authErrorMessage, passwordMeetsRequirements } from './authFlow';
import PasswordRequirements from './PasswordRequirements';
import TurnstileWidget, { TURNSTILE_ENABLED } from './TurnstileWidget';
import BusyLabel from './BusyLabel';
import { profileNameParts } from './profileNameParts.js';

export default function SettingsPasswordForm({ onDone, onCancel, onError, onMessage }) {
  const { user, signIn, updatePassword, resetPassword } = useAuth();
  const email = user?.email || '';
  const { first: firstName, last: lastName } = profileNameParts(user?.user_metadata);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  // Cloudflare Turnstile — shared by the re-auth and the "email me a reset
  // link" button (both hit captcha-protected endpoints).
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaNonce, setCaptchaNonce] = useState(0);
  const [captchaBroken, setCaptchaBroken] = useState(false);
  const resetCaptcha = () => { setCaptchaToken(''); setCaptchaNonce((n) => n + 1); };
  const typed = Boolean(newPassword || confirmPassword || currentPassword);

  const problem = () => {
    if (!currentPassword) return 'Please enter your current password to change your password';
    if (!newPassword) return 'Please enter a new password';
    if (newPassword !== confirmPassword) return 'New passwords do not match';
    if (!passwordMeetsRequirements(newPassword, { email, firstName, lastName })) return 'Password does not meet requirements';
    if (newPassword === currentPassword) return 'Your new password must be different from your current password';
    // Bot check gates the re-auth (a captcha-protected endpoint).
    if (TURNSTILE_ENABLED && !captchaToken && !captchaBroken) return 'Please complete the "I\'m human" check below, then save again.';
    return '';
  };

  const save = async (event) => {
    event.preventDefault();
    if (loading || !typed) return;
    onMessage('');
    onError(problem());
    if (problem()) return;
    setLoading(true);
    try {
      // Verify the current password server-side before changing anything —
      // a live session alone must not authorize a password change (e.g. an
      // unattended machine). A correct password just refreshes the session.
      try {
        await signIn(user.email, currentPassword, captchaToken);
        resetCaptcha(); // reauthentication spent the token, even if the update fails
      } catch (reauthErr) {
        resetCaptcha(); // single-use token is now spent
        const rmsg = (reauthErr?.message || '').toLowerCase();
        onError(/captcha|verification|human/.test(rmsg)
          ? 'Verification failed — please redo the "I\'m human" check and save again.'
          : reauthErr?.code === 'invalid_credentials' || /invalid login credentials|incorrect password/.test(rmsg)
            ? 'Current password is incorrect'
            : /failed to fetch|network|offline/.test(rmsg)
              ? AUTH_SERVER_HICCUP_MESSAGE
              : authErrorMessage(reauthErr, 'Could not verify your current password. Try again.'));
        return;
      }
      await updatePassword(newPassword, { currentPassword });
      const told = await sendProfileChangeNote(['password']);
      onMessage(`Your password has been updated.${told ? ' A confirmation email has been sent.' : ''}`);
      onDone();
    } catch (err) {
      onError(authErrorMessage(err, 'Failed to change your password'));
    } finally {
      setLoading(false);
    }
  };

  const handleSendResetLink = async () => {
    onError('');
    onMessage('');
    if (!email) { onError('No email on file to send a reset link to.'); return; }
    if (TURNSTILE_ENABLED && !captchaToken && !captchaBroken) {
      onError('Please complete the "I\'m human" check below, then request the link.');
      return;
    }
    setLoading(true);
    try {
      await resetPassword(email, captchaToken);
      onMessage(`A password reset link has been sent to ${email}. Check your inbox and follow the link to set a new password.`);
      resetCaptcha();
    } catch (err) {
      resetCaptcha(); // single-use token is now spent
      const rmsg = (err?.message || '').toLowerCase();
      onError(/captcha|verification|human/.test(rmsg)
        ? 'Verification failed — please redo the "I\'m human" check and try again.'
        : (err?.message || 'Could not send a reset link. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="kvset-form" onSubmit={save} aria-label="Change password">
      {/* Password managers match the new password to this account by it. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className="kvset-field">
        <label htmlFor="currentPassword">Current password</label>
        <input
          id="currentPassword"
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          disabled={loading}
          className="kvset-input"
          autoComplete="current-password"
        />
      </div>
      <div className="kvset-field">
        <label htmlFor="newPassword">New password</label>
        <input
          id="newPassword"
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          disabled={loading}
          className="kvset-input"
          autoComplete="new-password"
        />
        <div style={{ marginTop: 6 }}>
          <PasswordRequirements password={newPassword} email={email} firstName={firstName} lastName={lastName} />
        </div>
      </div>
      <div className="kvset-field">
        <label htmlFor="confirmPassword">Confirm new password</label>
        <input
          id="confirmPassword"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          disabled={loading}
          className="kvset-input"
          autoComplete="new-password"
        />
      </div>
      <button type="button" onClick={handleSendResetLink} disabled={loading} className="kvset-link" style={{ alignSelf: 'flex-start', fontSize: 12 }}>
        Forgot your current password? Email me a reset link
      </button>
      {TURNSTILE_ENABLED && (
        <TurnstileWidget key={captchaNonce} onToken={setCaptchaToken} onError={() => setCaptchaBroken(true)} action="account" />
      )}
      <div className="kvset-buttons">
        <button type="submit" className="kvset-btn is-accent" disabled={loading || !typed}>
          <BusyLabel busy={loading} doing="Saving…">Change password</BusyLabel>
        </button>
        <button type="button" onClick={onCancel} className="kvset-btn" disabled={loading}>Cancel</button>
      </div>
    </form>
  );
}
