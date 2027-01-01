// KAL-1086: passkeys and two-step sign-in, the parts that need no browser.
// The server's own rules: tests/e2e-signed-in/second-step-server.spec.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { needsSecondStep, provenFactors, sessionNeedsSecondStep } from '../src/utils/secondStep.js';
import { readStoredAuthUser } from '../src/utils/storedAuthUser.js';
import { watchKalvoeAccount } from '../src/utils/kalvoeSharedAuthStorage.js';
import { askForPasskey, readPasskeyAsk } from '../src/utils/passkeyHandOver.js';
import { appReturn, desktopReturn } from '../src/accounts/appReturn.js';
import { readAccountsRequest } from '../src/accounts/accountsRequest.js';
import { isPasskeyCancel, passkeysAreOn, passkeyWay } from '../src/services/passkeys.js';
import { secondStepErrorMessage } from '../src/components/authFlow.js';
import { withRenewedSignIn } from '../src/utils/signInClock.js';
import { thisDevice } from '../src/accounts/thisDevice.js';
import { createLinkedIdentityActions } from '../src/utils/linkedIdentities.js';

const token = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const app = { id: 'f1', status: 'verified' };
const session = (claims, factors = [app]) => ({ access_token: token(claims), refresh_token: 'r', user: { id: 'u1', factors } });
const byPassword = { aal: 'aal1', amr: [{ method: 'password', timestamp: 1 }] };

test('a password alone is half a sign-in once an authenticator app is proven', () => {
  assert.equal(sessionNeedsSecondStep(session(byPassword)), true);
  assert.equal(sessionNeedsSecondStep(session(byPassword, [{ id: 'f1', status: 'unverified' }])), false);
  assert.equal(sessionNeedsSecondStep(session(byPassword, [])), false);
  assert.equal(sessionNeedsSecondStep(session({ ...byPassword, aal: 'aal2' })), false);
  assert.equal(sessionNeedsSecondStep(session({ aal: 'aal1', amr: [{ method: 'passkey', timestamp: 1 }] })), false);
  assert.equal(sessionNeedsSecondStep(session({ ...byPassword, client_id: 'agent' })), false);
  assert.equal(sessionNeedsSecondStep(null), false);
  assert.equal(needsSecondStep(`Bearer ${token(byPassword)}`, { factors: [app] }), true);
  assert.deepEqual(provenFactors({ factors: 'odd' }), []);
});

test('the edge functions hold the same rule, byte for byte', () => {
  const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.equal(read('../supabase/functions/_shared/secondStep.js'), read('../src/utils/secondStep.js'));
});

