/* Account-flow: `/reset-password` landing page for Supabase recovery links.
 *
 * AuthContext.resetPassword() emails a link that redirects here. supabase-js
 * (detectSessionInUrl: true) exchanges the link's code for a session during
 * client boot, so this page just waits for the AuthProvider to finish booting
 * and derives its phase from whether a session materialized:
 *   checking  → validating the link / waiting for the recovery session.
 *   ready     → session present; show new-password + confirm form.
 *   success   → password updated; "Back to Survey" CTA.
 *   invalid   → no session (expired/used/mistyped link); offer to email a
 *               fresh link via resetPassword().
 *   link-sent → fresh reset link sent.
 *
 * All supabase.auth traffic goes through AuthContext (updatePassword /
 * resetPassword) — this page never imports the client directly. Card styling
 * mirrors src/home/InviteAcceptPage.jsx.
 */
import { useContext, useEffect, useState } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import { RECOVERY_SESSION_GRACE_MS, cameFromOtherEmailLink, recoveryLinkAtBoot, resolveRecoveryPhase, validateNewPassword } from './authFlow';
import BusyLabel from './BusyLabel.jsx';
import PasswordRequirements from './PasswordRequirements';
import TurnstileWidget, { TURNSTILE_ENABLED } from './TurnstileWidget';
import SecondStepForm from './SecondStepForm.jsx';
import { C } from '../uiPalette';
import './ResetPasswordPage.css';
import '../home/lonePage.css';
import { failureWords } from '../utils/failureWords.js';


// A touch screen skips the New password autoFocus, so the phone keyboard
// doesn't pop up before the person has read the card (#2392).
function touchScreen() {
  try { return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse), (hover: none)').matches === true; } catch { return false; }
}

function goHome() {
  if (typeof window !== 'undefined') window.location.assign('/');
}

