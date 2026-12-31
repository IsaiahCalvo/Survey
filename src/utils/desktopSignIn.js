// KAL-1078: signing in from the desktop app, in the person's own browser.
// Google refuses to sign anyone in inside an app's own window. The main process
// opens the browser and waits for the answer (src/electron/browserSignIn.cjs);
// this is the page's side of it. While it waits, BrowserSignInWait.jsx says so
// and offers Cancel.

import { withHumanCheck } from './humanCheck.js';
import { providerPage, signInOutside } from './nativeOAuthSession.js';
import { kalvoeSignInStart } from './signInStart.js';

const defaultWindow = () => (typeof window === 'undefined' ? null : window);
const bridge = (win) => win?.electronAPI?.browserSignIn ?? null;

let waiting = 0;
const watchers = new Set();
function countWaiting(step) {
  waiting += step;
  watchers.forEach((tell) => tell());
}
export const isWaitingForBrowser = () => waiting > 0;
export function watchBrowserWait(tell) {
  watchers.add(tell);
  return () => watchers.delete(tell);
}

export const cancelBrowserSignIn = (win = defaultWindow()) => bridge(win)?.cancel();

/**
 * The way out to the browser: { returnTo, back, open(url), openConsent(url),
 * close() }, or null on the web, on a phone, or when the computer gives no address to wait at.
 */
export async function desktopWayOut(win = defaultWindow()) {
  const api = bridge(win);
  if (!api) return null;
  let start;
  try { start = await api.start(); } catch { return null; }
  return {
    ...start,
    openConsent: (url) => api.openConsent(url),
    close: () => { api.cancel(); },
    async open(url) {
      countWaiting(1);
      try {
        return await api.open(kalvoeSignInStart(url));
      } catch {
        throw new Error('Could not open your browser. Try again.');
      } finally {
        countWaiting(-1);
      }
    },
  };
}

/** Google or Microsoft. Null when there is no way out to the browser. */
export async function signInWithProviderOnDesktop({ supabase, createSignInClient, provider, scopes, queryParams, win = defaultWindow() }) {
  const out = await desktopWayOut(win);
  if (!out) return null;
  return signInOutside({
    supabase,
    createSignInClient,
    getPage: (client) => client.auth.signInWithOAuth(providerPage({ provider, redirectTo: out.returnTo, scopes, queryParams })),
    open: out.open,
  }).finally(out.close);
}

/**
 * A company's sign-in. Resolves once the company's page is known:
 * { finish }, a promise of the session (the person may take minutes).
 */
export async function signInWithCompanyOnDesktop({ supabase, createSignInClient, domain, captchaToken, win = defaultWindow() }) {
  const out = await desktopWayOut(win);
  if (!out) return null;
  return new Promise((resolve, reject) => {
    const finish = signInOutside({
      supabase,
      createSignInClient,
      getPage: (client) => withHumanCheck((pass) => client.auth.signInWithSSO({
        domain,
        options: { redirectTo: out.returnTo, skipBrowserRedirect: true, ...(pass ? { captchaToken: pass } : {}) },
      }), { action: 'sso', pass: captchaToken }),
      open: (url) => {
        resolve({ finish });
        return out.open(url);
      },
    }).finally(out.close);
    finish.catch(reject);
  });
}

/** Adds Google or Microsoft to the account that is signed in. False when there is no way out. */
export async function linkProviderOnDesktop({ supabase, createSignInClient, provider, scopes, queryParams, win = defaultWindow() }) {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data?.session) throw new Error('Sign in first.');
  const out = await desktopWayOut(win);
  if (!out) return false;
  await signInOutside({
    supabase,
    createSignInClient,
    async getPage(client) {
      const { access_token, refresh_token } = data.session;
      const signedIn = await client.auth.setSession({ access_token, refresh_token });
      if (signedIn.error) return signedIn;
      return client.auth.linkIdentity(providerPage({ provider, redirectTo: out.returnTo, scopes, queryParams }));
    },
    open: out.open,
  }).finally(out.close);
  return true;
}
