// accounts.kalvoe.com: the one place to sign in, make an account, or change a
// password for Survey, Walkthru and Plot (KAL-1057). Signed in and sent here
// by an app, the person goes straight back. Opened on its own, it shows the
// account and the three apps.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../supabaseClient';
import { AuthForm } from '../components/AuthModal';
import ResetPasswordPage from '../components/ResetPasswordPage';
import BusyLabel from '../components/BusyLabel.jsx';
import Spinner from '../components/Spinner';
import { SUITE_APPS } from '../utils/kalvoeAccounts.js';
import { SUITE_ACCOUNT_NAME, SUITE_APPS_LINE, SUITE_NAME } from '../suite/suiteName.js';
import { cameFromOtherEmailLink, expiredEmailLinkIn, isAuthServerHiccup } from '../components/authFlow.js';
import ChangePasswordCard from './ChangePasswordCard.jsx';
import SecurityCard from './SecurityCard.jsx';
import { mayGoBackByItself, signInFailureIn } from './accountsRequest.js';
import { olderWayAddress } from './olderWay.js';
import { askToChangeSignIns } from '../utils/linkedIdentities.js';
import { linkProblemAddress, providerSignInAddress } from './providerSignIn.js';

const TITLES = {
  create: 'Create account', forgot: 'Reset password', reset: 'Reset password', password: 'Change password',
  link: 'Link an account', security: 'Sign-in and security',
};
const FORM_MODE = { create: 'signup', forgot: 'reset' };

export function Brand() {
  return (
    <div className="accounts-brand">
      <img src="/kal-voe/logo.svg" alt="" width="28" height="28" />
      <span>{SUITE_NAME}</span>
    </div>
  );
}

export function Card({ title, children }) {
  return (
    <div className="accounts-stage">
      <main className="accounts-card" aria-labelledby="accounts-title">
        <Brand />
        <h1 id="accounts-title">{title}</h1>
        {children}
      </main>
    </div>
  );
}

// A spinner waits half a second, so a quick check never flashes one.
export function Waiting({ words }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 500);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="accounts-stage" role="status">
      {late && <p className="accounts-waiting"><Spinner size={14} /> {words}</p>}
    </div>
  );
}

function personName(user) {
  const meta = user?.user_metadata || {};
  return meta.full_name || meta.name || [meta.first_name, meta.last_name].filter(Boolean).join(' ') || '';
}

function AccountHome({ user, returnTo, app, onSignOut }) {
  const name = personName(user);
  const [leaving, setLeaving] = useState(false);
  return (
    <Card title="You're signed in">
      <div className="accounts-person">
        <span className="accounts-face" aria-hidden="true">{(name || user.email || '?').trim().charAt(0).toUpperCase()}</span>
        <div className="accounts-person-words">
          {name && <strong>{name}</strong>}
          <span>{user.email}</span>
        </div>
      </div>
      <p className="accounts-note">Your {SUITE_ACCOUNT_NAME} works in {SUITE_APPS_LINE}.</p>
      {returnTo && <a className="accounts-main" href={returnTo}>Continue to {app.name}</a>}
      <ul className="accounts-apps">
        {SUITE_APPS.map((item) => (
          <li key={item.id}>
            <a href={item.home}>
              <img src={`/kal-voe/brand/icons/${item.id}/icon-64.png`} alt="" width="24" height="24" />
              <span>Open {item.name}</span>
            </a>
          </li>
        ))}
      </ul>
      <div className="accounts-foot">
        <a href={`/security${window.location.search}`}>Sign-in and security</a>
        <button type="button" disabled={leaving} onClick={() => { setLeaving(true); onSignOut(); }}>
          <BusyLabel busy={leaving} doing="Signing out…">Sign out</BusyLabel>
        </button>
      </div>
    </Card>
  );
}

function PopupDone() {
  useEffect(() => { window.close(); }, []);
  return (
    <Card title="You're signed in">
      <p className="accounts-note">Close this window to go back to your work.</p>
      <button type="button" className="accounts-main" onClick={() => window.close()}>Close</button>
    </Card>
  );
}

const PROVIDER_NAMES = { google: 'Google', azure: 'Microsoft' };

// "Link Google" in an app's Settings: on to the provider, which comes back to
// /auth/callback (ProviderReturn.jsx).
async function goLink(provider, returnTo, userId) {
  let address;
  await askToChangeSignIns(supabase);
  try {
    address = await providerSignInAddress(provider, returnTo, {
      origin: window.location.origin, storage: window.sessionStorage, link: userId,
    }).catch(() => olderWayAddress({ retry: provider, back: returnTo, link: true })); // storage off
  } catch {
    address = linkProblemAddress(provider, returnTo, 'failed');
  }
  // Replaced, or Back from the provider would land here and leave again.
  window.location.replace(address);
}