test('every edge function that reads who is calling also asks for the second step', () => {
  const root = new URL('../supabase/functions/', import.meta.url);
  const files = [...fs.globSync('*/index.ts', { cwd: root }), '_shared/sheetSync/service.js'];
  const reads = files.filter((file) => /\.auth\.getUser\(/.test(fs.readFileSync(new URL(file, root), 'utf8')));
  assert.ok(reads.length >= 17, String(reads.length));
  for (const file of reads) assert.match(fs.readFileSync(new URL(file, root), 'utf8'), /needsSecondStep\(/, file);
});

test('a half sign-in saved here is nobody, and never reloads the page', () => {
  const storage = { getItem: () => JSON.stringify(session(byPassword)) };
  assert.equal(readStoredAuthUser('key', storage), null);

  const timers = [];
  const cookie = `kv_sb_auth=${encodeURIComponent(JSON.stringify(session(byPassword)))}`;
  const browser = {
    location: { hostname: 'survey.kalvoe.com' },
    document: { cookie, visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {}, removeEventListener() {},
    setInterval: (run) => { timers.push(run); return 1; }, clearInterval() {},
    setTimeout: (run) => { run(); return 2; }, clearTimeout() {},
  };
  let changes = 0;
  const watch = (signedInAs) => {
    timers.length = 0;
    watchKalvoeAccount(browser, () => signedInAs, () => { changes += 1; }, (stored) => !sessionNeedsSecondStep(stored));
    timers[0]();
  };
  watch(null);
  assert.equal(changes, 0);
  watch('someone-else');
  assert.equal(changes, 1);
});

const back = 'http://127.0.0.1:51234/0123456789abcdef01234567';
const allowed = (address) => appReturn(address) || desktopReturn(address);

test('a passkey sign-in goes back to the app that asked, and only it can read it', () => {
  const ask = askForPasskey({ app: 'survey', back });
  const seen = readPasskeyAsk(new URL(ask.url).hash, allowed);
  const answer = seen.finished('refresh-token.1');
  assert.ok(answer.startsWith(`${back}?`));
  assert.doesNotMatch(decodeURIComponent(answer), /refresh-token/);
  assert.deepEqual(ask.read(answer), { refreshToken: 'refresh-token.1' });
  assert.deepEqual(ask.read(seen.cancelled()), { cancelled: true });
  // Another ask, another key: neither its answer nor a made-up one is taken.
  const other = askForPasskey({ app: 'survey', back });
  assert.throws(() => other.read(answer));
  assert.throws(() => ask.read(`${back}?code=abc`));
  // Nothing of the ask reaches a server: it all stands after the #.
  assert.equal(new URL(ask.url).search, '');
});

test('the page answers our own apps and nobody else', () => {
  for (const mine of [back, 'walkthrough://auth-callback', 'https://survey.kalvoe.com/auth/native-return']) {
    assert.ok(readPasskeyAsk(new URL(askForPasskey({ app: 'walkthru', back: mine }).url).hash, allowed), mine);
  }
  for (const other of ['https://evil.test/', 'http://127.0.0.1.evil.test:80/0123456789abcdef01234567', 'http://127.0.0.1:51234/', 'http://localhost:51234/0123456789abcdef01234567', 'javascript:alert(1)']) {
    assert.equal(readPasskeyAsk(new URL(askForPasskey({ app: 'survey', back: other }).url).hash, allowed), null, other);
  }
  assert.equal(readPasskeyAsk(new URL(askForPasskey({ app: 'other', back }).url).hash, allowed), null);
  assert.equal(readPasskeyAsk('', allowed), null);
});

test('the pages of the accounts address', () => {
  assert.equal(readAccountsRequest(new URL('https://accounts.kalvoe.com/security')).page, 'security');
  assert.equal(readAccountsRequest(new URL('https://accounts.kalvoe.com/passkey')).page, 'passkey');
});

test('a passkey is offered only where there is a way to one', async () => {
  const at = (href, more = {}) => ({ location: new URL(href), navigator: { credentials: {} }, PublicKeyCredential() {}, ...more });
  assert.equal(passkeyWay(at('https://accounts.kalvoe.com/sign-in')), 'here');
  assert.equal(passkeyWay(at('https://accounts.kalvoe.com/sign-in', { PublicKeyCredential: undefined })), '');
  assert.equal(passkeyWay(at('https://surveytool.app/')), '');
  assert.equal(passkeyWay(at('file:///app/index.html', { electronAPI: { browserSignIn: {} } })), 'outside');
  const shell = (caps) => at('https://survey.kalvoe.com/mobile', { ReactNativeWebView: { postMessage() {} }, __surveyNativeShell: { oauthSession: true, oauthRedirectTo: 'x://y', ...caps } });
  assert.equal(passkeyWay(shell({})), '');
  assert.equal(passkeyWay(shell({ passkeys: true })), 'outside');
  assert.equal(await passkeysAreOn({ url: '', publicKey: '' }), false);
  const server = { url: 'http://s', publicKey: 'k' };
  assert.equal(await passkeysAreOn({ ...server, fetchImpl: async () => { throw new Error('offline'); } }), false);
  assert.equal(await passkeysAreOn({ ...server, fetchImpl: async () => new Response('{"passkeys_enabled":true}') }), true);
  assert.equal(isPasskeyCancel({ name: 'WebAuthnError', cause: { name: 'NotAllowedError' } }), true);
  assert.equal(isPasskeyCancel({ name: 'AuthApiError' }), false);
});

test('two-step sign-in turned on elsewhere asks for a new key at once', async () => {
  let renewed = 0;
  const refused = () => new Response('{"code":"42501","message":"second_step_needed"}', { status: 403 });
  const ask = withRenewedSignIn(async () => refused(), { publicKey: 'public', renew: async () => { renewed += 1; return null; } });
  await ask('https://x.test/rest/v1/documents', { headers: { authorization: 'Bearer mine' } });
  assert.equal(renewed, 1);
});

test('plain words for a wrong code', () => {
  assert.match(secondStepErrorMessage({ code: 'mfa_verification_failed' }), /isn't right/);
  assert.match(secondStepErrorMessage({ code: 'recovery_code_wait' }), /an hour/);
  assert.match(secondStepErrorMessage({ message: 'pq: relation missing' }), /on our side/);
});

test('a passkey is named after the device it was made on', () => {
  assert.equal(thisDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)' }), 'iPhone');
  assert.equal(thisDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }), 'iPad');
  assert.equal(thisDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }), 'Mac');
  assert.equal(thisDevice({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }), 'Windows');
});

test('linking or unlinking Google or Microsoft asks the server first', async () => {
  const steps = [];
  const google = { provider: 'google', identity_id: 'g', user_id: 'u1' };
  const auth = {
    getUserIdentities: async () => ({ data: { identities: [{ provider: 'email', identity_id: 'e', user_id: 'u1' }, google] }, error: null }),
    unlinkIdentity: async () => { steps.push('unlink'); return { error: null }; },
    linkIdentity: async () => { steps.push('link'); return { data: { url: null }, error: null }; },
  };
  const actions = createLinkedIdentityActions(auth, () => 'https://survey.kalvoe.com/', { askToChange: async () => { steps.push('ask'); }, linkOnAccountsPage: () => false });
  await actions.unlinkIdentityAccount(google);
  assert.deepEqual(steps, ['ask', 'unlink']);
  steps.length = 0;
  await actions.linkGoogleAccount().catch(() => {});
  assert.equal(steps[0], 'ask');
});
