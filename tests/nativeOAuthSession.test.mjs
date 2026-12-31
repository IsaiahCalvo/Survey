// KAL-947: Google and Microsoft sign-in in Survey's Expo phone shell, Expo Go
// included, through the phone's own sign-in sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  NATIVE_OAUTH_REQUEST,
  NATIVE_OAUTH_RESULT_EVENT,
  nativeShellAuth,
  openNativeOAuthSession,
  parseOAuthReturn,
  signInThroughNativeSession,
} from '../src/utils/nativeOAuthSession.js';
import { isAllowedOAuthStartUrl } from '../mobile-expo/src/nativeShellProtocol.js';
import { nativeReturnLocation, onRequest } from '../functions/auth/native-return.js';
import { NATIVE_APP_RETURN } from '../src/accounts/appReturn.js';
import { askForPasskey } from '../src/utils/passkeyHandOver.js';
import { FEATURE_FLAGS } from '../src/featureFlags.js';
import { SIGN_IN_SERVER } from '../src/utils/signInStart.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// A small window: records what the page posts to the shell, and lets the test
// play the shell's answer back as the CustomEvent the shell injects.
function fakeWindow({ caps, answer } = {}) {
  const listeners = new Map();
  const posted = [];
  const win = {
    __surveyNativeShell: caps,
    crypto: { randomUUID: () => `req-${posted.length + 1}` },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    addEventListener: (type, fn) => listeners.set(type, [...(listeners.get(type) || []), fn]),
    removeEventListener: (type, fn) => listeners.set(type, (listeners.get(type) || []).filter((f) => f !== fn)),
    dispatch: (type, detail) => (listeners.get(type) || []).forEach((fn) => fn({ detail })),
    listenerCount: (type) => (listeners.get(type) || []).length,
    ReactNativeWebView: {
      postMessage: (raw) => {
        const message = JSON.parse(raw);
        posted.push(message);
        if (answer) queueMicrotask(() => win.dispatch(NATIVE_OAUTH_RESULT_EVENT, answer(message)));
      },
    },
  };
  return { win, posted };
}

const EXPO_GO_CAPS = {
  oauthSession: true,
  oauthRedirectTo: 'exp://u.expo.dev/7522d24f-7afd-4d5b-a5c0-58f2ea863c28/group/abc/--/auth-callback',
  googleIdToken: false,
};

test('the page reads what the shell can do, and an older shell reads as nothing', () => {
  assert.equal(nativeShellAuth(fakeWindow({}).win), null, 'no capabilities: old shell keeps old behaviour');
  assert.equal(nativeShellAuth(null), null);
  const noBridge = { __surveyNativeShell: EXPO_GO_CAPS };
  assert.equal(nativeShellAuth(noBridge), null, 'a page outside the shell never posts');
  assert.deepEqual(nativeShellAuth(fakeWindow({ caps: EXPO_GO_CAPS }).win), {
    oauthSession: true,
    oauthRedirectTo: EXPO_GO_CAPS.oauthRedirectTo,
    googleIdToken: false,
    consentPages: false,
    kalvoeSignIn: false,
    passkeys: false,
  });
  const blankReturn = nativeShellAuth(fakeWindow({ caps: { oauthSession: true, oauthRedirectTo: ' ' } }).win);
  assert.equal(blankReturn.oauthSession, false, 'no return address, no sheet');
});

test('the sheet\'s return address gives a code or an error', () => {
  assert.deepEqual(parseOAuthReturn('com.kalvoe.survey.expo://auth-callback?code=abc'), { code: 'abc' });
  assert.deepEqual(parseOAuthReturn('exp://u.expo.dev/p/--/auth-callback?code=xyz'), { code: 'xyz' });
  assert.deepEqual(
    parseOAuthReturn('com.kalvoe.survey.expo://auth-callback?error=access_denied&error_description=User+cancelled'),
    { error: 'User cancelled' },
  );
  assert.deepEqual(parseOAuthReturn('exp://host/--/auth-callback#error=server_error'), { error: 'server_error' });
  assert.equal(parseOAuthReturn('com.kalvoe.survey.expo://auth-callback'), null);
  assert.equal(parseOAuthReturn('not a url'), null);
  assert.equal(parseOAuthReturn(undefined), null);
});

