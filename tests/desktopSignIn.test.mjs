import test from 'node:test';
import assert from 'node:assert/strict';
import {
  desktopWayOut, isWaitingForBrowser, linkProviderOnDesktop, signInWithCompanyOnDesktop, signInWithProviderOnDesktop, watchBrowserWait,
} from '../src/utils/desktopSignIn.js';
import { createLinkedIdentityActions } from '../src/utils/linkedIdentities.js';

const RETURN = 'http://127.0.0.1:49211/key';

function setUp({ opened = { url: `${RETURN}?code=one-time` }, page = { data: { url: 'https://cvamwtpsuvxvjdnotbeg.supabase.co/auth/v1/authorize?provider=google' } } } = {}) {
  const calls = [];
  const said = (name) => async (value) => { calls.push([name, value]); return page; };
  const client = {
    auth: {
      signInWithOAuth: said('oauth'), signInWithSSO: said('sso'), linkIdentity: said('link'),
      setSession: async (value) => { calls.push(['throwaway session', value]); return {}; },
      exchangeCodeForSession: async (code) => { calls.push(['exchange', code]); return { data: { session: { access_token: 'a', refresh_token: 'r' } } }; },
    },
  };
  const supabase = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'old', refresh_token: 'oldr', user: {} } } }),
      setSession: async (value) => { calls.push(['session', value]); return { data: { session: value, user: { id: 'u' } } }; },
    },
  };
  const win = { electronAPI: { browserSignIn: {
    start: async () => ({ returnTo: RETURN, back: '49211-key' }),
    open: async (url) => { calls.push(['open', url, isWaitingForBrowser()]); return opened; },
    openConsent: async () => true,
    cancel: () => { calls.push(['cancel']); },
  } } };
  return { calls, args: { supabase, createSignInClient: () => client, win } };
}
const only = (calls, name) => calls.filter(([what]) => what === name);

test('Google signs in through the browser, from Kal Voe’s own address, with a one-time code', async () => {
  const { calls, args } = setUp();
  const told = [];
  const stop = watchBrowserWait(() => told.push(isWaitingForBrowser()));
  const result = await signInWithProviderOnDesktop({ ...args, provider: 'google', queryParams: { prompt: 'select_account' } });
  stop();
  assert.equal(result.user.id, 'u');
  assert.deepEqual(only(calls, 'oauth')[0][1], {
    provider: 'google', options: { redirectTo: RETURN, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
  });
  assert.deepEqual(only(calls, 'open')[0], ['open', 'https://accounts.kalvoe.com/auth/v1/authorize?provider=google', true]);
  assert.deepEqual(only(calls, 'exchange'), [['exchange', 'one-time']]);
  assert.deepEqual(only(calls, 'session'), [['session', { access_token: 'a', refresh_token: 'r' }]]);
  assert.deepEqual(told, [true, false]);
});

test('Cancel, a refusal and a long wait each end it with no session', async () => {
  const cancelled = setUp({ opened: { cancelled: true } });
  assert.deepEqual(await signInWithProviderOnDesktop({ ...cancelled.args, provider: 'azure' }), { cancelled: true });
  const refused = setUp({ opened: { url: `${RETURN}?error=access_denied&error_description=Not+allowed` } });
  await assert.rejects(signInWithProviderOnDesktop({ ...refused.args, provider: 'google' }), /Not allowed/);
  const late = setUp({ opened: { timedOut: true } });
  await assert.rejects(signInWithProviderOnDesktop({ ...late.args, provider: 'google' }), /timed out/);
  const shut = setUp();
  shut.args.win.electronAPI.browserSignIn.open = async () => { throw new Error("Error invoking remote method 'signIn:open'"); };
  await assert.rejects(signInWithProviderOnDesktop({ ...shut.args, provider: 'google' }), { message: 'Could not open your browser. Try again.' });
  for (const { calls } of [cancelled, refused, late, shut]) assert.deepEqual(only(calls, 'session'), []);
  assert.equal(isWaitingForBrowser(), false);
});

test('a company sign-in answers as soon as the company’s page is known', async () => {
  const { calls, args } = setUp({ page: { data: { url: 'https://login.company.example/saml' } } });
  const going = await signInWithCompanyOnDesktop({ ...args, domain: 'company.example', captchaToken: 'tok' });
  assert.equal((await going.finish).user.id, 'u');
  assert.deepEqual(only(calls, 'sso')[0][1], {
    domain: 'company.example', options: { redirectTo: RETURN, skipBrowserRedirect: true, captchaToken: 'tok' },
  });
  assert.equal(only(calls, 'open')[0][1], 'https://login.company.example/saml');
  const unknown = setUp({ page: { error: new Error('No SSO provider') } });
  await assert.rejects(signInWithCompanyOnDesktop({ ...unknown.args, domain: 'x.example' }), /No SSO provider/);
  assert.equal(only(unknown.calls, 'cancel').length, 1, 'stops waiting for a page that never opened');
});

test('Settings links Google through the browser as the account that is signed in', async () => {
  const { calls, args } = setUp({ page: { data: { url: 'https://accounts.google.com/o' } } });
  const actions = createLinkedIdentityActions(args.supabase.auth, () => 'file:///', {
    linkOutside: (page) => linkProviderOnDesktop({ ...args, ...page }),
  });
  assert.equal(await actions.linkGoogleAccount(), null);
  assert.deepEqual(only(calls, 'throwaway session'), [['throwaway session', { access_token: 'old', refresh_token: 'oldr' }]]);
  assert.equal(only(calls, 'link')[0][1].options.redirectTo, RETURN);
  assert.equal(only(calls, 'session').length, 1);
});

test('the web, a phone and a computer with no address to wait at keep the older way', async () => {
  assert.equal(await desktopWayOut({}), null);
  assert.equal(await desktopWayOut({ electronAPI: { browserSignIn: { start: async () => { throw new Error('no port'); } } } }), null);
});
