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
import { isGoogleSignInHidden } from '../utils/accountPlatform';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import {
  SECURITY_UNREAD, SIGN_OUT_ELSEWHERE, readSignInSecurity, removeLoginWords, signInRows, signInSecurityRows, signOutEverywhereElse,
} from '../home/settingsSecurity.js';
import Icon from '../Icons';
import SettingsPasswordForm from './SettingsPasswordForm.jsx';
import { Button, Failed, Part, Row, useSettings } from './settingsRows.jsx';

const signInServer = async () => {
  const session = await getSupabaseSession('SettingsSecurity');
  if (!session) throw new Error('Your sign-in has ended.');
  return { url: import.meta.env.VITE_SUPABASE_URL, publicKey: import.meta.env.VITE_SUPABASE_ANON_KEY, token: session.access_token };
};

export default function SettingsSecurity() {
  const { user, linkGoogleAccount, linkMicrosoftAccount, unlinkIdentityAccount } = useAuth();
  const { ask, fail, say, showValue } = useSettings();
  const [now, setNow] = useState(null);
  const [failed, setFailed] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [busy, setBusy] = useState('');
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

  const rows = signInSecurityRows(now);
  const logins = now?.company ? [] : signInRows({ identities: now?.identities || null, hidden: isGoogleSignInHidden() ? ['google'] : [] });
  useEffect(() => {
    for (const row of rows) if (row.state) showValue(row.key, row.state);
    if (now) for (const one of logins) showValue(one.key, one.on ? 'On' : 'Off');
  });

  const signOutOthers = async () => {
    if (!(await ask({ title: SIGN_OUT_ELSEWHERE.title, message: SIGN_OUT_ELSEWHERE.ask, confirmLabel: SIGN_OUT_ELSEWHERE.confirm }))) return;
    fail('');
    setBusy('others');
    try {
      await signOutEverywhereElse(await signInServer());
      say(SIGN_OUT_ELSEWHERE.done);
    } catch (error) {
      fail(failureWords(SIGN_OUT_ELSEWHERE.failed, error));
    } finally { setBusy(''); }
  };

  const changeLogin = async (login) => {
    if (login.action === 'remove' && !(await ask(removeLoginWords(login)))) return;
    fail('');
    setBusy(login.key);
    try {
      // A web page leaves for the accounts page; the desktop and phone apps stay here.
      if (login.action === 'add') await (login.provider === 'google' ? linkGoogleAccount : linkMicrosoftAccount)();
      else for (const identity of login.identities) await unlinkIdentityAccount(identity);
      await read();
    } catch (error) {
      fail(failureWords(`Could not ${login.action} ${login.name}.`, error));
    } finally { setBusy(''); }
  };

  const action = (row) => {
    // The form proves it is them by the old password, so it needs one; with
    // two-step sign-in on, the accounts page also asks for the code.
    if (row.key === 'password' && !onAccountsPage && now?.password && !now.twoStep && supabase) {
      return changingPassword ? null : <Button onClick={() => setChangingPassword(true)}>{row.button}</Button>;
    }
    return row.button && (
      <a className="kvset-btn" href={accountsUrl(row.page)} {...(onAccountsPage ? {} : { target: '_blank', rel: 'noreferrer' })}>{row.button}</a>
    );
  };

  return (
    <>
      <Part title="Signing in">
        {failed && !now && <Failed onRetry={read}>{SECURITY_UNREAD}</Failed>}
        {rows.flatMap((row) => [
          <Row key={row.key} {...(row.key === 'company' ? { name: row.name } : { id: row.key })} line={row.line} state={row.state}>{action(row)}</Row>,
          ...(row.key === 'password' && changingPassword
            ? [<SettingsPasswordForm key="form" onDone={() => setChangingPassword(false)} onCancel={() => { fail(''); setChangingPassword(false); }} onError={fail} onMessage={say} />]
            : []),
        ])}
      </Part>
      {logins.length > 0 && (
        <Part title="Other ways to sign in">
          {logins.map((login) => (
            <Row key={login.key} id={login.key} service logo={<Icon name={login.icon} size={login.key === 'sign-in-google' ? 20 : 22} />} line={login.why || login.line}>
              {login.action && <Button kind={login.action === 'remove' ? 'danger' : ''} disabled={Boolean(busy) || Boolean(login.why)} aria-label={`${login.action === 'add' ? 'Add' : 'Remove'} ${login.name} sign-in`} onClick={() => changeLogin(login)}>{login.action === 'add' ? 'Add' : 'Remove'}</Button>}
            </Row>
          ))}
        </Part>
      )}
      <Part title="Your devices">
        <Row id="sign-out-others" line={SIGN_OUT_ELSEWHERE.line}>
          <Button disabled={Boolean(busy)} busy={busy === 'others'} doing="Signing out…" onClick={signOutOthers}>{SIGN_OUT_ELSEWHERE.button}</Button>
        </Row>
      </Part>
    </>
  );
}