test('the page waits for the shell\'s answer to its own request only', async () => {
  const { win, posted } = fakeWindow({ caps: EXPO_GO_CAPS });
  const pending = openNativeOAuthSession('https://x.supabase.co/auth/v1/authorize?provider=google', { win });
  assert.equal(posted[0].type, NATIVE_OAUTH_REQUEST);
  win.dispatch(NATIVE_OAUTH_RESULT_EVENT, { requestId: 'someone-else', ok: true, url: 'exp://x?code=no' });
  win.dispatch(NATIVE_OAUTH_RESULT_EVENT, { requestId: posted[0].requestId, cancelled: true });
  assert.deepEqual(await pending, { cancelled: true });
  assert.equal(win.listenerCount(NATIVE_OAUTH_RESULT_EVENT), 0, 'the listener is removed');

  const failing = openNativeOAuthSession('https://x.supabase.co/auth/v1/authorize', { win });
  win.dispatch(NATIVE_OAUTH_RESULT_EVENT, { requestId: posted[1].requestId, ok: false, error: 'Sign-in is already open.' });
  await assert.rejects(failing, /already open/);

  const slow = openNativeOAuthSession('https://x.supabase.co/auth/v1/authorize', { win, timeoutMs: 5 });
  await assert.rejects(slow, /timed out/);
});

function fakeSupabase() {
  const calls = [];
  const signInClient = {
    auth: {
      signInWithOAuth: async (args) => {
        calls.push(['signInWithOAuth', args]);
        const url = new URL('https://proj.supabase.co/auth/v1/authorize');
        url.searchParams.set('provider', args.provider);
        url.searchParams.set('redirect_to', args.options.redirectTo);
        return { data: { url: url.toString() }, error: null };
      },
      signInWithIdToken: async (given) => {
        calls.push(['signInWithIdToken', given]);
        return { data: { session: { access_token: 'at', refresh_token: 'rt' } }, error: null };
      },
      exchangeCodeForSession: async (code) => {
        calls.push(['exchangeCodeForSession', code]);
        return { data: { session: { access_token: 'at', refresh_token: 'rt' } }, error: null };
      },
    },
  };
  const supabase = {
    auth: {
      setSession: async (tokens) => {
        calls.push(['setSession', tokens]);
        return { data: { session: { user: { id: 'u1' } }, user: { id: 'u1' } }, error: null };
      },
    },
  };
  return { calls, supabase, createSignInClient: () => signInClient };
}

test('Google in Expo Go: sheet, code, session handed to the app\'s own client', async () => {
  const { calls, supabase, createSignInClient } = fakeSupabase();
  const { win, posted } = fakeWindow({
    caps: EXPO_GO_CAPS,
    answer: (message) => ({ requestId: message.requestId, ok: true, url: `${EXPO_GO_CAPS.oauthRedirectTo}?code=one-time` }),
  });
  const result = await signInThroughNativeSession({
    supabase,
    createSignInClient,
    provider: 'google',
    redirectTo: EXPO_GO_CAPS.oauthRedirectTo,
    queryParams: { prompt: 'select_account' },
    win,
  });
  assert.deepEqual(result.user, { id: 'u1' });
  assert.deepEqual(calls[0], ['signInWithOAuth', {
    provider: 'google',
    options: {
      redirectTo: EXPO_GO_CAPS.oauthRedirectTo,
      skipBrowserRedirect: true,
      queryParams: { prompt: 'select_account' },
    },
  }]);
  assert.ok(isAllowedOAuthStartUrl(posted[0].url, EXPO_GO_CAPS.oauthRedirectTo), 'the shell would open it');
  assert.deepEqual(calls[1], ['exchangeCodeForSession', 'one-time']);
  assert.deepEqual(calls[2], ['setSession', { access_token: 'at', refresh_token: 'rt' }]);
});

test('the phone\'s sign-in question names kalvoe.com, never the sign-in server (KAL-1059)', async () => {
  const openedBy = async (caps) => {
    const fake = fakeSupabase();
    const { win, posted } = fakeWindow({ caps, answer: (m) => ({ requestId: m.requestId, cancelled: true }) });
    const client = fake.createSignInClient();
    const ask = client.auth.signInWithOAuth;
    client.auth.signInWithOAuth = async (args) => {
      const answer = await ask(args);
      return { data: { url: answer.data.url.replace('https://proj.supabase.co', SIGN_IN_SERVER) }, error: null };
    };
    await signInThroughNativeSession({
      supabase: fake.supabase, createSignInClient: () => client,
      provider: 'google', redirectTo: caps.oauthRedirectTo, win,
    });
    return posted[0].url;
  };
  const now = await openedBy({ ...EXPO_GO_CAPS, kalvoeSignIn: true });
  assert.equal(new URL(now).origin, 'https://accounts.kalvoe.com');
  assert.ok(isAllowedOAuthStartUrl(now, EXPO_GO_CAPS.oauthRedirectTo), 'the shell opens it');
  assert.equal(new URL(await openedBy(EXPO_GO_CAPS)).origin, SIGN_IN_SERVER, 'an older shell refuses any other address');
  assert.match(read('mobile-expo/App.tsx'), /kalvoeSignIn: true,/);
});

