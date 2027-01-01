// Opening a guest link (Nightly, flag 'guest-links'): /?guest=<secret>.
// Someone with no account types a name and agrees to the terms; Survey signs
// them in as an anonymous guest (a Turnstile check first, as for any sign-in)
// and opens the shared document. Someone already signed in just opens it.
// While a guest, a small badge says so and offers to leave.
import { useEffect, useRef, useState } from 'react';
import { withHumanCheck } from '../utils/humanCheck.js';
import TurnstileWidget, { TURNSTILE_ENABLED } from '../components/TurnstileWidget';
import { GUEST_NAME_MAX, GUEST_LINK_PARAM, GUEST_PASSWORD_MAX, cleanGuestName, redeemGuestLink } from '../services/guestLinks.js';
import './guestLinks.css';
import { failureWords } from '../utils/failureWords.js';
import BusyLabel from '../components/BusyLabel';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';

function openDocument(documentId) {
  const url = new URL(window.location.href);
  url.searchParams.delete(GUEST_LINK_PARAM);
  url.searchParams.set('docId', documentId);
  window.location.replace(`${url.pathname}${url.search}${url.hash}`);
}

function dropToken() {
  const url = new URL(window.location.href);
  url.searchParams.delete(GUEST_LINK_PARAM);
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}

// The server's words for a link that no try can open.
const LINK_IS_OVER = /ended or was turned off/i;

