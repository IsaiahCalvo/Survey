// accounts.kalvoe.com/security: passkeys and two-step sign-in for the one
// account (KAL-1086). Only the person's own app may add or remove a way in, on
// a sign-in from the last hour; the database holds that rule
// (begin_auth_change), and this page asks for what it needs.
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../supabaseClient';
import BusyLabel from '../components/BusyLabel.jsx';
import SecondStepForm from '../components/SecondStepForm.jsx';
import Icon from '../Icons';
import { SUITE_APPS_LINE } from '../suite/suiteName.js';
import { provenFactors, tokenClaims } from '../utils/secondStep.js';
import { isPasskeyCancel, passkeyWay, passkeysAreOn } from '../services/passkeys.js';
import { thisDevice } from './thisDevice.js';

const WENT_WRONG = 'Something went wrong on our side. Please try again.';
const day = (date) => new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

const must = async (work) => {
  const { data, error } = await work;
  if (error) throw error;
  return data;
};

function Row({ name, detail, busy, onRemove, removeWords }) {
  const [sure, setSure] = useState(false);
  return (
    <li className="accounts-way">
      <span className="accounts-way-words"><strong>{name}</strong><span>{sure ? removeWords : detail}</span></span>
      {sure && <button type="button" className="accounts-small" disabled={busy} onClick={() => setSure(false)}>Keep</button>}
      <button
        type="button"
        className={`accounts-small${sure ? ' is-danger' : ''}`}
        disabled={busy}
        aria-label={sure ? undefined : `Remove ${name}`}
        onClick={() => (sure ? onRemove() : setSure(true))}
      >
        Remove
      </button>
    </li>
  );
}

