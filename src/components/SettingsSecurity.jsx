/**
 * Settings > Sign-in and security (KAL-1088). What there is and the words come
 * from home/settingsSecurity.js, which all three apps share. Passkeys and
 * two-step sign-in change on the accounts page only; the password does too,
 * but for the desktop and phone apps, which keep their own form.
 */
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { getSupabaseSession, supabase } from '../supabaseClient';
import { accountsUrl, usesAccountsPage } from '../utils/kalvoeAccounts.js';
import { failureWords } from '../utils/failureWords.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import {
  SECURITY_UNREAD, SIGN_OUT_ELSEWHERE, readSignInSecurity, signInSecurityRows, signOutEverywhereElse,
} from '../home/settingsSecurity.js';
import BusyLabel from './BusyLabel';
import ConnectedAgentsPanel from './ConnectedAgentsPanel.jsx';
import SettingsPasswordForm from './SettingsPasswordForm.jsx';

const signInServer = async () => {
  const session = await getSupabaseSession('SettingsSecurity');
  if (!session) throw new Error('Your sign-in has ended.');
  return { url: import.meta.env.VITE_SUPABASE_URL, publicKey: import.meta.env.VITE_SUPABASE_ANON_KEY, token: session.access_token };
};

export default function SettingsSecurity({ askConfirm, onCompanies, onError, onMessage }) {
  const { user } = useAuth();
  const [now, setNow] = useState(null);
  const [failed, setFailed] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [onAccountsPage] = useState(() => usesAccountsPage());

  const read = useCallback(async () => {
    try {
      setNow(await readSignInSecurity(await signInServer()));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  // Again on the way back from the accounts page, which an app opens beside it.
  useEffect(() => {
    void read();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [read, user?.id]);
  useLoadAgainWhenBack(failed, read);

  const signOutOthers = async () => {
    if (!(await askConfirm({ title: `${SIGN_OUT_ELSEWHERE.title}?`, message: SIGN_OUT_ELSEWHERE.ask, confirmLabel: SIGN_OUT_ELSEWHERE.button }))) return;
    onError('');
    onMessage('');
    setSigningOut(true);
    try {
      await signOutEverywhereElse(await signInServer());
      onMessage(SIGN_OUT_ELSEWHERE.done);
    } catch (error) {
      onError(failureWords(SIGN_OUT_ELSEWHERE.failed, error));
    } finally {
      setSigningOut(false);
    }
  };

  const action = (row) => {
    if (row.key === 'companies') return <button type="button" className="account-btn-secondary account-btn-sm" onClick={onCompanies}>{row.button}</button>;
    // The form proves it is them by the old password, so it needs one; with
    // two-step sign-in on, the accounts page also asks for the code.
    if (row.key === 'password' && !onAccountsPage && now?.password && !now.twoStep && supabase) {
      return changingPassword ? null : <button type="button" className="account-btn-secondary account-btn-sm" onClick={() => setChangingPassword(true)}>{row.button}</button>;
    }
    return row.button && (
      <a className="account-btn-secondary account-btn-sm" href={accountsUrl(row.page)} {...(onAccountsPage ? {} : { target: '_blank', rel: 'noreferrer' })}>
        {row.button}
      </a>
    );
  };

  return (
    <>
      <section className="account-section" aria-labelledby="account-security-heading">
        <h3 id="account-security-heading">Signing in</h3>
        {failed && !now && (
          <p className="account-panel-note account-note-above" role="status">
            {SECURITY_UNREAD}{' '}
            <button type="button" className="account-text-link account-text-button" onClick={read}>Try again</button>
          </p>
        )}
        {signInSecurityRows(now).map((row) => (
          <div key={row.key}>
            <div className="account-pref-row account-action-row" data-pref-row={`security-${row.key}`}>
              <div className="account-pref-copy">
                <div className="account-pref-title">{row.title}{row.state && <span className="account-pref-state">{row.state}</span>}</div>
                <p className="account-pref-description">{row.hint}</p>
              </div>
              {action(row)}
            </div>
            {row.key === 'password' && changingPassword && (
              <SettingsPasswordForm
                onDone={() => setChangingPassword(false)}
                onCancel={() => { onError(''); setChangingPassword(false); }}
                onError={onError}
                onMessage={onMessage}
              />
            )}
          </div>
        ))}
      </section>
      <section className="account-section" aria-labelledby="account-devices-heading">
        <h3 id="account-devices-heading">Your devices</h3>
        <div className="account-pref-row account-action-row" data-pref-row="security-sign-out-others">
          <div className="account-pref-copy">
            <div className="account-pref-title">{SIGN_OUT_ELSEWHERE.title}</div>
            <p className="account-pref-description">{SIGN_OUT_ELSEWHERE.hint}</p>
          </div>
          <button type="button" className="account-btn-secondary account-btn-sm" disabled={signingOut} onClick={signOutOthers}>
            <BusyLabel busy={signingOut} doing="Signing out…">{SIGN_OUT_ELSEWHERE.button}</BusyLabel>
          </button>
        </div>
      </section>
      <ConnectedAgentsPanel key={user.id} />
    </>
  );
}