export default function GuestLinkGate({ client, token, user, authReady, onSignIn }) {
  const [name, setName] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaNonce, setCaptchaNonce] = useState(0);
  const [captchaBroken, setCaptchaBroken] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  // KAL-401: a link with a password asks for it after the first try.
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const redeemed = useRef(false);
  const [attempt, setAttempt] = useState(0);

  // Already signed in (an account, or a guest from before): open it straight away.
  useEffect(() => {
    if (!token || !authReady || !user || redeemed.current) return;
    redeemed.current = true;
    setBusy(true);
    const label = cleanGuestName(user.user_metadata?.full_name || user.user_metadata?.name || (user.email || '').split('@')[0] || 'Guest') || 'Guest';
    redeemGuestLink(client, { token, name: label })
      .then((row) => {
        if (row?.status === 'ok') { openDocument(row.documentId); return; }
        setNeedsPassword(true);
        setError(row?.status === 'password' ? '' : failureWords('Could not open the guest link', row));
      })
      .catch((err) => { redeemed.current = false; setError(failureWords('Could not open the guest link', err)); setDismissed(false); })
      .finally(() => setBusy(false));
  }, [client, token, user, authReady, attempt]);
  useLoadAgainWhenBack(Boolean(user && error && !busy && !LINK_IS_OVER.test(error)), () => setAttempt((n) => n + 1));

  if (!token || dismissed || !authReady || (user && !error && !needsPassword)) return null;

  // Signed in already (an account, or a guest whose link asked for a
  // password): send the password.
  const sendPassword = async (event) => {
    event.preventDefault();
    if (!password) { setError('Type the password.'); return; }
    setBusy(true);
    setError('');
    try {
      const label = cleanGuestName(user?.user_metadata?.full_name || user?.user_metadata?.name || (user?.email || '').split('@')[0] || name || 'Guest') || 'Guest';
      const row = await redeemGuestLink(client, { token, name: label, password });
      if (row?.status === 'ok') { openDocument(row.documentId); return; }
      setError(failureWords('Could not open the guest link', row));
      setPassword('');
    } catch (err) {
      setError(failureWords('Could not open the guest link', err));
    }
    setBusy(false);
  };

  const join = async (event) => {
    event.preventDefault();
    const clean = cleanGuestName(name);
    if (!clean) { setError('Type your name so others know who you are.'); return; }
    if (!agreed) { setError('Agree to the terms to go on.'); return; }
    if (TURNSTILE_ENABLED && !captchaToken && !captchaBroken) { setError('One moment: finishing the check that you are a person.'); return; }
    setBusy(true);
    setError('');
    try {
      redeemed.current = true;
      const { error: signInError } = await withHumanCheck((pass) => client.auth.signInAnonymously({
        options: { data: { full_name: clean, guest: true }, ...(pass ? { captchaToken: pass } : {}) },
      }), { action: 'guest', pass: captchaToken });
      if (signInError) throw new Error(signInError.message);
      const row = await redeemGuestLink(client, { token, name: clean });
      if (row?.status === 'ok') { openDocument(row.documentId); return; }
      // Signed in now; the link wants its password next.
      setNeedsPassword(true);
      setError(row?.status === 'password' ? '' : row?.message || '');
      setBusy(false);
    } catch (err) {
      redeemed.current = false;
      setError(failureWords('Could not open the guest link', err));
      setCaptchaToken('');
      setCaptchaNonce((n) => n + 1);
      setBusy(false);
    }
  };

  const over = Boolean(user && LINK_IS_OVER.test(error));

  if (needsPassword && user) {
    return (
      <div className="guest-join" data-testid="guest-join">
        <form className="guest-join__card" role="dialog" aria-modal="true" aria-labelledby="guest-join-title" onSubmit={sendPassword}>
          <h2 id="guest-join-title" className="guest-join__title">This link has a password</h2>
          <p className="guest-join__text">Type the password the person who shared it gave you.</p>
          <label className="guest-join__field">
            Password
            <input
              type="password"
              value={password}
              maxLength={GUEST_PASSWORD_MAX}
              autoComplete="off"
              onChange={(e) => setPassword(e.target.value)}
              data-guest-password
              autoFocus
            />
          </label>
          {error ? <div className="guest-join__error" role="alert">{error}</div> : null}
          <div className="guest-join__actions">
            <button type="button" className="hub-btn" onClick={() => { setDismissed(true); dropToken(); }}>Close</button>
            <button type="submit" className="hub-btn hub-btn--primary" disabled={busy || !password} data-guest-password-submit>
              <BusyLabel busy={busy} doing="Opening…">Open</BusyLabel>
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="guest-join" data-testid="guest-join">
      <form className="guest-join__card" role="dialog" aria-modal="true" aria-labelledby="guest-join-title" onSubmit={join}>
        <h2 id="guest-join-title" className="guest-join__title">{over ? "This link no longer works" : "You're invited as a guest"}</h2>
        {user ? null : (
          <>
            <p className="guest-join__text">Someone shared a document with you. You don't need an account: type your name and you're in.</p>
            <label className="guest-join__field">
              Your name
              <input
                type="text"
                value={name}
                maxLength={GUEST_NAME_MAX}
                autoComplete="name"
                onChange={(e) => setName(e.target.value)}
                data-guest-name
                autoFocus
              />
            </label>
            <label className="guest-join__terms">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} data-guest-terms />
              <span>I agree to the <a href="https://kalvoe.com/terms" target="_blank" rel="noreferrer">Terms</a> and the <a href="https://kalvoe.com/privacy" target="_blank" rel="noreferrer">Privacy notice</a>.</span>
            </label>
            {TURNSTILE_ENABLED ? (
              <TurnstileWidget key={captchaNonce} onToken={setCaptchaToken} onError={() => setCaptchaBroken(true)} action="guest" />
            ) : null}
          </>
        )}
        {over ? (
          <p className="guest-join__text" role="alert">{error.replace(/\.?$/, '.')} Ask the person who sent it for a new one.</p>
        ) : error ? <div className="guest-join__error" role="alert">{error}</div> : null}
        <div className="guest-join__actions">
          {/* An account holder signs in; the link then opens for that account. */}
          <button type="button" className="hub-btn" onClick={() => { setDismissed(true); if (user) dropToken(); else onSignIn?.(); }}>
            {user ? 'Close' : 'I have an account'}
          </button>
          {user ? null : (
            <button type="submit" className="hub-btn hub-btn--primary" disabled={busy} data-guest-join>
              <BusyLabel busy={busy} doing="Opening…">Join as guest</BusyLabel>
            </button>
          )}
          {/* Close drops the link for good, so a lost connection needs its own way on. */}
          {user && !over ? (
            <button type="button" className="hub-btn hub-btn--primary" disabled={busy} onClick={() => setAttempt((n) => n + 1)} data-guest-retry>
              <BusyLabel busy={busy} doing="Opening…">Try again</BusyLabel>
            </button>
          ) : null}
        </div>
      </form>
    </div>
  );
}

/** Shown to a signed-in guest: who they are here, and a way out. */
export function GuestBadge({ user, onLeave }) {
  if (!user?.is_anonymous) return null;
  const name = user.user_metadata?.full_name || 'Guest';
  return (
    <div className="guest-badge" data-testid="guest-badge">
      <span>Guest: {name}</span>
      <button type="button" className="hub-btn" onClick={onLeave}>Leave</button>
    </div>
  );
}
