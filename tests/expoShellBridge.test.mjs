// The Expo phone app is a web view: it can't download, and another site would
// load over the app. The shell saves files and opens links for the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  consentProviderOf, createShellFileSaver, placeForShellLoad, readFileChunk, safeShellFileName,
} from '../mobile-expo/src/nativeShellProtocol.js';
import { SHELL_FILE_RESULT_EVENT, shareThroughExpoShell } from '../src/mobile/expoShellFiles.js';
import { installNativeDownloadShim } from '../src/mobile/nativeDownloadShim.js';
import { CONSENT_RETURN_EVENT, installNativeDeepLinks } from '../src/mobile/nativeDeepLinks.js';
import { createLinkedIdentityActions } from '../src/utils/linkedIdentities.js';
import { nativeShellAuth, signedAnswerToLink } from '../src/utils/nativeOAuthSession.js';

globalThis.FileReader ??= class {
  readAsDataURL(blob) {
    blob.arrayBuffer().then((b) => { this.result = `data:;base64,${Buffer.from(b).toString('base64')}`; this.onload(); });
  }
};

function memoryStore({ failPresent = false } = {}) {
  const files = new Map();
  const shown = [];
  return {
    files,
    shown,
    async create(name) { const uri = `mem/${name}`; files.set(uri, []); return uri; },
    async append(uri, base64) { files.get(uri).push(Buffer.from(base64, 'base64')); },
    async present(uri, name, mime) {
      if (failPresent) throw new Error('no');
      shown.push({ name, mime, bytes: Buffer.concat(files.get(uri)) });
    },
    async remove(uri) { files.delete(uri); },
  };
}

// The page and the shell joined up, as in the app.
function phone(store, caps = { files: true }) {
  const win = new EventTarget();
  const saver = createShellFileSaver((id, ok) => {
    win.dispatchEvent(new CustomEvent(SHELL_FILE_RESULT_EVENT, { detail: { id, ok } }));
  }, store);
  return Object.assign(win, {
    __surveyNativeShell: caps,
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
    clearTimeout,
    ReactNativeWebView: { postMessage: (raw) => { const c = readFileChunk(JSON.parse(raw)); if (c) void saver.take(c); } },
  });
}

test('a file bigger than one piece reaches the share sheet byte for byte', async () => {
  const bytes = Buffer.from(Array.from({ length: 1_000_001 }, (_, i) => (i * 31) % 256));
  const store = memoryStore();
  await shareThroughExpoShell(new Blob([bytes], { type: 'application/pdf' }), 'Level 1: north/south.pdf', phone(store));
  assert.equal(store.shown.length, 1);
  assert.equal(store.shown[0].name, 'Level 1 north south.pdf');
  assert.equal(store.shown[0].mime, 'application/pdf');
  assert.ok(store.shown[0].bytes.equals(bytes));
  assert.equal(store.files.size, 0, 'nothing is left in the cache');
});

test('a file the phone could not save says so', async () => {
  await assert.rejects(shareThroughExpoShell(new Blob(['x']), 'a.csv', phone(memoryStore({ failPresent: true }))));
});

test('a missing piece drops the file, and the next file still works', async () => {
  const answers = [];
  const store = memoryStore();
  const saver = createShellFileSaver((id, ok) => answers.push([id, ok]), store);
  const piece = (id, index, last) => ({ id, index, last, name: 'a.txt', mime: '', data: 'YWJj' });
  saver.take(piece('one', 0, false));
  saver.take(piece('one', 2, true));
  await saver.take(piece('two', 0, true));
  assert.deepEqual(answers, [['one', false], ['two', true]]);
  assert.equal(store.shown.length, 1);
});

test('an export click in the phone app goes to the shell, not the web view', async () => {
  const store = memoryStore();
  const win = phone(store);
  let native = 0;
  class A { constructor(attrs) { this.attrs = attrs; this.href = attrs.href; } getAttribute(k) { return this.attrs[k] ?? null; } }
  A.prototype.click = () => { native += 1; };
  win.HTMLAnchorElement = A;
  assert.equal(installNativeDownloadShim(win), true);
  new A({ href: 'data:text/csv;base64,YSxi', download: 'marks.csv' }).click();
  for (let i = 0; i < 100 && !store.shown.length; i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.equal(store.shown[0].bytes.toString(), 'a,b');
  assert.equal(native, 0);
});

test('file names are safe and keep their ending', () => {
  assert.equal(safeShellFileName('../../etc/a?b.pdf'), 'etc a b.pdf');
  assert.equal(safeShellFileName(''), 'Survey file');
  assert.equal(safeShellFileName(`${'n'.repeat(300)}.xlsx`), `${'n'.repeat(120)}.xlsx`);
});

test('a tapped link to another site opens over the app; the app itself stays', () => {
  const origin = 'https://survey.kalvoe.com';
  const here = `${origin}/mobile`;
  const place = (request, at = here) => placeForShellLoad(request, at, origin);
  assert.equal(place({ url: `${origin}/mobile?x=1`, navigationType: 'click' }), 'app');
  assert.equal(place({ url: 'https://claude.com/', navigationType: 'click', isTopFrame: true }), 'outside');
  assert.equal(place({ url: 'mailto:support@kalvoe.com', navigationType: 'click' }), 'outside');
  assert.equal(place({ url: 'tel:123', navigationType: 'other' }), 'outside');
  assert.equal(place({ url: `blob:${origin}/1`, navigationType: 'other' }), 'drop');
  assert.equal(place({ url: 'about:blank' }), 'app');
  assert.equal(place({ url: 'https://claude.com/', isTopFrame: false }), 'app');
  // Stripe's pay page, and the links on it, stay in place.
  assert.equal(place({ url: 'https://checkout.stripe.com/c/pay', navigationType: 'other' }), 'app');
  assert.equal(place({ url: 'https://stripe.com/legal', navigationType: 'click' }, 'https://checkout.stripe.com/c/pay'), 'app');
});

test('only the real Google and Microsoft pages open in the sign-in sheet', () => {
  assert.equal(consentProviderOf('https://accounts.google.com/o/oauth2/v2/auth?x=1'), 'google');
  assert.equal(consentProviderOf('https://login.microsoftonline.com/common/oauth2/v2.0/authorize'), 'msgraph');
  assert.equal(consentProviderOf('https://accounts.google.com.evil.test/'), null);
  assert.equal(consentProviderOf('http://accounts.google.com/'), null);
});

test('the code from a Drive sign-in reaches the waiting page, and closing it ends the wait', () => {
  const kept = new Map();
  const before = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { setItem: (k, v) => kept.set(k, v), getItem: (k) => kept.get(k) ?? null, removeItem: (k) => kept.delete(k) } });
  try {
    const win = phone(memoryStore());
    assert.equal(installNativeDeepLinks(win), true);
    win.dispatchEvent(new CustomEvent(CONSENT_RETURN_EVENT, { detail: { url: 'com.kalvoe.survey://sheet-connected?provider=google&code=ABCD-1234' } }));
    assert.equal(JSON.parse(kept.get('survey-sheet-sync-claim')).code, 'ABCD-1234');
    win.dispatchEvent(new CustomEvent(CONSENT_RETURN_EVENT, { detail: { cancelled: 'msgraph' } }));
    const result = JSON.parse(kept.get('survey-sheet-sync-claim-result'));
    assert.deepEqual([result.provider, result.ok, result.result], ['msgraph', false, 'cancelled']);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: before });
  }
});

