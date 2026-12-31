// src/components/collab/ReSignInModal.jsx
// Phase 28 — Inline re-sign-in form on document page.
// Source: .planning/phases/28-transport-spike-auth-validator/28-UI-SPEC.md
//         Component Inventory section 2.
//
// UX: when the silent token refresh fails (password changed elsewhere, account locked,
// refresh token revoked), this modal pops INLINE on the document page. After successful
// re-sign-in the user is still on the same document — they don't get bounced back to the
// dashboard or login screen. Per CONTEXT.md decision: "don't make them lose their place."
//
// Why not extend AuthModal.jsx:
//   - AuthModal is fullscreen position:fixed at z-index:10000 — covers the document
//     the user is trying to keep their place in (defeats CONTEXT decision)
//   - AuthModal carries 4 modes (login/signup/SSO/reset) that are wrong for re-sign-in
//   - Refactoring AuthModal is out of scope; not in DO NOT CHANGE allowlist but expansive
//
// Hard contract (UI-SPEC anti-UI departures from typical modal etiquette):
//   - ESC key is a NO-OP (modal is non-dismissible — must commit to re-sign-in)
//   - Click outside is a NO-OP (no scrim layer anyway)
//   - The only ways out are successful sign-in OR closing the document via
//     "Use Google, Microsoft or another account"

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { resendCooldownRemainingMs } from '../authFlow.js';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import TurnstileWidget, { TURNSTILE_ENABLED } from '../TurnstileWidget';
import { openAccountsWindow, usesAccountsPage } from '../../utils/kalvoeAccounts.js';
import BusyLabel from '../BusyLabel.jsx';
import './ReSignInModal.css';

/**
 * Inline re-sign-in modal — mounts on the document page (NOT fullscreen).
 *
 * @param {object} props
 * @param {boolean} props.isOpen
 * @param {() => void} [props.onSignedIn]      Fires after successful re-sign-in
 * @param {() => void} [props.onCloseDocument] Fires when user picks "Use Google, Microsoft or another account"
 * @param {string|null} [props.prefillEmail]   Pre-fills the email input (current auth.user.email if available)
 */
export function ReSignInModal(props) {
  // Leave no password, pending callback or single-use challenge behind on close.
  if (!props.isOpen) return null;
  if (usesAccountsPage()) return <ReSignInWindow {...props} />;
  return <ReSignInForm key={props.prefillEmail || ''} {...props} />;
}

// On the apps' own web addresses the password goes in on the one Kal Voe
// sign-in page, in a small window over the document. AuthContext takes the new
// sign-in from the shared cookie, and the auth bridge closes this card.
function ReSignInWindow({ onCloseDocument }) {
  const dialogRef = useRef(null);
  const [opened, setOpened] = useState(false);
  useFocusTrap(dialogRef, true);
  return (
    <div className="re-signin-modal" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="re-signin-heading">
      <h2 id="re-signin-heading" className="re-signin-modal__heading">Sign back in</h2>
      <p className="re-signin-modal__subtitle">
        {opened
          ? 'Finish signing in in the small window. This card closes when you are done.'
          : "We'll bring you right back to where you left off. Your edits are safe on this device."}
      </p>
      <button type="button" className="re-signin-modal__cta" onClick={() => setOpened(openAccountsWindow())}>
        {opened ? 'Open the window again' : 'Sign in'}
      </button>
      <div className="re-signin-modal__secondary">
        <button type="button" className="re-signin-modal__link-secondary" onClick={() => onCloseDocument?.()}>
          Close the document
        </button>
      </div>
    </div>
  );
}

