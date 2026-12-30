// The owner's "Guest links" part of Document access (Nightly, flag
// 'guest-links'): pick viewer or editor and how long, make the link (copied
// at once; it is shown only this one time), see who came in and turn a link
// off. Guests need no account; the server rules are in
// supabase/migrations/20261028070000_guest_links.sql.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import ValueSelect from '../components/ValueSelect.jsx';
import { copyTextToClipboard } from '../utils/clipboard';
import {
  GUEST_LINK_DURATIONS,
  GUEST_PASSWORD_MAX,
  GUEST_PASSWORD_MIN,
  createGuestLink,
  setGuestLinkPassword,
  guestLinkDefaultDuration,
  guestLinkEnds,
  guestLinkUrl,
  listGuestLinks,
  revokeGuestLink,
} from '../services/guestLinks.js';
import './guestLinks.css';
import { failureWords } from '../utils/failureWords.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';

const ROLE_OPTIONS = [
  { value: 'viewer', label: 'Can view' },
  { value: 'editor', label: 'Can mark up and comment' },
];
const DURATION_OPTIONS = GUEST_LINK_DURATIONS.map((d) => ({ value: d, label: `For ${d}` }));

export default function GuestLinksSection({ client, documentId, onLiveCount }) {
  const [links, setLinks] = useState([]);
  const [role, setRole] = useState('viewer');
  const { user } = useAuth();
  const [expiresIn, setExpiresIn] = useState(() => guestLinkDefaultDuration(user));
  // KAL-401: an optional password the guest types after opening the link.
  const [password, setPassword] = useState('');
  const [made, setMade] = useState(null); // { id, url, copied }
  // The new link shows once, so it never lands out of sight below the fold.
  const madeRef = useRef(null);
  useEffect(() => { if (made?.id) madeRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [made?.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState('');

  const refresh = useCallback(async () => {
    if (!documentId) return;
    try {
      setLinks(await listGuestLinks(client, documentId));
      setLoadFailed('');
    } catch (err) {
      setLoadFailed(failureWords('Could not load the guest links', err));
    }
  }, [client, documentId]);

  useEffect(() => { setMade(null); setError(''); setLoadFailed(''); refresh(); }, [refresh]);
  useLoadAgainWhenBack(Boolean(loadFailed), refresh);

  const make = async () => {
    const pw = password.trim() ? password : '';
    if (pw && pw.length < GUEST_PASSWORD_MIN) { setError(`Use a password of at least ${GUEST_PASSWORD_MIN} characters, or leave it empty.`); return; }
    setBusy(true);
    setError('');
    try {
      const link = await createGuestLink(client, { documentId, role, expiresIn });
      if (pw) {
        try {
          await setGuestLinkPassword(client, link.id, pw);
        } catch (err) {
          // Never hand out an open link the owner meant to lock.
          await revokeGuestLink(client, link.id).catch(() => {});
          throw err;
        }
      }
      setPassword('');
      const url = guestLinkUrl(link.token);
      const result = await copyTextToClipboard(url, { surface: 'document_guest_link' });
      setMade({ id: link.id, url, copied: result.ok, hasPassword: Boolean(pw) });
      await refresh();
    } catch (err) {
      setError(failureWords('Could not make the guest link', err));
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async (id) => {
    setBusy(true);
    setError('');
    try {
      await revokeGuestLink(client, id);
      if (made?.id === id) setMade(null);
      await refresh();
    } catch (err) {
      setError(failureWords('Could not turn the link off', err));
    } finally {
      setBusy(false);
    }
  };

  const live = links.filter((l) => l.live);
  // The dialog's footer counts these with its own share links.
  const liveCount = live.length;
  useEffect(() => { onLiveCount?.(liveCount); }, [onLiveCount, liveCount]);
  return (
    <section className="guest-links" data-testid="guest-links" aria-label="Guest links">
      <div className="guest-links__head">
        <span className="guest-links__title">Guest links</span>
        <span className="guest-links__hint">No account needed. Guests see this document only and cannot add files.</span>
      </div>
      {/* On a phone the keyboard leaves Make link in sight, not only the password. */}
      <div className="guest-links__make" data-keyboard-reveal-target="">
        <span className="guest-links__pick" data-guest-role><ValueSelect size="sm" label="Guests" value={role} options={ROLE_OPTIONS} onChange={setRole} /></span>
        <span className="guest-links__pick" data-guest-duration><ValueSelect size="sm" label="Link works" value={expiresIn} options={DURATION_OPTIONS} onChange={setExpiresIn} /></span>
        <input
          type="password"
          className="guest-links__password"
          placeholder="Password (optional)"
          aria-label="Password for the link (optional)"
          autoComplete="new-password"
          maxLength={GUEST_PASSWORD_MAX}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          data-guest-link-password
        />
        <button type="button" className="hub-btn hub-btn--primary dialog-touch-pad" onClick={make} disabled={busy} data-guest-make>Make link</button>
      </div>
      {made ? (
        <div ref={madeRef} className="guest-links__made" role="status">
          <input className="guest-links__url" readOnly value={made.url} aria-label="Guest link" data-guest-url onFocus={(e) => e.target.select()} />
          <span>{made.copied ? 'Copied. This is the only time it shows.' : 'Copy it now: this is the only time it shows.'}{made.hasPassword ? ' Send the password separately.' : ''}</span>
        </div>
      ) : null}
      {error ? <div className="guest-links__error" role="alert">{error}</div> : null}
      {loadFailed ? (
        <div className="guest-links__error list-load-error" role="alert">
          {loadFailed}
          <button type="button" className="hub-btn dialog-touch-pad" onClick={refresh}>Try again</button>
        </div>
      ) : null}
      {live.length ? (
        <ul className="guest-links__list">
          {live.map((l) => (
            <li key={l.id} className="guest-links__row" data-guest-link={l.id}>
              <span className="guest-links__role">{l.role === 'editor' ? 'Mark up and comment' : 'View'}{l.hasPassword ? ', password' : ''}</span>
              <span className="guest-links__ends">{guestLinkEnds(l.expiresAt)}</span>
              <span className="guest-links__who">{l.guests.length ? l.guests.join(', ') : 'Nobody yet'}</span>
              <button type="button" className="hub-btn dialog-touch-pad" onClick={() => turnOff(l.id)} disabled={busy} data-guest-revoke>Turn off</button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
