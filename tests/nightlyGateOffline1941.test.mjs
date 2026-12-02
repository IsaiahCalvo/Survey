// Tester #1941: Nightly started with its server out of reach, the failed
// tester check counted as a denial, and the "Survey Nightly is for testers"
// screen covered a drawing saved for offline use until a reload. Now a check
// that gets no answer keeps this device's last answer for that account, and
// runs again on 'online'. A real denial or a database error still shuts the
// gate (#1599), and an account never checked here stays out while offline.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  admitsNightly, checkNightlyAccessState, installNightlyGate, lastNightlyAccess,
} from '../src/nightlyGate.js';

const session = { user: { id: 'u1' } };
const rpc = (result) => ({ rpc: async () => (typeof result === 'function' ? result() : result) });

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}

function fakeDoc() {
  const nodes = new Map();
  const make = (tag) => ({
    tag, id: '', style: {}, attrs: {}, innerHTML: '',
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelector() { return { addEventListener() {}, disabled: false, textContent: '' }; },
    remove() { nodes.delete(this.id); },
  });
  return {
    getElementById: (id) => nodes.get(id) || null,
    createElement: make,
    body: { appendChild: (el) => nodes.set(el.id, el) },
    gateShown: () => nodes.has('survey-nightly-gate'),
  };
}

function fakeWin() {
  const handlers = {};
  return { addEventListener: (type, fn) => { handlers[type] = fn; }, fire: (type) => handlers[type]?.() };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test('a failed fetch or a thrown call is unreachable; a database error is a denial', async () => {
  assert.equal(await checkNightlyAccessState(rpc({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' } }), session), 'unreachable');
  assert.equal(await checkNightlyAccessState({ rpc: async () => { throw new TypeError('Failed to fetch'); } }, session), 'unreachable');
  assert.equal(await checkNightlyAccessState(rpc({ data: null, error: { message: 'boom', code: '' } }), session, { nav: { onLine: false } }), 'unreachable');
  assert.equal(await checkNightlyAccessState(rpc({ data: null, error: { message: 'no such function', code: '42883' } }), session), 'denied');
  assert.equal(await checkNightlyAccessState(rpc({ data: false, error: null }), session), 'denied');
  assert.equal(await checkNightlyAccessState(rpc({ data: true, error: null }), session), 'allowed');
});

test('offline, only an account last seen approved on this device gets in', () => {
  assert.equal(admitsNightly('unreachable', true), true);
  assert.equal(admitsNightly('unreachable', false), false);
  assert.equal(admitsNightly('unreachable', null), false);
  assert.equal(admitsNightly('denied', true), false);
  assert.equal(admitsNightly('allowed', null), true);
});

test('an approved tester who opens Nightly offline keeps their drawing, and the check runs again online', async () => {
  const storage = memoryStorage();
  const doc = fakeDoc();
  const win = fakeWin();
  let answer = { data: true, error: null };
  let calls = 0;
  const supabase = {
    rpc: async () => { calls += 1; return answer; },
    auth: { getSession: async () => ({ data: { session } }), onAuthStateChange() {} },
  };
  installNightlyGate(supabase, doc, { storage, win });
  await tick(); await tick();
  assert.equal(doc.gateShown(), false);
  assert.equal(lastNightlyAccess('u1', storage), true, 'the answer is kept for offline starts');

  // A later start with the server out of reach: no gate over the drawing.
  answer = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } };
  const doc2 = fakeDoc();
  const win2 = fakeWin();
  installNightlyGate(supabase, doc2, { storage, win: win2 });
  await tick(); await tick();
  assert.equal(doc2.gateShown(), false);

  // Back online, the check runs again and a removal from the list now shows.
  answer = { data: false, error: null };
  const before = calls;
  win2.fire('online');
  await tick(); await tick();
  assert.equal(calls, before + 1);
  assert.equal(doc2.gateShown(), true);
  assert.equal(lastNightlyAccess('u1', storage), false);
});

test('an account never checked on this device stays behind the gate offline, then gets in online', async () => {
  const storage = memoryStorage();
  const doc = fakeDoc();
  const win = fakeWin();
  let answer = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } };
  const supabase = {
    rpc: async () => answer,
    auth: { getSession: async () => ({ data: { session } }), onAuthStateChange() {} },
  };
  installNightlyGate(supabase, doc, { storage, win });
  await tick(); await tick();
  assert.equal(doc.gateShown(), true);
  answer = { data: true, error: null };
  win.fire('online');
  await tick(); await tick();
  assert.equal(doc.gateShown(), false);
});