test('linking Google in the phone app uses the sign-in sheet and keeps the new session', async () => {
  const seen = {};
  const auth = {
    linkIdentity: async (options) => { seen.options = options.options; return { data: { url: 'https://accounts.google.com/o' }, error: null }; },
    setSession: async (tokens) => { seen.tokens = tokens; return { error: null }; },
  };
  const shellAuth = () => ({ oauthSession: true, consentPages: true, oauthRedirectTo: 'exp://back' });
  const link = (url) => createLinkedIdentityActions(auth, () => 'https://web', { shellAuth, openSession: async () => url }).linkGoogleAccount();
  await link({ url: 'exp://back#access_token=a&refresh_token=b' });
  assert.equal(seen.options.redirectTo, 'exp://back');
  assert.equal(seen.options.skipBrowserRedirect, true);
  assert.deepEqual(seen.tokens, { access_token: 'a', refresh_token: 'b' });
  await assert.rejects(link({ url: 'exp://back#error=x&error_description=Already+linked' }), /Already linked/);
  await link({ cancelled: true });
  // On the web nothing changes.
  await createLinkedIdentityActions(auth, () => 'https://web').linkGoogleAccount();
  assert.equal(seen.options.redirectTo, 'https://web');
  assert.equal('skipBrowserRedirect' in seen.options, false);
});

test('linking in the phone app adds the signed answer to the account; a code is never traded', async () => {
  const START = 'https://cvamwtpsuvxvjdnotbeg.supabase.co/auth/v1/authorize?provider=google&redirect_to=exp%3A%2F%2Fback';
  const win = { __surveyNativeShell: { oauthSession: true, oauthRedirectTo: 'exp://back', consentPages: true, kalvoeSignIn: true }, ReactNativeWebView: { postMessage() {} } };
  const run = async (answer, error = null) => {
    const seen = { linked: [], older: 0 };
    const auth = {
      linkIdentity: async (given) => {
        if (given.token) { seen.linked.push(given); return { error }; }
        seen.older += 1;
        return { data: { url: 'https://accounts.google.com/o' }, error: null };
      },
    };
    await createLinkedIdentityActions(auth, () => 'https://web', {
      shellAuth: () => nativeShellAuth(win),
      openSession: async () => ({ cancelled: true }),
      askSheet: (page) => signedAnswerToLink({
        ...page,
        win,
        createSignInClient: () => ({ auth: { signInWithOAuth: async () => ({ data: { url: START } }) } }),
        openSession: async (url) => {
          seen.asked = new URL(url);
          return answer(seen.asked.searchParams.get('app_state'));
        },
      }),
    }).linkGoogleAccount();
    return seen;
  };
  const good = await run((state) => ({ url: `exp://back?id_token=t&state=${state}` }));
  assert.equal(good.asked.origin, 'https://accounts.kalvoe.com');
  assert.equal(good.asked.searchParams.get('app_only'), '1');
  assert.equal(good.linked[0].token, 't');
  assert.equal(good.older, 0);
  for (const closed of [() => ({ cancelled: true }), (state) => ({ url: `exp://back?error=access_denied&state=${state}` })]) {
    assert.deepEqual((({ linked, older }) => ({ linked, older }))(await run(closed)), { linked: [], older: 0 });
  }
  for (const other of [
    (state) => ({ url: `exp://back?code=c&state=${state}` }), () => ({ url: 'exp://back?id_token=t&state=other' }),
    (state) => ({ url: `exp://back?error=server_error&state=${state}` }),
  ]) assert.deepEqual((({ linked, older }) => ({ linked, older }))(await run(other)), { linked: [], older: 1 });
  await assert.rejects(run((state) => ({ url: `exp://back?id_token=t&state=${state}` }), Object.assign(new Error('taken'), { code: 'identity_already_exists' })), /taken/);
});

test('the shell tells the page it saves files and opens consent pages', () => {
  const app = readFileSync(new URL('../mobile-expo/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /consentPages: true,\s+files: true,/);
});
