// The one Kal Voe sign-in page, accounts.kalvoe.com (KAL-1057, owner
// 2026-12-30: "I just want one account... you just create one, and it works
// everywhere"). Survey, Walkthru and Plot send Sign in, Create account, Forgot
// password and Change password there, as Gmail and Drive send theirs to
// accounts.google.com. The page saves the sign-in in the cookie all three
// share (kalvoeSharedAuthStorage.js) and sends the person back.
//
// One copy for the suite: Walkthru and Plot carry this file byte for byte. It
// must import nothing.

export const ACCOUNTS_ORIGIN = 'https://accounts.kalvoe.com';

// Every address a person can sign in from, and the app it is. The page sends
// people back to these and to nothing else.
export const SUITE_APP_HOSTS = Object.freeze({
  'survey.kalvoe.com': 'survey',
  'survey-nightly.kalvoe.com': 'survey',
  'walkthru.kalvoe.com': 'walkthru',
  'www.walkthru.kalvoe.com': 'walkthru',
  'walkthru-nightly.kalvoe.com': 'walkthru',
  'plot.kalvoe.com': 'plot',
});

export const SUITE_APPS = Object.freeze([
  { id: 'survey', name: 'Survey', home: 'https://survey.kalvoe.com/' },
  { id: 'walkthru', name: 'Walkthru', home: 'https://walkthru.kalvoe.com/' },
  { id: 'plot', name: 'Plot', home: 'https://plot.kalvoe.com/' },
]);

export const ACCOUNTS_PAGES = Object.freeze({
  signIn: '/sign-in',
  create: '/create-account',
  forgot: '/forgot-password',
  reset: '/reset-password',
  password: '/password',
  link: '/link',
  security: '/security',
});

// 'expired': the sign-in ran out in the middle of work. 'confirmed': the email
// address was just confirmed. 'reset': a password link that no longer works.
export const ACCOUNTS_REASONS = Object.freeze(['expired', 'confirmed', 'reset']);

// What only asked for the sign-in, or was a sign-in's own one-time key: never
// sent back. An app's own `code` (a link code) and `token` (a share link) stay.
const DROP_PARAMS = [
  'signin', 'signup', 'error', 'error_code', 'error_description',
  'token_hash', 'access_token', 'refresh_token', 'provider_token',
];
const SIGN_IN_CODE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TOKEN_HASH = /(?:^#|&)(?:access_token|refresh_token|error|error_code|error_description)=/;

function defaultBrowser() {
  return typeof window === 'undefined' ? null : window;
}

/** The app an address belongs to: 'survey', 'walkthru', 'plot', or null. */
export function suiteAppAt(hostname) {
  return Object.hasOwn(SUITE_APP_HOSTS, String(hostname || '').toLowerCase())
    ? SUITE_APP_HOSTS[String(hostname).toLowerCase()]
    : null;
}

export function isAccountsHost(browser = defaultBrowser()) {
  return browser?.location?.hostname === 'accounts.kalvoe.com';
}

/**
 * Whether this window signs in on the accounts page. True in a normal browser
 * on an app's kalvoe.com address. The desktop and phone apps, a page inside
 * another page (Teams), a browser with no connection and every other address
 * (local work, tests, surveytool.app) keep the app's own form.
 */
export function usesAccountsPage(browser = defaultBrowser()) {
  const location = browser?.location;
  if (!location || location.protocol !== 'https:' || !suiteAppAt(location.hostname)) return false;
  try {
    if (browser.top && browser.top !== browser) return false;
  } catch {
    return false;
  }
  if (browser.electronAPI || browser.kalvoeDesktop || browser.ReactNativeWebView) return false;
  if (/\bElectron\//.test(String(browser.navigator?.userAgent || ''))) return false;
  try {
    if (browser.Capacitor?.isNativePlatform?.()) return false;
  } catch {
    return false;
  }
  if (new URLSearchParams(location.search || '').has('nativeShell')) return false;
  if (browser.document?.documentElement?.dataset?.nativeShell) return false;
  return browser.navigator?.onLine !== false;
}

/** The page the person is on, as the address to come back to. */
export function returnAddress(href) {
  const url = new URL(href);
  for (const name of DROP_PARAMS) url.searchParams.delete(name);
  if (SIGN_IN_CODE.test(url.searchParams.get('code') || '')) url.searchParams.delete('code');
  if (TOKEN_HASH.test(url.hash)) url.hash = '';
  return url.toString();
}

/** A `return_to` the accounts page may follow, or null. */
export function safeReturnTo(value) {
  let url;
  try { url = new URL(String(value || '')); } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  return suiteAppAt(url.hostname) ? url.toString() : null;
}

/**
 * The accounts page's address for this window.
 * `page`: 'signIn', 'create', 'forgot', 'password', 'link' or 'security'.
 * `returnTo`: where to come back to; the page on screen when left out.
 * `noAccount`: the app can be used with no account, so offer that.
 * `company`: the work domain that must sign in with its company account.
 * `popup`: a window over the app: the page closes itself when done.
 * `reason`: why the person is asked, one of ACCOUNTS_REASONS. The page has the
 *   words for each, so an address can't put words of its own on it.
 * `provider`: for 'link', the sign-in to add to the account: 'google' or 'azure'.
 */
export function accountsUrl(page = 'signIn', { returnTo, noAccount = false, company = '', popup = false, reason = '', provider = '' } = {}, browser = defaultBrowser()) {
  const url = new URL(ACCOUNTS_PAGES[page] || ACCOUNTS_PAGES.signIn, ACCOUNTS_ORIGIN);
  const back = safeReturnTo(returnAddress(returnTo || browser.location.href));
  if (back) url.searchParams.set('return_to', back);
  if (noAccount) url.searchParams.set('no_account', '1');
  if (company) url.searchParams.set('company', company);
  if (popup) url.searchParams.set('popup', '1');
  if (ACCOUNTS_REASONS.includes(reason)) url.searchParams.set('reason', reason);
  if (provider) url.searchParams.set('provider', provider);
  const theme = browser?.document?.documentElement?.getAttribute?.('data-theme');
  if (theme === 'light' || theme === 'dark') url.searchParams.set('theme', theme);
  return url.toString();
}

/**
 * Sign in again without leaving the page: the accounts page in a small window
 * that closes itself. Goes there in this tab when the browser blocks windows.
 */
export function openAccountsWindow(browser = defaultBrowser()) {
  if (!usesAccountsPage(browser)) return false;
  const left = Math.max(0, Math.round((browser.screenX || 0) + ((browser.outerWidth || 480) - 480) / 2));
  const top = Math.max(0, Math.round((browser.screenY || 0) + ((browser.outerHeight || 720) - 720) / 2));
  const opened = browser.open(
    accountsUrl('signIn', { popup: true }, browser),
    'kalvoe-accounts',
    `popup,width=480,height=720,left=${left},top=${top}`,
  );
  if (!opened) return goToAccounts('signIn', {}, browser);
  opened.focus?.();
  return true;
}

/** Go to the accounts page. False when this window keeps the app's own form. */
export function goToAccounts(page, options, browser = defaultBrowser()) {
  if (!usesAccountsPage(browser)) return false;
  browser.location.assign(accountsUrl(page, options, browser));
  return true;
}