test('from accounts.kalvoe.com the app gets the signed answer and signs in with its own number (KAL-1075)', async () => {
  const signIn = async (answer, refused) => {
    const fake = fakeSupabase();
    const { win, posted } = fakeWindow({
      caps: { ...EXPO_GO_CAPS, kalvoeSignIn: true },
      answer: (m) => ({ requestId: m.requestId, ok: true, url: `${EXPO_GO_CAPS.oauthRedirectTo}?${answer(new URL(m.url).searchParams)}` }),
    });
    const client = fake.createSignInClient();
    if (refused) client.auth.signInWithIdToken = async () => ({ data: {}, error: { code: 'refused' } });
    const ask = client.auth.signInWithOAuth;
    client.auth.signInWithOAuth = async (args) => {
      const { data } = await ask(args);
      return { data: { url: data.url.replace('https://proj.supabase.co', SIGN_IN_SERVER) }, error: null };
    };
    const result = await signInThroughNativeSession({
      supabase: fake.supabase, createSignInClient: () => client,
      provider: 'google', redirectTo: EXPO_GO_CAPS.oauthRedirectTo, win,
    });
    return { result, calls: fake.calls, asked: new URL(posted[0].url).searchParams };
  };

  const { result, calls, asked } = await signIn((sent) => `id_token=signed&state=${sent.get('app_state')}`);
  assert.deepEqual(result.user, { id: 'u1' });
  const [, given] = calls[1];
  assert.equal(calls[1][0], 'signInWithIdToken');
  assert.deepEqual({ provider: given.provider, token: given.token }, { provider: 'google', token: 'signed' });
  assert.equal(createHash('sha256').update(given.nonce).digest('hex'), asked.get('app_nonce'));
  assert.deepEqual(calls[2], ['setSession', { access_token: 'at', refresh_token: 'rt' }]);

  assert.deepEqual((await signIn(() => 'code=one-time')).calls[1], ['exchangeCodeForSession', 'one-time'], 'a code still works');
  await assert.rejects(signIn(() => 'id_token=signed&state=another'), /did not come back/);
  const { calls: older } = await signIn(
    (sent) => (sent.has('app_state') ? `id_token=signed&state=${sent.get('app_state')}` : 'code=second'), true,
  );
  assert.deepEqual(older.slice(2).map(([name]) => name), ['exchangeCodeForSession', 'setSession'], 'a refused answer goes the older way');
});

test('Microsoft: a cancel is quiet and a provider error is shown', async () => {
  const cancelled = fakeSupabase();
  const { win: cancelWin } = fakeWindow({ caps: EXPO_GO_CAPS, answer: (m) => ({ requestId: m.requestId, cancelled: true }) });
  assert.deepEqual(await signInThroughNativeSession({
    ...cancelled, provider: 'azure', redirectTo: EXPO_GO_CAPS.oauthRedirectTo, scopes: 'email', win: cancelWin,
  }), { cancelled: true });
  assert.equal(cancelled.calls.length, 1, 'nothing is exchanged after a cancel');
  assert.equal(cancelled.calls[0][1].options.scopes, 'email');

  const denied = fakeSupabase();
  const { win: deniedWin } = fakeWindow({
    caps: EXPO_GO_CAPS,
    answer: (m) => ({ requestId: m.requestId, ok: true, url: 'com.kalvoe.survey.expo://auth-callback?error=access_denied&error_description=Consent+refused' }),
  });
  await assert.rejects(signInThroughNativeSession({
    ...denied, provider: 'azure', redirectTo: 'https://survey.kalvoe.com/auth/native-return', win: deniedWin,
  }), /Sign-in failed: Consent refused/);
});

test('the shell opens only Kal Voe\'s sign-in address, or the server behind it, that returns to the shell', () => {
  const back = 'https://survey.kalvoe.com/auth/native-return';
  const start = (host, redirect, path = '/auth/v1/authorize') => {
    const url = new URL(`https://${host}${path}`);
    url.searchParams.set('provider', 'google');
    url.searchParams.set('redirect_to', redirect);
    return url.toString();
  };
  assert.equal(isAllowedOAuthStartUrl(start('cvamwtpsuvxvjdnotbeg.supabase.co', back), back), true);
  assert.equal(isAllowedOAuthStartUrl(start('accounts.kalvoe.com', back), back), true);
  assert.equal(isAllowedOAuthStartUrl(start('accounts.kalvoe.com', back, '/sign-in'), back), false);
  assert.equal(isAllowedOAuthStartUrl(start('accounts.kalvoe.com.evil.example', back), back), false);
  assert.equal(isAllowedOAuthStartUrl(start('accounts.kalvoe.com', 'https://evil.example/'), back), false);
  assert.equal(isAllowedOAuthStartUrl(start('evil.example', back), back), false);
  assert.equal(isAllowedOAuthStartUrl(start('supabase.co.evil.example', back), back), false);
  assert.equal(isAllowedOAuthStartUrl(start('x.supabase.co', 'https://evil.example/'), back), false);
  assert.equal(isAllowedOAuthStartUrl(start('x.supabase.co', back, '/rest/v1/'), back), false);
  assert.equal(isAllowedOAuthStartUrl(start('x.supabase.co', back).replace('https:', 'http:'), back), false);
  assert.equal(isAllowedOAuthStartUrl('http://127.0.0.1:54321/auth/v1/authorize?redirect_to=x', 'x'), true, 'local stack');
  assert.equal(isAllowedOAuthStartUrl(start('x.supabase.co', back), ''), false);
  assert.equal(isAllowedOAuthStartUrl('nonsense', back), false);
});

