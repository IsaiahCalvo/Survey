// Right after a release the site can serve index.html before all its files.
// Until the first screen is drawn, a missing file loads the page again for two
// minutes, then Survey says so (Plot showed the same gap live, 2026-12-22).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const script = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
  .map((m) => m[1]).find((body) => body.includes('survey:boot-first-miss'));

function open({ store = new Map(), now = 1_000_000_000, started = false, onLine = true, protocol = 'https:', native = false, answers = [] } = {}) {
  const listeners = {};
  const page = { reloads: 0, timers: [], notes: [], asked: [], store };
  const element = () => ({ style: {}, setAttribute() {}, addEventListener() {}, append(...kids) { this.kids = kids; } });
  const window = {
    location: { protocol, origin: 'https://survey.test', reload: () => { page.reloads += 1; } },
    navigator: { onLine },
    sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    fetch: async (file, options) => {
      page.asked.push([file, options.method, options.cache]);
      const type = answers.shift();
      if (!type) throw new TypeError('Failed to fetch');
      return { ok: true, headers: { get: () => type } };
    },
    ...(native ? { Capacitor: {} } : {}),
  };
  const root = { querySelector: () => (started ? null : {}), append: (note) => page.notes.push(note) };
  const document = { documentElement: { getAttribute: () => null }, getElementById: () => root, createElement: element };
  vm.runInNewContext(script, { window, document, setTimeout: (fn, ms) => page.timers.push({ fn, ms }), Date: { now: () => now } });
  page.fire = (type, event) => (listeners[type] || []).forEach((fn) => fn(event));
  page.miss = (src = 'https://survey.test/assets/main-AB12.js') => page.fire('error', { target: { tagName: 'SCRIPT', src } });
  page.tick = () => page.timers.splice(0).forEach((t) => t.fn());
  return page;
}

test('a file missing at the start loads the page again soon, then as soon as the file is there', async () => {
  const store = new Map();
  const first = open({ store });
  first.miss();
  first.miss();
  assert.deepEqual(first.timers.map((t) => t.ms), [1500]);
  first.tick();
  assert.equal(first.reloads, 1);
  // No answer, then the page itself in place of the file, then the file.
  const second = open({ store, now: 1_000_002_000, answers: ['', 'text/html; charset=utf-8', 'text/javascript'] });
  second.fire('unhandledrejection', { reason: new Error('Failed to fetch dynamically imported module: https://survey.test/assets/main-AB12.js') });
  for (const reloads of [0, 0, 1]) {
    assert.deepEqual(second.timers.map((t) => t.ms), [2000]);
    second.tick();
    await new Promise((done) => { setImmediate(done); });
    assert.equal(second.reloads, reloads);
  }
  assert.deepEqual(second.asked, Array(3).fill(['https://survey.test/assets/main-AB12.js', 'HEAD', 'no-store']));
});

test('a missing file with no name still loads the page again after ten seconds', () => {
  const page = open({ store: new Map([['survey:boot-first-miss', '1000000000']]), now: 1_000_002_000 });
  page.fire('unhandledrejection', { reason: new Error('Importing a module script failed.') });
  assert.deepEqual(page.timers.map((t) => t.ms), [10000]);
});

test('after two minutes it stops and says so', () => {
  const page = open({ store: new Map([['survey:boot-first-miss', '1000000000']]), now: 1_000_121_000 });
  page.miss();
  assert.equal(page.timers.length, 0);
  assert.equal(page.notes.length, 1);
  assert.match(page.notes[0].kids[0].textContent, /Survey didn't load/);
});

test('a long wait says so, and the same words change when it gives up', async () => {
  const page = open({ store: new Map([['survey:boot-first-miss', '1000000000']]), now: 1_000_002_000 });
  page.miss();
  for (const notes of [0, 0, 1, 1]) {
    page.tick();
    await new Promise((done) => { setImmediate(done); });
    assert.equal(page.notes.length, notes);
  }
  assert.match(page.notes[0].kids[0].textContent, /Still trying/);
});

test('it never reloads over a running app, for another site\'s file, or in the desktop and phone apps', () => {
  for (const options of [{ started: true }, { protocol: 'file:' }, { native: true }]) {
    const page = open(options);
    page.miss();
    assert.equal(page.timers.length, 0, JSON.stringify(options));
  }
  const page = open();
  page.miss('https://fonts.googleapis.com/x.js');
  page.fire('unhandledrejection', { reason: new Error('something else') });
  assert.equal(page.timers.length, 0);
});

test('offline it waits for the connection', () => {
  const page = open({ onLine: false });
  page.miss();
  assert.equal(page.timers.length + page.reloads, 0);
  assert.match(page.notes[0].kids[0].textContent, /You're offline/);
  page.fire('online');
  assert.equal(page.reloads, 1);
});