// `productName` and `onLeave`: on accounts.kalvoe.com the page belongs to all
// three apps and goes back to the one the person came from.
export default function ResetPasswordPage({ productName = 'Survey', backLabel = 'Back to Survey', onLeave = goHome }) {
  const auth = useContext(AuthContext) || {};
  // `secondStep`: the link worked, and the account also wants the code from the
  // authenticator app before the password may change (KAL-1086).
  const { session, secondStep, proveSecondStep, enterRecoveryCode, loading, updatePassword, resetPassword } = auth;

  const [settled, setPhase] = useState('checking'); // checking | ready | success | invalid | link-sent
  const phase = settled === 'checking' && secondStep ? 'code' : settled;
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resendEmail, setResendEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [graceElapsed, setGraceElapsed] = useState(false);
  const [linkInUrl] = useState(recoveryLinkAtBoot);
  // A late confirm link lands here too (main.jsx), so the words can't say
  // "reset link" to somebody who just made an account.
  const [otherLink] = useState(() => typeof window !== 'undefined' && cameFromOtherEmailLink(window.location.search));
  // Cloudflare Turnstile — the "request a new link" call hits /recover, a
  // captcha-protected endpoint. Set-new-password (updateUser) is not gated.
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaNonce, setCaptchaNonce] = useState(0);
  const [captchaBroken, setCaptchaBroken] = useState(false);

  // Start the grace clock only once the AuthProvider finished booting — the
  // boot itself (which performs the URL code exchange) can take arbitrarily
  // long on a cold connection.
  useEffect(() => {
    if (loading || graceElapsed || secondStep) return undefined;
    const timer = setTimeout(() => setGraceElapsed(true), RECOVERY_SESSION_GRACE_MS);
    return () => clearTimeout(timer);
  }, [loading, graceElapsed, secondStep]);

  // Derive checking → ready | invalid. Only ever moves forward out of
  // 'checking' so a submit-side phase (success / link-sent) is never clobbered
  // by a late auth event.
  useEffect(() => {
    const next = resolveRecoveryPhase({
      hasSession: !!session,
      bootFinished: !loading,
      graceElapsed,
      linkInUrl,
    });
    if (next !== 'checking') {
      setPhase((prev) => (prev === 'checking' ? next : prev));
    }
  }, [session, loading, graceElapsed, linkInUrl]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationError = validateNewPassword(password, confirmPassword, { email: session?.user?.email });
    if (validationError) {
      setError(validationError);
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await updatePassword(password);
      setPhase('success');
    } catch (err) {
      setError(failureWords('Failed to update password', err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestNewLink = async (e) => {
    e.preventDefault();
    if (!resendEmail) {
      setError('Enter your email address to request a new link');
      return;
    }
    if (TURNSTILE_ENABLED && !captchaToken && !captchaBroken) {
      setError('Please complete the "I\'m human" check below, then try again.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await resetPassword(resendEmail, captchaToken);
      setPhase('link-sent');
    } catch (err) {
      setCaptchaToken(''); setCaptchaNonce((n) => n + 1); // single-use token spent
      const rmsg = (err?.message || '').toLowerCase();
      setError(/captcha|verification|human/.test(rmsg)
        ? 'Verification failed — please redo the "I\'m human" check and try again.'
        : (err?.message || 'Failed to send a new reset link'));
    } finally {
      setSubmitting(false);
    }
  };

  const heading = (() => {
    switch (phase) {
      case 'checking': return otherLink ? 'Checking your link…' : 'Checking your reset link…';
      case 'code': return 'Enter your code';
      case 'ready': return 'Choose a new password';
      case 'success': return 'Password updated';
      case 'link-sent': return 'New link sent';
      case 'invalid':
      default: return otherLink ? 'This link is no longer valid' : 'This reset link is no longer valid';
    }
  })();

  const description = (() => {
    switch (phase) {
      case 'checking': return otherLink ? 'One moment…' : 'Validating your password reset link. One moment…';
      case 'code': return `Two-step sign-in is on for ${secondStep.user?.email}. Enter the code first, then choose a new password.`;
      case 'ready': return `Set a new password${session?.user?.email ? ` for ${session.user.email}` : ''}. You'll stay signed in after saving.`;
      case 'success': return 'Your password has been changed. Use it the next time you sign in.';
      case 'link-sent': return `If an account exists for ${resendEmail}, a ${otherLink ? 'new' : 'fresh reset'} link is on its way. Check your email.`;
      case 'invalid':
      default: return otherLink
        ? 'It may have expired or already been used. If you already confirmed your email, go back and sign in. If not, enter your email and we\'ll send a link that confirms it and lets you choose a password.'
        : 'The link may have expired or already been used. Enter your email and we\'ll send you a new one.';
    }
  })();

  // The colour of the card's status bar only (as on the invite page). Buttons
  // never take it: the main button is always the accent, with its own hover
  // and press, from hub.css (#2390).
  const accent = (() => {
    if (phase === 'success' || phase === 'link-sent') return C.good;
    if (phase === 'invalid') return C.danger;
    return C.gold;
  })();

  return (
    <div
      data-reset-password-page="true"
      data-lone-page="true"
      style={{
        position: 'fixed', inset: 0, background: C.bg, color: C.ink,
        fontFamily: 'var(--font-ui)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '24px',
      }}
    >
      <div
        style={{
          width: 460, maxWidth: '94vw', background: C.card,
          border: `1px solid ${C.rule}`, borderRadius: 'var(--radius-dialog)',
          boxShadow: 'var(--shadow-dialog)', overflow: 'hidden',
        }}
        data-reset-password-phase={phase}
      >
        <div style={{ padding: '20px 22px 14px', borderBottom: `1px solid ${C.rule}`, display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ width: 4, height: 32, background: accent, borderRadius: 2, flex: 'none' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, color: C.muted, fontWeight: 600 }}>{`${productName} · ${otherLink ? 'Email link' : 'Reset password'}`}</div>
            <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.015em', marginTop: 4 }}>{heading}</div>
          </div>
        </div>

        <div style={{ padding: '18px 22px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ color: C.inkSoft, fontSize: 13, lineHeight: 1.5 }}>{description}</div>

          {error && (
            <div style={{ background: 'var(--alert-danger-bg)', border: 'var(--alert-danger-border)', borderRadius: 'var(--alert-radius)', padding: '8px 10px', color: C.ink, fontSize: 12 }}>
              {error}
            </div>
          )}

          {phase === 'code' && <SecondStepForm onCode={proveSecondStep} onRecoveryCode={enterRecoveryCode} />}

          {phase === 'ready' && (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={labelStyle()}>
                New password
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  disabled={submitting}
                  autoFocus={!touchScreen()}
                  style={inputStyle()}
                />
              </label>
              <PasswordRequirements password={password} email={session?.user?.email} theme={C} />
              <label style={labelStyle()}>
                Confirm new password
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  disabled={submitting}
                  style={inputStyle()}
                />
              </label>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
                <button type="button" onClick={onLeave} disabled={submitting} className="hub-btn">Cancel</button>
                <button type="submit" disabled={submitting} className="hub-btn hub-btn--primary" data-reset-main="true">
                  <BusyLabel busy={submitting} doing="Saving…">Set new password</BusyLabel>
                </button>
              </div>
            </form>
          )}

          {phase === 'invalid' && (
            <form onSubmit={handleRequestNewLink} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={labelStyle()}>
                Email
                <input
                  type="email"
                  value={resendEmail}
                  onChange={(e) => setResendEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  disabled={submitting}
                  style={inputStyle()}
                />
              </label>
              {TURNSTILE_ENABLED && (
                <TurnstileWidget
                  key={captchaNonce}
                  onToken={setCaptchaToken}
                  onError={() => setCaptchaBroken(true)}
                  action="recover"
                />
              )}
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
                <button type="button" onClick={onLeave} disabled={submitting} className="hub-btn">{backLabel}</button>
                <button type="submit" disabled={submitting} className="hub-btn hub-btn--primary" data-reset-main="true">
                  <BusyLabel busy={submitting} doing="Sending…">Request a new link</BusyLabel>
                </button>
              </div>
            </form>
          )}

          {(phase === 'success' || phase === 'link-sent') && (
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
              <button type="button" onClick={onLeave} className="hub-btn hub-btn--primary" data-reset-main="true">{backLabel}</button>
            </div>
          )}

          {phase === 'checking' && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <span style={{ color: C.muted, fontSize: 12 }}>Loading…</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function labelStyle() {
  return {
    display: 'flex', flexDirection: 'column', gap: 6,
    color: C.muted, fontSize: 11, fontWeight: 500,
  };
}

// A text field's edge is the only thing saying "type here", so it takes the
// identifying rule (tokens.css revision 4 allows it on inputs). Keyboard
// focus shows on that box: ResetPasswordPage.css (#2392).
function inputStyle() {
  return {
    background: C.bg, color: C.ink, border: `1px solid ${C.ruleStrong}`,
    borderRadius: 6, padding: '8px 10px', fontSize: 13,
    fontFamily: 'inherit',
  };
}