test('survey.kalvoe.com/auth/native-return passes only the sign-in answer to the installed app', async () => {
  assert.equal(NATIVE_APP_RETURN, 'com.kalvoe.survey.expo://auth-callback');
  assert.equal(
    nativeReturnLocation('https://survey.kalvoe.com/auth/native-return?code=abc&next=https://evil.example'),
    'com.kalvoe.survey.expo://auth-callback?code=abc',
  );
  assert.equal(
    nativeReturnLocation('https://survey.kalvoe.com/auth/native-return?error=access_denied&error_description=No'),
    'com.kalvoe.survey.expo://auth-callback?error=access_denied&error_description=No',
  );
  assert.equal(nativeReturnLocation('https://survey.kalvoe.com/auth/native-return'), NATIVE_APP_RETURN);

  const response = await onRequest({ request: new Request('https://survey.kalvoe.com/auth/native-return?code=abc') });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), 'com.kalvoe.survey.expo://auth-callback?code=abc');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const post = await onRequest({ request: new Request('https://survey.kalvoe.com/auth/native-return', { method: 'POST' }) });
  assert.equal(post.status, 405);
});

test('the shell and the page are wired together', () => {
  const app = read('mobile-expo/App.tsx');
  const auth = read('src/contexts/AuthContext.jsx');
  // The shell tells the page what it can do before the page's own code runs.
  assert.match(app, /window\.__surveyNativeShell = \{/);
  assert.match(app, /oauthRedirectTo: \$\{JSON\.stringify\(OAUTH_REDIRECT_TO\)\}/);
  assert.match(app, /googleIdToken: \$\{IS_EXPO_GO \? 'false' : 'true'\}/);
  assert.match(app, /message\?\.type === 'survey:oauth-session'/);
  assert.match(app, /isAllowedOAuthStartUrl\(url, OAUTH_REDIRECT_TO\)/);
  assert.match(app, /WebBrowser\.openAuthSessionAsync\(url, OAUTH_APP_RETURN\)/);
  assert.match(app, /survey-native-oauth-result/);
  assert.match(app, /'https:\/\/survey\.kalvoe\.com\/auth\/native-return'/);
  // Expo Go returns straight to its own exp:// address (on Supabase's list).
  assert.match(app, /AuthSession\.makeRedirectUri\(\{ path: 'auth-callback' \}\)/);
  // The page: Google uses the sheet only when the native client cannot run;
  // Microsoft uses the sheet in any new shell.
  assert.match(auth, /shell\?\.oauthSession && !shell\.googleIdToken[\s\S]*provider: 'google'/);
  assert.match(auth, /shell\?\.oauthSession\) \{[\s\S]*provider: 'azure'[\s\S]*scopes: 'email'/);
  assert.match(read('src/supabaseClient.js'), /flowType: 'pkce',\s*persistSession: false/);
  // The app scheme must stay the one the return page forwards to.
  assert.ok(JSON.parse(read('mobile-expo/app.json')).expo.scheme.includes('com.kalvoe.survey.expo'));
});

test('Continue with Microsoft shows on a phone that has never opened Survey', () => {
  assert.equal(FEATURE_FLAGS['microsoft-sign-in'].stage, 'rollout');
  assert.equal(FEATURE_FLAGS['microsoft-sign-in'].defaultOn, true);
});

test('the shell opens the passkey page only for its own way back (KAL-1086)', () => {
  const mine = 'https://survey.kalvoe.com/auth/native-return';
  const { url } = askForPasskey({ app: 'survey', back: mine });
  assert.equal(isAllowedOAuthStartUrl(url, mine), true);
  assert.equal(isAllowedOAuthStartUrl(url, 'exp://other/--/auth-callback'), false);
  assert.equal(isAllowedOAuthStartUrl(url.replace('accounts.kalvoe.com', 'accounts.evil.test'), mine), false);
  assert.match(read('mobile-expo/App.tsx'), /passkeys: true,/);
});
