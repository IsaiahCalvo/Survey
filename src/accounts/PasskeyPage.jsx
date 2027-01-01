// accounts.kalvoe.com/passkey: a desktop or phone app asked for a passkey
// (KAL-1086). The sign-in made here is the app's own: it goes back locked with
// the app's one-time key (../utils/passkeyHandOver.js), and this browser keeps
// nothing of it, nor of whoever is signed in here.
import { useEffect, useState } from 'react';
import BusyLabel from '../components/BusyLabel.jsx';
import Icon from '../Icons';
import { createPkceSignInClient } from '../supabaseClient';
import { SUITE_ACCOUNT_NAME } from '../suite/suiteName.js';
import { SUITE_APPS } from '../utils/kalvoeAccounts.js';
import { withHumanCheck } from '../utils/humanCheck.js';
import { readPasskeyAsk } from '../utils/passkeyHandOver.js';
import { isPasskeyCancel, passkeyErrorMessage, passkeyWay } from '../services/passkeys.js';
import { appReturn, desktopReturn } from './appReturn.js';
import { Card } from './AccountsApp.jsx';

export default function PasskeyPage() {
  const [ask] = useState(() => readPasskeyAsk(window.location.hash, (back) => appReturn(back) || desktopReturn(back)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const app = SUITE_APPS.find((item) => item.id === ask?.app)?.name;

  useEffect(() => {
    document.title = `Sign in with a passkey · Kal Voe`;
    // The one-time key leaves the address bar and the browser's history.
    if (ask) window.history.replaceState(null, '', window.location.pathname);
  }, [ask]);

  const go = async () => {
    setError('');
    setBusy(true);
    try {
      const client = createPkceSignInClient();
      const { data, error: refused } = await withHumanCheck(
        (pass) => client.auth.signInWithPasskey(pass ? { options: { captchaToken: pass } } : {}), { action: 'passkey' },
      );
      if (refused) throw refused;
      const address = ask.finished(data.session.refresh_token);
      setDone(address);
      window.location.assign(address);
    } catch (err) {
      if (!isPasskeyCancel(err)) setError(passkeyErrorMessage(err));
      setBusy(false);
    }
  };

  if (!ask) {
    return (
      <Card title="Open this from the app">
        <p className="accounts-note">Go back to the app, and choose "Sign in with a passkey" there.</p>
      </Card>
    );
  }
  if (done) {
    return (
      <Card title={`Go back to ${app}`}>
        <p className="accounts-note" role="status">{app} is finishing your sign-in. You can close this page.</p>
        <a className="accounts-main" href={done}>Open {app}</a>
      </Card>
    );
  }
  return (
    <Card title={`Sign in to ${app}`}>
      {error && <div role="alert" className="auth-error">{error}</div>}
      <p className="accounts-note">Use the passkey you saved for your {SUITE_ACCOUNT_NAME}.</p>
      {passkeyWay() === 'here'
        ? (
          <button type="button" className="accounts-main" disabled={busy} onClick={go}>
            {!busy && <Icon name="passkey" size={16} />}
            <BusyLabel busy={busy} doing="Waiting for your device…">Use my passkey</BusyLabel>
          </button>
        )
        : <p className="accounts-note">This browser can't use passkeys. Go back to {app} and sign in another way.</p>}
      <p className="accounts-note accounts-note--after">No passkey yet? Sign in to {app} another way, then add one in Settings.</p>
      <div className="accounts-foot"><a href={ask.cancelled()}>Cancel</a></div>
    </Card>
  );
}
