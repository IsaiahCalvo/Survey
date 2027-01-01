// What a visit to accounts.kalvoe.com asks for, read from its address.
import { ACCOUNTS_PAGES, SUITE_APPS, safeReturnTo, suiteAppAt } from '../utils/kalvoeAccounts.js';
import { companyDomainFrom } from '../utils/companySignIn.js';
import { SIGN_IN_ENDED_WORDS } from '../utils/signOutAsked.js';
import { comesBackToAccounts } from './providerSignIn.js';

const REASON_WORDS = {
  expired: SIGN_IN_ENDED_WORDS,
  confirmed: 'Your email is confirmed. Sign in to go on.',
  reset: 'That reset link has expired. Ask for a new one.',
};

// 'passkey' is for our own apps alone (utils/passkeyHandOver.js), so no link goes there.
const PAGE_AT = new Map([['/passkey', 'passkey'], ...Object.entries(ACCOUNTS_PAGES).map(([page, path]) => [path, page])]);

export function readAccountsRequest(location) {
  const params = new URLSearchParams(location.search || '');
  const path = (location.pathname || '/').replace(/^\/accounts(?=\/|$)/, '').replace(/\/+$/, '') || '/';
  const returnTo = safeReturnTo(params.get('return_to'));
  const page = PAGE_AT.get(path) || 'home';
  const provider = params.get('provider') || '';
  const appId = returnTo ? suiteAppAt(new URL(returnTo).hostname) : null;
  return {
    page,
    returnTo,
    app: SUITE_APPS.find((app) => app.id === appId) || null,
    noAccount: Boolean(returnTo) && params.get('no_account') === '1',
    company: companyDomainFrom(params.get('company')),
    reason: Object.hasOwn(REASON_WORDS, params.get('reason') || '') ? REASON_WORDS[params.get('reason')] : '',
    popup: params.get('popup') === '1',
    // A sign-in to add to the account, for an app that waits for the person.
    ...(page === 'link' && returnTo && comesBackToAccounts(provider) ? {
      link: { provider, problem: params.get('problem') || '' },
    } : {}),
  };
}

// A Google or Microsoft sign-in that did not finish comes back with the reason
// in the address. Company sign-ins have their own reader (companySignIn.js).
export function signInFailureIn(location) {
  const query = new URLSearchParams(location.search || '');
  const from = query.has('error') || query.has('error_code')
    ? query
    : new URLSearchParams(String(location.hash || '').replace(/^#/, ''));
  if (!from.get('error') && !from.get('error_code')) return '';
  if (from.get('error') === 'access_denied') return 'You closed the sign-in before it finished. Try again when you are ready.';
  return 'That sign-in did not finish. Please try again.';
}

// An app that keeps sending the person straight back here can't use the
// sign-in it was given. After two quick trips the page stops and asks.
const TRIP_KEY = 'kalvoe.accounts.trips';
export const TRIP_WINDOW_MS = 20_000;
export function mayGoBackByItself(returnTo, { storage, now = Date.now() }) {
  let trips = [];
  try { trips = JSON.parse(storage.getItem(TRIP_KEY) || '[]'); } catch { trips = []; }
  const origin = new URL(returnTo).origin;
  const recent = (Array.isArray(trips) ? trips : [])
    .filter((trip) => trip?.origin === origin && now - trip.at < TRIP_WINDOW_MS);
  if (recent.length >= 2) return false;
  try { storage.setItem(TRIP_KEY, JSON.stringify([...recent, { origin, at: now }])); } catch { /* storage off */ }
  return true;
}
