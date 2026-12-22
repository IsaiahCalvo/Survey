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

function open({ store = new Map(), now = 1_000_000_000, started = false, onLine = true, protocol = 'https:', native = false } = {}) {
  const listeners = {};
  const page = { reloads: 0, timers: [], notes: [], store };
  const element = () => ({ style: {}, setAttribute() {}, addEventListener() {}, append(...kids) { this.kids = kids; } });
  const window = {
    location: { protocol, origin: 'https://survey.test', reload: () => { page.reloads += 1; } },
    navigator: { onLine },
    sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    ...(native ? { Capacitor: {} } : {}),
  };
  const root = { querySelector: () => (started ? null : {}), append: (note) => page.notes.push(note) };
  const document = { getElementById: () => root, createElement: element };
  vm.runInNewContext(script, { window, document, setTimeout: (fn, ms) => page.timers.push({ fn, ms }), Date: { now: () => now } });
  page.fire = (type, event) => (listeners[type] || []).forEach((fn) => fn(event));
  page.miss = (src = 'https://survey.test/assets/main-AB12.js') => page.fire('error', { target: { tagName: 'SCRIPT', src } });
  page.tick = () => page.timers.splice(0).forEach((t) => t.fn());
  return page;
}

test('a file missing at the start loads the page again soon, then every ten seconds', () => {
  const store = new Map();
  const first = open({ store });
  first.miss();
  first.miss();
  assert.deepEqual(first.timers.map((t) => t.ms), [1500]);
  first.tick();
  assert.equal(first.reloads, 1);
  const second = open({ store, now: 1_000_002_000 });
  second.fire('unhandledrejection', { reason: new Error('Failed to fetch dynamically imported module: https://survey.test/assets/main-AB12.js') });
  assert.deepEqual(second.timers.map((t) => t.ms), [10000]);
});

test('after two minutes it stops and says so', () => {
  const page = open({ store: new Map([['survey:boot-first-miss', '1000000000']]), now: 1_000_121_000 });
  page.miss();
  assert.equal(page.timers.length, 0);
  assert.equal(page.notes.length, 1);
  assert.match(page.notes[0].kids[0].textContent, /Survey didn't load/);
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
  page.fire('online');
  assert.equal(page.reloads, 1);
});
