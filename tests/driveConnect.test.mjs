// KAL-977: "Connect" in the OneDrive and Google Drive dialogs. An expired
// sign-in was still listed as connected, so connecting again "worked" in two
// seconds without the person saying yes and the picker showed the same error;
// a blocked or cancelled sign-in left the dialog waiting for five minutes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { runDriveConnect } from '../src/services/driveConnect.js';
import { CLAIM_KEY, CLAIM_RESULT_KEY, rememberClaim } from '../src/services/sheetSyncClaim.js';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = { location: { origin: 'https://surveytool.app' }, open: () => { throw new Error('the web opens its tab through openTab'); } };

const on = (yes) => ({ microsoft: { connected: yes }, google: { connected: yes } });

/** `rounds[n]` runs before the n-th poll; `connected` is what `status` says. */
function setup({ connected = false, rounds = [], claim = () => ({}), tab = true } = {}) {
  store.clear();
  const s = { connected, calls: [], polls: 0, sentTo: null, pages: [], order: [] };
  s.tab = tab ? { closed: false, location: { replace: (url) => { s.sentTo = url; } }, close: () => { s.tab.closed = true; } } : null;
  s.opts = {
    kind: 'web',
    openTab: () => { s.order.push('tab'); return s.tab; },
    onPage: (page) => s.pages.push(page),
    call: async (action, body) => {
      s.order.push(action);
      s.calls.push(action);
      if (action === 'connect') return { url: 'https://login.test/consent' };
      if (action === 'claim') { const res = claim(body, s); if (!res.error) s.connected = true; return res; }
      return on(s.connected);
    },
    wait: async () => {
      if (s.polls > 8) throw new Error('still waiting');
      rounds[s.polls]?.(s);
      s.polls += 1;
    },
  };
  return s;
}

for (const provider of ['msgraph', 'google']) {
  test(`${provider}: connecting again after the sign-in ended waits for the yes`, async () => {
    const s = setup({ connected: true, rounds: [null, null, () => rememberClaim(provider, 'ABCD-EFGH')] });
    assert.deepEqual(await runDriveConnect(provider, s.opts), { ok: true });
    assert.equal(s.polls, 3, 'an old "connected" does not count');
    assert.ok(s.calls.includes('claim'));
    assert.equal(store.get(CLAIM_KEY), undefined, 'the code is used once');
  });

  test(`${provider}: the tab opens during the click, before the server is asked`, async () => {
    const s = setup({ rounds: [() => { s.connected = true; }] });
    assert.deepEqual(await runDriveConnect(provider, s.opts), { ok: true });
    assert.equal(s.order[0], 'tab');
    assert.equal(s.sentTo, 'https://login.test/consent');
    assert.deepEqual(s.pages, [{ url: 'https://login.test/consent', blocked: false }]);
  });

  test(`${provider}: a blocked tab hands over the link, and the sign-in still finishes`, async () => {
    const s = setup({ tab: false, rounds: [() => rememberClaim(provider, 'ABCD-EFGH')] });
    assert.deepEqual(await runDriveConnect(provider, s.opts), { ok: true });
    assert.deepEqual(s.pages, [{ url: 'https://login.test/consent', blocked: true }]);
  });

  test(`${provider}: saying no on the consent page ends the wait at once, with the reason`, async () => {
    const page = readFileSync(new URL('../public/google-connected.html', import.meta.url), 'utf8');
    const script = page.slice(page.lastIndexOf('<script>') + 8, page.lastIndexOf('</script>'));
    const element = { textContent: '', hidden: false, addEventListener() {} };
    const open = (search) => vm.runInNewContext(script, {
      URLSearchParams, URL, JSON, Date, localStorage, setTimeout() {}, setInterval() {}, clearInterval() {}, history: { replaceState() {} },
      location: { search, hash: '', pathname: '/google-connected.html', origin: 'https://surveytool.app' }, window: { addEventListener() {} }, navigator: {},
      document: { getElementById: () => element },
    });
    const query = provider === 'google' ? '?result=cancelled' : '?provider=msgraph&result=cancelled';
    const s = setup({ rounds: [null, () => open(query)] });
    const res = await runDriveConnect(provider, s.opts);
    assert.equal(res.ok, false);
    assert.match(res.error, /was not connected: you stopped before saying yes\.$/);
    assert.equal(s.polls, 2);
    // A personal Microsoft account can pick another one on that page: keep waiting.
    store.delete(CLAIM_RESULT_KEY);
    open('?provider=msgraph&result=personal');
    assert.equal(store.get(CLAIM_RESULT_KEY), undefined);
  });
}

test('a refused code says why; an unreachable server keeps the code and tries again', async () => {
  const refused = setup({ rounds: [() => rememberClaim('msgraph', 'ABCD-EFGH')], claim: () => ({ error: 'That code ran out.', code: 'bad_code' }) });
  assert.deepEqual(await runDriveConnect('msgraph', refused.opts), { ok: false, error: 'That code ran out.' });
  let tries = 0;
  const offline = setup({ rounds: [() => rememberClaim('msgraph', 'ABCD-EFGH')], claim: () => { tries += 1; return tries < 3 ? { error: 'Check your connection.' } : {}; } });
  assert.deepEqual(await runDriveConnect('msgraph', offline.opts), { ok: true });
  assert.equal(tries, 3);
});

test('closing the dialog ends the wait; a server that cannot start closes the blank tab', async () => {
  const stop = new AbortController();
  const s = setup({ rounds: [null, () => stop.abort()] });
  assert.equal((await runDriveConnect('google', { ...s.opts, signal: stop.signal })).cancelled, true);
  const down = setup();
  assert.deepEqual(await runDriveConnect('google', { ...down.opts, call: async () => ({ error: 'Not set up yet.' }) }), { ok: false, error: 'Not set up yet.' });
  assert.equal(down.tab.closed, true);
});
