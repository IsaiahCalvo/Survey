/**
 * AuthModal.jsx — sign-in / sign-up / SSO / password-reset modal.
 *
 * Named export `AuthModal` ({ isOpen, onClose, onDismiss, initialMode }); a single-form modal
 * with a `mode` switch (login / signup / confirm / sso / reset) wired to useAuth
 * (signIn, signUp, signInWithGoogle, signInWithSSO, resetPassword,
 * resendConfirmation). onDismiss (when present) lets unauthenticated users
 * continue without an account.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { hasCoarsePointer } from '../hooks/useCoarsePointer';
import { resendCooldownRemainingMs, passwordMeetsRequirements, authErrorMessage, EMAIL_NOT_CONFIRMED_MESSAGE, authAnswerWithin, authNoAnswerMessage, isAuthNoAnswer, AUTH_ASIDE_MS, SIGN_IN_ANSWER_MS } from './authFlow';
import PasswordRequirements from './PasswordRequirements';
import BusyLabel from './BusyLabel.jsx';
import TurnstileWidget, { TURNSTILE_ENABLED } from './TurnstileWidget';
import Icon from '../Icons';
import MotionPresence from './MotionPresence.jsx';
import './AuthModal.css';
import { isGoogleSignInHidden } from '../utils/accountPlatform';
import { isFeatureOn } from '../featureFlags.js';
import { companyDomainFrom, companySignInErrorMessage, clearCompanySignInRequired, companySignInOfferMessage, companySignInRequiredMessage, noteCompanySignInAttempt, peekCompanySignInRequired, takeCompanySignInFailure } from '../utils/companySignIn.js';
import { companySignInForEmail, ssoRequiredForEmail } from '../services/companyService.js';
import { termsAcceptance } from '../legal/legalVersions';
import { SUITE_ACCOUNT_NAME, SUITE_APPS_LINE } from '../suite/suiteName.js';
import { failureWords } from '../utils/failureWords.js';
import { usesAccountsPage } from '../utils/kalvoeAccounts.js';
import BrowserSignInWait from './BrowserSignInWait.jsx';
import AccountsHandOff from './AccountsHandOff.jsx';
import SecondStepForm from './SecondStepForm.jsx';
import { sessionNeedsSecondStep } from '../utils/secondStep.js';
import { isPasskeyCancel, passkeyErrorMessage, passkeyWay, passkeysAreOn } from '../services/passkeys.js';
import { browserKeepsNothing, KEEPS_NOTHING_MESSAGE } from '../utils/browserKeepsNothing.js';

const BROWSER_KEEPS_NOTHING = browserKeepsNothing();

// Each opening gets a fresh form, including the password fields and challenge.
// It leaves as it came: the card shrinks and the dim fades (MotionPresence).
// The wrapper is the element the presence marks; it draws no box of its own.
// On the apps' own web addresses signing in is a page of its own instead,
// accounts.kalvoe.com (`onLeave` runs just before the browser goes there).
export const AuthModal = props => (props.isOpen && usesAccountsPage() ? <AccountsHandOff {...props} /> : (
  <MotionPresence open={Boolean(props.isOpen)}>
    {props.isOpen ? <div className="auth-modal-presence" style={{ display: 'contents' }}><AuthForm {...props} /></div> : null}
  </MotionPresence>
));

// `page`: the form as a page of its own, on accounts.kalvoe.com
// (src/accounts/AccountsApp.jsx): nothing behind it to close back to.
// `brand` is what that page shows over the title.
export const AuthForm = ({ isOpen, onClose, onDismiss, initialMode = 'login', reason = '', page = false, brand = null, initialError = '', initialMessage = '' }) => {
  const [mode, changeMode] = useState(initialMode); // 'login', 'signup', 'confirm', 'sso', 'reset'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [ssoDomain, setSsoDomain] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError);
  const [message, setMessage] = useState(initialMessage);
  // Epoch-ms of the last confirmation email send (signUp counts as one) and
  // the seconds left on the resend cooldown, ticked down by the effect below.
  const [resendLastSentAt, setResendLastSentAt] = useState(0);
  const [resendRemaining, setResendRemaining] = useState(0);
  // Cloudflare Turnstile: token for the current attempt, a nonce to remount the
  // widget for a fresh single-use token, and a fail-open flag if it can't load.
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaNonce, setCaptchaNonce] = useState(0);
  const [captchaBroken, setCaptchaBroken] = useState(false);
  // Sign-up needs a clear "I agree" tick; the accepted Terms and Privacy dates
  // are stored with the account (user_metadata.terms_accepted).
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const modalRef = useRef(null);
  const noticeRef = useRef(null);
  const [presses, setPresses] = useState(0);

  const {
    signIn, signUp, signInWithGoogle, signInWithMicrosoft, signInWithSSO, signInWithPasskey, resetPassword, resendConfirmation,
    secondStep, proveSecondStep, enterRecoveryCode, leaveSecondStep,
  } = useAuth();
  // Passkeys show where this window has a way to one and the server takes them.
  const [passkeys, setPasskeys] = useState(false);
  useEffect(() => {
    let left = false;
    if (passkeyWay()) {
      passkeysAreOn({ url: import.meta.env?.VITE_SUPABASE_URL, publicKey: import.meta.env?.VITE_SUPABASE_ANON_KEY })
        .then((on) => { if (!left) setPasskeys(on); });
    }
    return () => { left = true; };
  }, []);
  // Beta (Nightly). Hidden in the iPhone and Android apps like Google, so
  // the stores never ask for Sign in with Apple.
  const [microsoftOn] = useState(() => isFeatureOn('microsoft-sign-in'));
  const showMicrosoft = microsoftOn && !isGoogleSignInHidden() && typeof signInWithMicrosoft === 'function';

  const handleClose = useCallback(() => {
    // If onDismiss is available (for non-authenticated users), use it
    // Otherwise use onClose (for authenticated users or when dismiss isn't available)
    if (onDismiss) {
      onDismiss();
    } else {
      onClose();
    }
  }, [onDismiss, onClose]);

  // Keyboard accessibility: Tab stays inside the dialog, Escape dismisses it,
  // focus opens on the first field and returns to the opener on close.
  // 2026-10-07 (phone loading): on a touch screen focus lands on the title
  // instead (data-autofocus below). The sheet opens by itself when the app
  // starts signed out, and focusing the email field there threw the phone
  // keyboard up over half the screen before anyone asked to type. A tap in the
  // field brings the keyboard as usual; a screen reader still starts inside.
  const focusTitleFirst = hasCoarsePointer();
  useFocusTrap(modalRef, isOpen && !page, { onEscape: handleClose });

  // Modes that hit a captcha-protected endpoint (signin / signup / recover).
  // Supabase checks the captcha on its SSO endpoint too, so company sign-in
  // needs a token just like password sign-in.
  const captchaMode = mode === 'login' || mode === 'signup' || mode === 'reset' || mode === 'sso';
  const resetCaptcha = () => {
    setCaptchaToken('');
    setCaptchaNonce((n) => n + 1);
  };

  // A new password and consent belong to one signup attempt. Never
  // carry either into another form or reuse a challenge for another action.
  const setMode = useCallback((next) => {
    changeMode(next);
    setPassword('');
    setConfirmPassword('');
    setAgreedToTerms(false);
    setMessage('');
    setError('');
    setCaptchaToken('');
    setCaptchaBroken(false);
  }, []);

  // On a small phone the button sits a screen below the message it brings, so
  // each press of it shows the message again.
  useEffect(() => {
    if (error || message) noticeRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error, message, presses]);

  useEffect(() => {
    if (!resendLastSentAt) return undefined;
    const update = () => {
      const remaining = Math.ceil(resendCooldownRemainingMs(resendLastSentAt, Date.now()) / 1000);
      setResendRemaining(remaining);
      return remaining;
    };
    if (update() === 0) return undefined;
    const intervalId = setInterval(() => {
      if (update() === 0) clearInterval(intervalId);
    }, 1000);
    return () => clearInterval(intervalId);
  }, [resendLastSentAt]);

  // Back from a company sign-in that failed: open on company sign-in and say
  // why, instead of the plain form with the reason hidden in the address.
  useEffect(() => {
    if (!isOpen) return;
    const failure = takeCompanySignInFailure();
    if (!failure) return;
    setMode('sso');
    if (failure.domain) setSsoDomain(failure.domain);
    setError(failure.message);
  }, [isOpen, setMode]);

  // Signed out because the company requires its own sign-in: open on
  // company sign-in and say why.
  useEffect(() => {
    if (!isOpen) return undefined;
    const domain = peekCompanySignInRequired();
    if (domain === null) return undefined;
    setMode('sso');
    if (domain) setSsoDomain(domain);
    setError(companySignInRequiredMessage(domain));
    return () => clearCompanySignInRequired();
  }, [isOpen, setMode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading || (mode === 'reset' && resendRemaining > 0)) return;
    setPresses((n) => n + 1);
    setError('');
    setMessage('');

    // Gate captcha-protected modes on a completed check. Fail open if Turnstile
    // itself couldn't load (captchaBroken) so a blocked CDN never locks anyone out.
    if (TURNSTILE_ENABLED && captchaMode && !captchaToken && !captchaBroken) {
      setError('Please complete the "I\'m human" check below, then try again.');
      return;
    }

    // No connection at all: say so at once.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError(authNoAnswerMessage(mode));
      return;
    }

    setLoading(true);
    const pressedAt = Date.now();

    try {
      if (mode === 'login') {
        // A company that requires SSO for this email's domain: steer to
        // company sign-in instead of trying the password.
        if (await authAnswerWithin(ssoRequiredForEmail(email), AUTH_ASIDE_MS).catch(() => false)) {
          const domain = companyDomainFrom(email);
          setMode('sso');
          setSsoDomain(domain);
          setError(companySignInRequiredMessage(domain));
          return;
        }
        try {
          const signedIn = await authAnswerWithin(signIn(email, password, captchaToken), SIGN_IN_ANSWER_MS - (Date.now() - pressedAt));
          // The card asks for the code now (secondStep, below).
          if (sessionNeedsSecondStep(signedIn?.session)) { setPassword(''); resetCaptcha(); return; }
        } catch (signInError) {
          if (isAuthNoAnswer(signInError)) throw signInError;
          // An email that isn't confirmed yet opens the page with the Resend
          // button: the first link may be lost or too old.
          if (authErrorMessage(signInError) === EMAIL_NOT_CONFIRMED_MESSAGE) {
            setMode('confirm');
            setError(EMAIL_NOT_CONFIRMED_MESSAGE);
            return;
          }
          // A work email whose company signs in with its own account usually
          // has no Survey password: move to company sign-in instead of
          // leaving "email and password don't match" on screen.
          if (await companySignInForEmail(email)) {
            const domain = companyDomainFrom(email);
            setMode('sso');
            setSsoDomain(domain);
            resetCaptcha();
            setError(companySignInOfferMessage(domain));
            return;
          }
          throw signInError;
        }
        onClose();
      } else if (mode === 'signup') {
        if (password !== confirmPassword) {
          setError('Passwords do not match');
          setLoading(false);
          return;
        }
        if (!passwordMeetsRequirements(password, { email, firstName, lastName })) {
          setError('Password does not meet requirements');
          setLoading(false);
          return;
        }
        if (!agreedToTerms) {
          setError('Tick the box to agree to the Terms of Service and Privacy Policy.');
          setLoading(false);
          return;
        }
        const data = await authAnswerWithin(signUp(email, password, {
          first_name: firstName,
          last_name: lastName,
          full_name: `${firstName} ${lastName}`,
          terms_accepted: termsAcceptance(),
        }, captchaToken));
        if (data?.session) {
          // Email confirmation is disabled server-side — the user is already
          // signed in, so there's no confirmation email to wait for.
          onClose();
        } else {
          // Stay on a persistent "check your email" panel instead of dropping
          // the user into the app unconfirmed. signUp already sent the first
          // confirmation email, so the resend cooldown starts now.
          setMode('confirm');
          setResendLastSentAt(Date.now());
        }
      } else if (mode === 'sso') {
        const domain = companyDomainFrom(ssoDomain);
        if (!domain) throw new Error('Enter your work email or company domain, like acme.com.');
        try {
          noteCompanySignInAttempt(domain);
          const going = await authAnswerWithin(signInWithSSO(domain, captchaToken));
          // The desktop app: the company's page is open in the browser.
          if ((await going?.finish)?.cancelled) resetCaptcha();
        } catch (ssoError) {
          if (isAuthNoAnswer(ssoError)) throw ssoError;
          throw new Error(companySignInErrorMessage(ssoError, domain));
        }
        // SSO will redirect, so no need to close modal
      } else if (mode === 'reset') {
        await authAnswerWithin(resetPassword(email, captchaToken));
        setMessage('If this account exists, check your email for a reset link.');
        setResendLastSentAt(Date.now());
        resetCaptcha();
      }
    } catch (err) {
      const msg = isAuthNoAnswer(err) ? authNoAnswerMessage(mode) : authErrorMessage(err);
      // Turnstile tokens are single-use; a failed attempt burns this one, so
      // always issue a fresh widget before the user retries.
      if (captchaMode) resetCaptcha();
      setError(/captcha|verification|human/i.test(msg)
        ? 'Verification failed — please redo the "I\'m human" check and try again.'
        : msg);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const result = await signInWithGoogle();
      // OAuth will redirect - if we get a URL, it means we need to navigate
      if (result?.url) {
        // In Electron, the navigation is handled by the main process
        // Just wait a moment for the redirect to happen
        // Don't set loading to false - let the redirect happen
        // The modal will close when auth state changes
      } else {
        // No redirect URL means it might have completed immediately (unlikely for OAuth)
        setLoading(false);
      }
    } catch (err) {
      console.error('Google sign-in error:', err);
      setError(failureWords('Failed to sign in with Google. Please try again.', err));
      setLoading(false);
    }
  };

  const handleMicrosoftSignIn = async () => {
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const result = await signInWithMicrosoft();
      // The browser leaves for Microsoft; keep the spinner until it does.
      if (!result?.url) setLoading(false);
    } catch (err) {
      console.error('Microsoft sign-in error:', err);
      setError(authErrorMessage(err) || 'Could not sign in with Microsoft. Please try again.');
      setLoading(false);
    }
  };

  const handlePasskeySignIn = async () => {
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const result = await signInWithPasskey(captchaToken);
      if (!result?.cancelled) onClose();
    } catch (err) {
      if (!isPasskeyCancel(err)) setError(isAuthNoAnswer(err) ? authNoAnswerMessage('login') : passkeyErrorMessage(err));
    } finally {
      if (captchaToken) resetCaptcha();
      setLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    setError('');
    setMessage('');
    setLoading(true);
    try {
      await resendConfirmation(email);
      setResendLastSentAt(Date.now());
      setMessage('Confirmation email sent! Check your inbox.');
    } catch (err) {
      setError(failureWords('Failed to resend confirmation email', err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={page ? 'auth-modal-overlay auth-page' : 'auth-modal-overlay'} onClick={page ? undefined : handleClose}>
      <div
        className="auth-modal"
        ref={modalRef}
        role={page ? 'main' : 'dialog'}
        aria-modal={page ? undefined : 'true'}
        aria-labelledby="auth-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        {page ? brand : (
          <button className="auth-modal-close" onClick={handleClose} aria-label="Close">
            <Icon name="close" size={13} />
          </button>
        )}

        {secondStep ? (
          <>
            <div className="auth-modal-header">
              <h2 id="auth-modal-title">Enter your code</h2>
              <p className="auth-modal-subtitle">Two-step sign-in is on for {secondStep.user?.email}</p>
            </div>
            <SecondStepForm
              onCode={async (code) => { await proveSecondStep(code); onClose(); }}
              onRecoveryCode={async (code) => { await enterRecoveryCode(code); onClose(); }}
              onLeave={leaveSecondStep}
            />
          </>
        ) : (<>
        <div className="auth-modal-header">
          <h2
            id="auth-modal-title"
            tabIndex={focusTitleFirst ? -1 : undefined}
            data-autofocus={focusTitleFirst ? '' : undefined}
          >
            {mode === 'login' && (page ? 'Sign in' : 'Welcome back')}
            {mode === 'signup' && (page ? `Create your ${SUITE_ACCOUNT_NAME}` : 'Create account')}
            {mode === 'confirm' && 'Check your email'}
            {mode === 'sso' && 'Company sign-in'}
            {mode === 'reset' && 'Reset password'}
          </h2>
          <p className="auth-modal-subtitle">
            {mode === 'login' && (page ? `One ${SUITE_ACCOUNT_NAME} for ${SUITE_APPS_LINE}` : `Sign in to your ${SUITE_ACCOUNT_NAME}`)}
            {mode === 'signup' && (page ? `Free, and it works in ${SUITE_APPS_LINE}` : `One free ${SUITE_ACCOUNT_NAME} for ${SUITE_APPS_LINE}`)}
            {mode === 'confirm' && 'Verify your account to finish signing up'}
            {mode === 'sso' && 'Sign in with your company credentials'}
            {mode === 'reset' && 'We\'ll send you a password reset link'}
          </p>
        </div>

        <BrowserSignInWait />
        {(error || BROWSER_KEEPS_NOTHING) && <div ref={noticeRef} role="alert" className="auth-error">{error || KEEPS_NOTHING_MESSAGE}</div>}
        {(message || (mode === 'login' && !error && reason)) && (
          <div ref={noticeRef} role="status" className="auth-message">{message || reason}</div>
        )}

        {mode === 'confirm' && (
          <div className="auth-form">
            <p style={{ fontSize: '14px', lineHeight: 1.5, margin: '0 0 12px' }}>
              We sent a confirmation link to <strong>{email}</strong>.
              Click the link in that email to verify your account, then sign in.
            </p>
            <p style={{ fontSize: '13px', lineHeight: 1.5, margin: '0 0 12px', color: 'var(--text-3)' }}>
              No email? You may already have a {SUITE_ACCOUNT_NAME}.{' '}
              <button type="button" className="auth-link-btn" onClick={() => setMode('login')} disabled={loading}>Sign in</button>
              {' '}or{' '}
              <button type="button" className="auth-link-btn" onClick={() => setMode('reset')} disabled={loading}>reset your password</button>.
            </p>
            <button
              type="button"
              className="auth-submit-btn"
              onClick={handleResendConfirmation}
              disabled={loading || resendRemaining > 0}
            >
              <BusyLabel busy={loading} doing="Sending the email…">
                {resendRemaining > 0 ? `Resend available in ${resendRemaining}s` : 'Resend confirmation email'}
              </BusyLabel>
            </button>
          </div>
        )}

        {mode !== 'confirm' && (
        <form onSubmit={handleSubmit} className="auth-form" autoComplete="on">
          {mode !== 'sso' && (
            <div className="auth-form-group">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                name="username"
                autoComplete="username"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
                autoFocus={page && !focusTitleFirst}
                disabled={loading}
              />
            </div>
          )}

          {mode === 'signup' && (
            // First and last name share a row on a wide card, so the sign-up
            // form fits a laptop screen; a phone stacks them again.
            <div className="auth-name-row">
              <div className="auth-form-group">
                <label htmlFor="firstName">First name</label>
                <input
                  id="firstName"
                  type="text"
                  name="given-name"
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="John"
                  required
                  disabled={loading}
                />
              </div>

              <div className="auth-form-group">
                <label htmlFor="lastName">Last name</label>
                <input
                  id="lastName"
                  type="text"
                  name="family-name"
                  autoComplete="family-name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Doe"
                  required
                  disabled={loading}
                />
              </div>
            </div>
          )}

          {(mode === 'login' || mode === 'signup') && (
            <div className={`auth-form-group${mode === 'login' ? ' has-forgot' : ''}`}>
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                name="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={loading}
              />
              {mode === 'login' && (
                // "Forgot password?" sits on the Password label's row, by the
                // field it's about, not at the foot under "Create an account".
                // It comes after the field in the page, so Tab reaches the
                // password before it.
                <button
                  type="button"
                  onClick={() => setMode('reset')}
                  disabled={loading} className="auth-forgot-link"
                >
                  Forgot password?
                </button>
              )}
              {mode === 'signup' && (
                <div style={{ marginTop: 6 }}>
                  <PasswordRequirements password={password} email={email} firstName={firstName} lastName={lastName} inline />
                </div>
              )}
            </div>
          )}

          {mode === 'signup' && (
            <div className="auth-form-group">
              <label htmlFor="confirmPassword">Confirm password</label>
              <input
                id="confirmPassword"
                type="password"
                name="confirm-password"
                autoComplete="new-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                disabled={loading}
              />
            </div>
          )}

          {mode === 'sso' && (
            <div className="auth-form-group">
              <label htmlFor="ssoDomain">Work email or company domain</label>
              <input
                id="ssoDomain"
                type="text"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                value={ssoDomain}
                onChange={(e) => setSsoDomain(e.target.value)}
                placeholder="you@company.com"
                required
                disabled={loading}
              />
            </div>
          )}

          {mode === 'sso' && (
            <p className="auth-terms-note">
              By continuing you agree to the{' '}
              <a href="https://kalvoe.com/terms" target="_blank" rel="noreferrer">Terms of Service</a>
              {' '}and{' '}
              <a href="https://kalvoe.com/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.
            </p>
          )}

          {mode === 'signup' && (
            <label className="auth-terms">
              <input
                type="checkbox"
                checked={agreedToTerms}
                onChange={(e) => setAgreedToTerms(e.target.checked)}
                disabled={loading}
                data-auth-terms
              />
              <span>
                I agree to the{' '}
                <a href="https://kalvoe.com/terms" target="_blank" rel="noreferrer">Terms of Service</a>
                {' '}and{' '}
                <a href="https://kalvoe.com/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.
              </span>
            </label>
          )}

          {captchaMode && (
            <TurnstileWidget
              key={mode + ":" + captchaNonce}
              onToken={setCaptchaToken}
              onError={() => setCaptchaBroken(true)}
              action={mode}
            />
          )}

          <button type="submit" className="auth-submit-btn" disabled={loading || (mode === 'reset' && resendRemaining > 0)}>
            <BusyLabel
              busy={loading}
              doing={mode === 'login' ? 'Signing in…' : mode === 'signup' ? 'Creating account…' : mode === 'sso' ? 'Continuing…' : 'Sending link…'}
            >
              {mode === 'reset' && resendRemaining > 0 ? `Resend available in ${resendRemaining}s`
                : (mode === 'login' ? 'Sign in' : mode === 'signup' ? 'Create account' : mode === 'sso' ? 'Continue with SSO' : 'Send reset link')}
            </BusyLabel>
          </button>
        </form>
        )}

        {(mode === 'login' || (mode === 'signup' && !isGoogleSignInHidden())) && (
          <>
            <div className="auth-divider">
              <span>or</span>
            </div>

            {passkeys && mode === 'login' && (
              <button
                type="button"
                className="auth-google-btn"
                onClick={handlePasskeySignIn}
                disabled={loading}
              >
                <Icon name="passkey" size={18} />
                Sign in with a passkey
              </button>
            )}

            {!isGoogleSignInHidden() && (
              <button
                type="button"
                className="auth-google-btn"
                onClick={handleGoogleSignIn}
                disabled={loading}
              >
                <Icon name="google" size={18} />
                Continue with Google
              </button>
            )}

            {showMicrosoft && (
              <button
                type="button"
                className="auth-google-btn"
                onClick={handleMicrosoftSignIn}
                disabled={loading}
              >
                <Icon name="microsoft" size={18} />
                Continue with Microsoft
              </button>
            )}

            {!isGoogleSignInHidden() && (
              <p className="auth-terms-note">
                {`By continuing with ${showMicrosoft ? 'Google or Microsoft' : 'Google'} you agree to the `}
                <a href="https://kalvoe.com/terms" target="_blank" rel="noreferrer">Terms of Service</a>
                {' '}and{' '}
                <a href="https://kalvoe.com/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.
              </p>
            )}

            {mode === 'login' && (
              <button
                type="button"
                className="auth-sso-link"
                onClick={() => setMode('sso')}
                disabled={loading}
              >
                Sign in with company SSO
              </button>
            )}
          </>
        )}

        <div className="auth-footer">
          {mode === 'login' && (
            <>
              <p>
                Don't have an account?{' '}
                <button
                  type="button"
                  onClick={() => setMode('signup')}
                  disabled={loading} className="auth-link-btn"
                >
                  Create an account
                </button>
              </p>
            </>
          )}

          {mode === 'signup' && (
            <p>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => setMode('login')}
                disabled={loading} className="auth-link-btn"
              >
                Sign in
              </button>
            </p>
          )}

          {mode === 'confirm' && (
            <>
              <p>
                Wrong address?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setEmail('');
                  }}
                  disabled={loading} className="auth-link-btn"
                >
                  Use a different email
                </button>
              </p>
              <button
                type="button"
                onClick={() => setMode('login')}
                disabled={loading} className="auth-link-btn"
              >
                ← Back to sign in
              </button>
            </>
          )}

          {(mode === 'sso' || mode === 'reset') && (
            <p>
              <button
                type="button"
                onClick={() => setMode('login')}
                disabled={loading} className="auth-link-btn"
              >
                ← Back to sign in
              </button>
            </p>
          )}
        </div>
        </>)}

        {onDismiss && (
          <div className="auth-dismiss">
            <button type="button" onClick={onDismiss} className="auth-dismiss-btn">
              Continue without an account
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