function CopyLine({ value, label }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="accounts-copy">
      <code data-copy-value>{value}</code>
      <button type="button" className="accounts-small" onClick={() => { navigator.clipboard?.writeText(value).then(() => setCopied(true), () => {}); }} aria-label={label}>
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

function SetUpApp({ factor, onProven, onCancel }) {
  const { totp } = factor;
  return (
    <>
      <p className="accounts-note">Scan this with an authenticator app, such as Google Authenticator, Microsoft Authenticator or your password manager.</p>
      <img className="accounts-qr" src={totp.qr_code} alt="Code to scan with your authenticator app" width="176" height="176" />
      <p className="accounts-note">On this phone? <a href={totp.uri}>Open your authenticator app</a>, or type this key into it:</p>
      <CopyLine value={totp.secret} label="Copy the key" />
      <SecondStepForm onCode={onProven} onLeave={onCancel} leaveLabel="Cancel" action="Turn on" />
    </>
  );
}

function RecoveryCode({ code, onDone }) {
  return (
    <>
      <p className="accounts-note">Keep this recovery code somewhere safe, like your password manager. It gets you in if you lose your phone. We show it only now, and it works once.</p>
      <CopyLine value={code} label="Copy the recovery code" />
      <button type="button" className="accounts-main" onClick={onDone}>I saved it</button>
    </>
  );
}

export default function SecurityCard({ Card, backLabel, onLeave }) {
  const { signOut, proveSecondStep } = useAuth();
  // null until read; a list that failed to load never reads as an empty one.
  const [ways, setWays] = useState(null);
  const [view, setView] = useState({ kind: 'list' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');

  const read = useCallback(async () => {
    const [{ user }, on] = await Promise.all([
      must(supabase.auth.getUser()),
      passkeysAreOn({ url: import.meta.env?.VITE_SUPABASE_URL, publicKey: import.meta.env?.VITE_SUPABASE_ANON_KEY }),
    ]);
    // A company account signs in through its company: Auth takes no passkey for it.
    const company = (user.identities || []).some((row) => String(row.provider).startsWith('sso:'));
    setWays({
      apps: provenFactors(user),
      halfMade: (user.factors || []).filter((factor) => factor.status !== 'verified'),
      passkeys: on && !company ? await must(supabase.auth.passkey.list()) : null,
    });
  }, []);
  const load = useCallback(() => { setError(''); read().catch(() => setError(WENT_WRONG)); }, [read]);
  useEffect(load, [load]);

  // `action`: 'passkey' or 'second_step'. The code first when two-step sign-in
  // is on and this sign-in hasn't given one, then the change itself.
  const change = async (name, action, work) => {
    setError('');
    setSaid('');
    const session = (await supabase.auth.getSession()).data.session;
    if (ways.apps.length && tokenClaims(session?.access_token)?.aal !== 'aal2') {
      setView({ kind: 'code', then: () => { setView({ kind: 'list' }); change(name, action, work); } });
      return;
    }
    setBusy(name);
    try {
      const asked = await supabase.rpc('begin_auth_change', { p_action: action });
      if (asked.error?.message === 'sign_in_again') { setView({ kind: 'again' }); return; }
      if (asked.error) throw asked.error;
      await work();
    } catch (err) {
      if (!isPasskeyCancel(err)) setError(err?.name === 'InvalidStateError' || err?.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED'
        ? 'This device already has a passkey for your account.' : WENT_WRONG);
    } finally {
      setBusy('');
    }
  };

  const tell = (what) => supabase.functions.invoke('send-profile-change-notification', { body: { changedFields: [what] } }).catch(() => {});

  const addPasskey = () => change('add-passkey', 'passkey', async () => {
    const made = await must(supabase.auth.registerPasskey());
    tell('passkey');
    await supabase.auth.passkey.update({ passkeyId: made.id, friendlyName: `Passkey from ${thisDevice()}` });
    await read();
    setSaid('Your passkey is ready. Next time, choose "Sign in with a passkey".');
  });

  const removePasskey = (passkey) => change(`passkey-${passkey.id}`, 'passkey', async () => {
    await must(supabase.auth.passkey.delete({ passkeyId: passkey.id }));
    tell('passkey');
    await read();
  });

  const addApp = () => change('add-app', 'second_step', async () => {
    // One left half set up holds the name.
    for (const factor of ways.halfMade) await supabase.auth.mfa.unenroll({ factorId: factor.id });
    const taken = new Set(ways.apps.map((factor) => factor.friendly_name));
    let friendlyName = 'Authenticator app';
    for (let n = 2; taken.has(friendlyName); n += 1) friendlyName = `Authenticator app ${n}`;
    const factor = await must(supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName, issuer: 'Kal Voe' }));
    setView({ kind: 'set-up', factor });
  });

  const newRecoveryCode = async () => {
    const code = await must(supabase.rpc('make_recovery_code'));
    setView({ kind: 'recovery', code });
  };

  const provenApp = (factor) => async (code) => {
    await must(supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code }));
    const first = !ways.apps.length;
    await read().catch(() => {});
    setView({ kind: 'list' });
    if (first) await newRecoveryCode().catch(() => setError('Two-step sign-in is on, but we could not make your recovery code. Press "Get a new recovery code".'));
  };

  const removeApp = (factor) => change(`app-${factor.id}`, 'second_step', async () => {
    await must(supabase.auth.mfa.unenroll({ factorId: factor.id }));
    // The saved sign-in still lists it.
    await supabase.auth.refreshSession();
    await read();
  });

  const askNewCode = () => change('recovery', 'second_step', async () => {
    await newRecoveryCode();
    tell('second_step');
  });

  if (view.kind === 'again') {
    return (
      <Card title="Sign in again">
        <p className="accounts-note">You signed in a while ago. To change how you sign in, sign in once more, so we know it is you.</p>
        <button type="button" className="accounts-main" disabled={busy === 'out'} onClick={() => { setBusy('out'); signOut(); }}>
          <BusyLabel busy={busy === 'out'} doing="Opening sign-in…">Sign in again</BusyLabel>
        </button>
        <div className="accounts-foot"><button type="button" onClick={() => setView({ kind: 'list' })}>Cancel</button></div>
      </Card>
    );
  }
  if (view.kind === 'code') {
    return (
      <Card title="Enter your code">
        <SecondStepForm
          onCode={async (code) => { await proveSecondStep(code); view.then(); }}
          onLeave={() => setView({ kind: 'list' })}
          leaveLabel="Cancel"
        />
      </Card>
    );
  }
  if (view.kind === 'set-up') {
    return (
      <Card title="Set up your authenticator app">
        <SetUpApp factor={view.factor} onProven={provenApp(view.factor)} onCancel={() => { setView({ kind: 'list' }); load(); }} />
      </Card>
    );
  }
  if (view.kind === 'recovery') {
    return <Card title="Your recovery code"><RecoveryCode code={view.code} onDone={() => setView({ kind: 'list' })} /></Card>;
  }

  const canAddPasskey = passkeyWay() === 'here';
  return (
    <Card title="Sign-in and security">
      {error && <div role="alert" className="auth-error">{error}</div>}
      {said && <div role="status" className="auth-message">{said}</div>}
      {!ways && !error && (
        <div className="accounts-ways-loading" role="status" aria-label="Loading">
          <span /><span /><span />
        </div>
      )}
      {!ways && error && <button type="button" className="accounts-main" onClick={load}>Try again</button>}
      {ways?.passkeys && (
        <section className="accounts-section" aria-labelledby="passkeys-title">
          <h2 id="passkeys-title"><Icon name="passkey" size={16} />Passkeys</h2>
          <p className="accounts-note">Sign in to {SUITE_APPS_LINE} with your face, your finger or your screen lock. There is no password to type, and a fake page can't steal it.</p>
          {ways.passkeys.length > 0 && (
            <ul className="accounts-ways">
              {ways.passkeys.map((passkey) => (
                <Row
                  key={passkey.id}
                  name={passkey.friendly_name || 'Passkey'}
                  detail={passkey.last_used_at ? `Last used ${day(passkey.last_used_at)}` : `Added ${day(passkey.created_at)}`}
                  removeWords="You can't sign in with it after this."
                  busy={Boolean(busy)}
                  onRemove={() => removePasskey(passkey)}
                />
              ))}
            </ul>
          )}
          {canAddPasskey
            ? (
              <button type="button" className="accounts-second" disabled={Boolean(busy)} onClick={addPasskey}>
                <BusyLabel busy={busy === 'add-passkey'} doing="Waiting for your device…">Add a passkey</BusyLabel>
              </button>
            )
            : <p className="accounts-note">This browser can't make a passkey. Try Chrome, Edge, Firefox or Safari.</p>}
        </section>
      )}
      {ways && (
        <section className="accounts-section" aria-labelledby="second-step-title">
          <h2 id="second-step-title"><Icon name="lock" size={16} />Two-step sign-in <span className="accounts-state">{ways.apps.length ? 'On' : 'Off'}</span></h2>
          <p className="accounts-note">
            {ways.apps.length
              ? 'After your password, we ask for a code from your authenticator app.'
              : 'Ask for a code from an app on your phone after your password. Your other devices sign out, and ask for it too.'}
          </p>
          {ways.apps.length > 0 && (
            <ul className="accounts-ways">
              {ways.apps.map((factor) => (
                <Row
                  key={factor.id}
                  name={factor.friendly_name || 'Authenticator app'}
                  detail={`Added ${day(factor.created_at)}`}
                  removeWords={ways.apps.length > 1 ? 'Its codes stop working.' : 'This turns two-step sign-in off.'}
                  busy={Boolean(busy)}
                  onRemove={() => removeApp(factor)}
                />
              ))}
            </ul>
          )}
          <button type="button" className="accounts-second" disabled={Boolean(busy)} onClick={addApp}>
            <BusyLabel busy={busy === 'add-app'} doing="One moment…">{ways.apps.length ? 'Add another app' : 'Turn on'}</BusyLabel>
          </button>
          {ways.apps.length > 0 && (
            <button type="button" className="accounts-second" disabled={Boolean(busy)} onClick={askNewCode}>
              <BusyLabel busy={busy === 'recovery'} doing="One moment…">Get a new recovery code</BusyLabel>
            </button>
          )}
        </section>
      )}
      <div className="accounts-foot">
        <a href={`/password${window.location.search}`}>Change password</a>
        <button type="button" onClick={onLeave}>{backLabel}</button>
      </div>
    </Card>
  );
}