function LinkProblem({ link, returnTo, app, user }) {
  const [leaving, setLeaving] = useState(false);
  const name = PROVIDER_NAMES[link.provider];
  return (
    <Card title={`${name} is not linked`}>
      <p className="accounts-note" role="alert">
        {link.problem === 'taken'
          ? `That ${name} account is already in use on a ${SUITE_ACCOUNT_NAME}. Choose another one.`
          : `Something went wrong on our side. Your ${SUITE_ACCOUNT_NAME} is as it was.`}
      </p>
      <button
        type="button"
        className="accounts-main"
        disabled={leaving}
        onClick={() => { setLeaving(true); goLink(link.provider, returnTo, user.id); }}
      >
        <BusyLabel busy={leaving} doing={`Opening ${name}…`}>
          {link.problem === 'taken' ? `Choose another ${name} account` : 'Try again'}
        </BusyLabel>
      </button>
      <div className="accounts-foot"><a href={returnTo}>Back to {app.name}</a></div>
    </Card>
  );
}

export default function AccountsApp({ request }) {
  const { user, loading, restoringStoredSession, signOut } = useAuth();
  const { page, returnTo, app, popup, link } = request;
  // A guest from a share link has no account of their own yet.
  const signedIn = Boolean(user && !user.is_anonymous);
  const [atStart] = useState(() => ({
    failure: signInFailureIn(window.location),
    deadLink: expiredEmailLinkIn(window.location.hash) || expiredEmailLinkIn(window.location.search),
  }));
  const isReset = page === 'reset' || atStart.deadLink || cameFromOtherEmailLink(window.location.search);
  // A page of its own to work on, not a way through to an app.
  const staysHere = page === 'password' || page === 'security';
  const goesBack = signedIn && (popup || Boolean(returnTo)) && !isReset && !staysHere;
  const [stuck, setStuck] = useState(false);
  const [popupDone, setPopupDone] = useState(false);
  const asked = useRef(false);

  useEffect(() => {
    document.title = `${signedIn && !staysHere && !link ? 'Your account' : TITLES[isReset ? 'reset' : page] || 'Sign in'} · ${SUITE_NAME}`;
  }, [signedIn, page, staysHere, isReset, link]);

  // Ask the server first: a sign-in ended somewhere else still sits in the
  // cookie, and the app would send the person straight back here.
  useEffect(() => {
    if (!goesBack || link?.problem || loading || restoringStoredSession || asked.current) return;
    asked.current = true;
    const leave = () => {
      if (link) goLink(link.provider, returnTo, user.id);
      else if (popup) setPopupDone(true);
      else if (mayGoBackByItself(returnTo, { storage: window.sessionStorage })) window.location.replace(returnTo);
      else setStuck(true);
    };
    supabase.auth.getUser().then(({ error }) => {
      if (error && !isAuthServerHiccup(error)) signOut();
      else leave();
    }, leave);
  }, [goesBack, loading, restoringStoredSession, returnTo, popup, link, user, signOut]);

  const brand = useMemo(() => <Brand />, []);
  const backLabel = signedIn ? `Continue to ${app ? app.name : 'your account'}` : 'Back to sign in';
  const leave = () => window.location.assign(returnTo || '/');
  const leaveReset = () => (signedIn ? leave() : window.location.assign(`/sign-in${window.location.search}`));

  if (isReset) return <ResetPasswordPage productName={SUITE_ACCOUNT_NAME} backLabel={backLabel} onLeave={leaveReset} />;
  if (loading || restoringStoredSession) return <Waiting words="Checking your sign-in…" />;
  if (!signedIn) {
    return (
      <AuthForm
        isOpen
        page
        brand={brand}
        initialMode={FORM_MODE[page] || 'login'}
        initialError={atStart.failure}
        initialMessage={atStart.failure ? '' : request.reason}
        onClose={() => {}}
        onDismiss={request.noAccount ? leave : null}
      />
    );
  }
  if (page === 'password') {
    return (
      <Card title="Change password">
        <ChangePasswordCard user={user} backLabel={backLabel} onLeave={leave} />
      </Card>
    );
  }
  if (page === 'security') return <SecurityCard Card={Card} backLabel={backLabel} onLeave={leave} />;
  if (popupDone) return <PopupDone />;
  if (goesBack && link?.problem) return <LinkProblem link={link} returnTo={returnTo} app={app} user={user} />;
  if (goesBack && !stuck) return <Waiting words={popup || !app ? 'Checking your sign-in…' : `Opening ${link ? PROVIDER_NAMES[link.provider] : app.name}…`} />;
  return <AccountHome user={user} returnTo={returnTo} app={app} onSignOut={signOut} />;
}