function ReSignInForm({ isOpen, onSignedIn, onCloseDocument, prefillEmail }) {
  const { signIn, resetPassword, user } = useAuth();
  const accountId = user?.id;
  const [recovering, setRecovering] = useState(false);
  const [sentAt, setSentAt] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const pending = useRef(null);
  const [email, setEmail] = useState(prefillEmail || '');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorCode, setErrorCode] = useState(null);
  const [notice, setNotice] = useState(null);
  // Cloudflare Turnstile — token for this attempt, nonce to remount for a fresh
  // single-use token, fail-open flag if the widget can't load.
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaNonce, setCaptchaNonce] = useState(0);
  const [captchaBroken, setCaptchaBroken] = useState(false);
  const passwordRef = useRef(null);
  const emailRef = useRef(null);
  const dialogRef = useRef(null);

  const refreshChallenge = () => {
    setCaptchaToken('');
    setCaptchaBroken(false);
    setCaptchaNonce(n => n + 1);
  };

  const changeMode = (recover) => {
    setRecovering(recover);
    setPassword('');
    setNotice(null);
    setErrorCode(null);
    refreshChallenge();
  };

  useLayoutEffect(() => () => { pending.current = null; }, []);

  // A reset request must never post its status into another account's form.
  // A successful sign-in can itself update the session before signIn resolves.
  const account = useRef(accountId);
  useLayoutEffect(() => {
    if (account.current === accountId) return;
    account.current = accountId;
    if (pending.current?.login) return;
    pending.current = null;
    setSubmitting(false);
    setSentAt(0);
    setRemaining(0);
    setEmail('');
    changeMode(false);
  }, [accountId]);

  useEffect(() => {
    (recovering || !emailRef.current?.value ? emailRef : passwordRef).current?.focus();
  }, [recovering, accountId]);

  useEffect(() => {
    if (!sentAt) return;
    const id = setInterval(() => {
      const seconds = Math.ceil(resendCooldownRemainingMs(sentAt, Date.now()) / 1000);
      setRemaining(seconds);
      if (!seconds) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [sentAt]);

  // Accessibility: Tab stays inside the dialog and focus returns to whatever was
  // focused before the session expired. autoFocus is off — the effect above owns
  // the initial focus (email vs password), and no onEscape because this modal is
  // non-dismissible.
  useFocusTrap(dialogRef, isOpen, { autoFocus: false });

  // UX: ESC is a deliberate NO-OP. Modal is non-dismissible per UI-SPEC.
  // The only ways out are successful sign-in OR clicking "Sign in with a different
  // account" (which calls onCloseDocument). Bailing without re-auth would loop the
  // user right back to the login_expiry_failure banner — it would be a fake escape.
  // Do NOT add an Escape handler that closes.
  useEffect(() => {
    if (!isOpen) return;
    const noOpEsc = (e) => {
      if (e.key === 'Escape') e.preventDefault();
    };
    window.addEventListener('keydown', noOpEsc);
    return () => window.removeEventListener('keydown', noOpEsc);
  }, [isOpen]);

  const canSubmit = !!email.trim() && !submitting && (recovering ? !remaining : !!password);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canSubmit || pending.current) return;
    // Gate on a completed captcha; fail open if Turnstile itself couldn't load.
    if (TURNSTILE_ENABLED && !captchaToken && !captchaBroken) {
      setErrorCode('captcha');
      return;
    }
    const request = { login: !recovering };
    pending.current = request;
    setSubmitting(true);
    setErrorCode(null);
    setNotice(null);
    try {
      if (recovering) {
        const address = email.trim();
        await resetPassword(address, captchaToken);
        if (pending.current !== request) return;
        const now = Date.now();
        setSentAt(now);
        setRemaining(Math.ceil(resendCooldownRemainingMs(now, now) / 1000));
        setNotice(`If an account exists for ${address}, a reset link is on its way. Check your email, then sign back in here.`);
        refreshChallenge();
      } else {
        const result = await signIn(email.trim(), password, captchaToken);
        if (pending.current !== request) return;
        if (account.current !== accountId && account.current !== result?.user?.id) {
          setEmail('');
          changeMode(false);
          return;
        }
        onSignedIn?.();
      }
    } catch (err) {
      if (pending.current !== request) return;
      if (account.current !== accountId) {
        setEmail('');
        changeMode(false);
        return;
      }
      refreshChallenge();
      const msg = (err?.message || '').toLowerCase();
      if (msg.includes('captcha') || msg.includes('verification') || msg.includes('human')) {
        setErrorCode('captcha');
      } else if (msg.includes('network') || err?.name === 'TypeError' || msg.includes('fetch')) {
        // UX: network failure — the server is unreachable. Tells the user to
        // check their connection rather than blaming their credentials.
        setErrorCode('network');
      } else if (recovering) {
        setErrorCode('reset');
      } else if (msg.includes('locked') || msg.includes('disabled')) {
        // UX: account locked — admin contact path; user can't self-recover.
        setErrorCode('account_locked');
      } else {
        // UX: default — bad password is the most common reason. The copy says
        // "email and password don't match" rather than blaming just the
        // password (could be a typo'd email too).
        setErrorCode('bad_password');
      }
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setSubmitting(false);
      }
    }
  };

  // UX: error message is decoupled from raw error so the copy is editable
  // here (not at every catch site). All three strings come from UI-SPEC verbatim.
  const errorMessage = (() => {
    if (errorCode === 'reset') return "We couldn't send the reset link. Check the email address and try again.";
    if (errorCode === 'bad_password') return "That email and password don't match. Try again.";
    if (errorCode === 'network') return "We couldn't reach the server. Check your connection and try again.";
    if (errorCode === 'account_locked') return "This account is locked. Contact your administrator.";
    if (errorCode === 'captcha') return 'Please complete the "I\'m human" check below, then try again.';
    return null;
  })();

  return (
    <div
      className="re-signin-modal"
      ref={dialogRef}
      // dialog + aria-modal so assistive tech treats this as a modal even
      // though there's no scrim layer — matches UI-SPEC accessibility contract.
      role="dialog"
      aria-modal="true"
      aria-labelledby="re-signin-heading"
    >
      <h2 id="re-signin-heading" className="re-signin-modal__heading">{recovering ? 'Reset password' : 'Sign back in'}</h2>
      <p className="re-signin-modal__subtitle">
        {recovering
          ? 'Enter your account email to get a reset link. Your document will stay open.'
          : "We'll bring you right back to where you left off. Your edits are safe on this device."}
      </p>
      {errorMessage && (
        // UX: role="alert" so screen readers announce the error immediately
        // when it appears. aria-live is implicit on role="alert".
        <div className="re-signin-modal__error" role="alert">{errorMessage}</div>
      )}
      {notice && (
        // UX: informational inline banner (gold status style per
        // docs/design/design.md) — replaces the old native alert().
        <div className="re-signin-modal__notice" role="status">{notice}</div>
      )}
      <form onSubmit={handleSubmit} className="re-signin-modal__form">
        <label className="re-signin-modal__label" htmlFor="re-signin-email">Email</label>
        <input
          id="re-signin-email"
          ref={emailRef}
          type="email"
          className="re-signin-modal__input"
          value={email}
          onChange={(e) => { setEmail(e.target.value); setNotice(null); setErrorCode(null); }}
          disabled={submitting}
          // autoComplete cue: the password manager should treat this as a current
          // sign-in (not a new account / signup). Browser's saved credential
          // suggestions appear under the email field.
          autoComplete="email"
        />
        {!recovering && (<>
          <label className="re-signin-modal__label" htmlFor="re-signin-password">Password</label>
          <input
            id="re-signin-password"
            ref={passwordRef}
            type="password"
            className="re-signin-modal__input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
            autoComplete="current-password"
          />
        </>)}
        {TURNSTILE_ENABLED && (
          <TurnstileWidget
            key={captchaNonce}
            onToken={setCaptchaToken}
            onError={() => setCaptchaBroken(true)}
            action={recovering ? 'recover' : 'resignin'}
          />
        )}
        <button
          type="submit"
          className="re-signin-modal__cta"
          disabled={!canSubmit}
        >
          <BusyLabel busy={submitting} doing={recovering ? 'Sending…' : 'Signing in…'}>
            {recovering
              ? (remaining ? `Resend available in ${remaining}s` : 'Send reset link')
              : 'Sign in'}
          </BusyLabel>
        </button>
      </form>
      <div className="re-signin-modal__secondary">
        <button
          type="button"
          className="re-signin-modal__link-primary"
          style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
          disabled={submitting}
          onClick={() => changeMode(!recovering)}
        >
          {recovering ? 'Back to sign in' : 'Forgot password?'}
        </button>
        <button
          type="button"
          className="re-signin-modal__link-secondary"
          onClick={() => {
            pending.current = null;
            onCloseDocument?.();
          }}
        >
          {/* UX: last-resort exit. Closes the document so the user can pick a
              different account from the dashboard. Closing here is fine — the
              document is unsaved-state-safe via Phase 27 IndexedDB persistence. */}
          Use Google, Microsoft or another account
        </button>
      </div>
    </div>
  );
}

export default ReSignInModal;
