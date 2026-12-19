// Settings -> General -> Appearance (KAL-907 follow-up, owner 2026-12-17: the
// theme choices match across Survey, Walkthru and Plot). Light, Dark or Match
// system; dark until the user picks; saved on this device under
// kalvoe.appearance; set before the first paint; Match system follows the
// device while the app is open. src/appearance.js, index.html,
// src/components/AccountSettings.jsx.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import {
  APPEARANCE_CHANGED_EVENT, APPEARANCE_CHOICES, APPEARANCE_KEY, DEFAULT_APPEARANCE, THEME_COLORS,
  applyAppearance, currentTheme, installAppearance, normalizeAppearance, readAppearance,
  resolveTheme, systemTheme, writeAppearance,
} from '../src/appearance.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function fakeDoc() {
  const attrs = new Map();
  const metas = { 'meta[name="theme-color"]': new Map(), 'meta[name="color-scheme"]': new Map() };
  return {
    documentElement: {
      style: {},
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      removeAttribute: (k) => attrs.delete(k),
    },
    querySelector: (sel) => (metas[sel] ? { setAttribute: (k, v) => metas[sel].set(k, v) } : null),
    meta: (sel) => metas[sel].get('content'),
  };
}

// A device whose light / dark setting can be flipped while the app is open.
function fakeDevice(dark) {
  const listeners = new Set();
  const query = {
    get matches() { return dark; },
    addEventListener: (type, fn) => { if (type === 'change') listeners.add(fn); },
    removeEventListener: (type, fn) => { if (type === 'change') listeners.delete(fn); },
  };
  return {
    matchMedia: (q) => {
      assert.equal(q, '(prefers-color-scheme: dark)');
      return query;
    },
    flip(next) { dark = next; for (const fn of listeners) fn({ matches: dark }); },
    listenerCount: () => listeners.size,
  };
}

function fakeTarget() {
  const listeners = new Map();
  return {
    addEventListener: (type, fn) => { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    dispatchEvent: (event) => { for (const fn of listeners.get(event.type) || []) fn(event); return true; },
    fire: (type, event) => { for (const fn of listeners.get(type) || []) fn(event); },
  };
}

test('appearance: the shared key, the three choices and dark as the default', () => {
  assert.equal(APPEARANCE_KEY, 'kalvoe.appearance');
  assert.deepEqual([...APPEARANCE_CHOICES], ['light', 'dark', 'system']);
  assert.equal(DEFAULT_APPEARANCE, 'dark');
  assert.equal(readAppearance(memoryStorage()), 'dark', 'nothing saved: dark');
  assert.equal(readAppearance(memoryStorage({ [APPEARANCE_KEY]: 'sepia' })), 'dark', 'an unknown value: dark');
  assert.equal(readAppearance(null), 'dark', 'no storage: dark');
  const broken = { getItem: () => { throw new Error('blocked'); } };
  assert.equal(readAppearance(broken), 'dark', 'blocked storage: dark');
  for (const choice of APPEARANCE_CHOICES) {
    assert.equal(readAppearance(memoryStorage({ [APPEARANCE_KEY]: choice })), choice);
    assert.equal(normalizeAppearance(choice), choice);
  }
});

test('appearance: Light and Dark are fixed; Match system asks the device', () => {
  assert.equal(resolveTheme('light', fakeDevice(true).matchMedia), 'light');
  assert.equal(resolveTheme('dark', fakeDevice(false).matchMedia), 'dark');
  assert.equal(resolveTheme('system', fakeDevice(true).matchMedia), 'dark');
  assert.equal(resolveTheme('system', fakeDevice(false).matchMedia), 'light');
  assert.equal(systemTheme(null), 'dark', 'no way to ask: dark');
  assert.equal(systemTheme(() => { throw new Error('nope'); }), 'dark');
});

test('appearance: picking a choice saves it on the device and shows it at once', () => {
  const doc = fakeDoc();
  const storage = memoryStorage();
  const target = fakeTarget();
  const heard = [];
  target.addEventListener(APPEARANCE_CHANGED_EVENT, (event) => heard.push(event.detail.appearance));
  const device = fakeDevice(true);

  assert.equal(writeAppearance('light', { doc, storage, matchMedia: device.matchMedia, target }), 'light');
  assert.equal(storage.getItem(APPEARANCE_KEY), 'light');
  assert.equal(doc.documentElement.getAttribute('data-theme'), 'light');
  assert.equal(doc.documentElement.style.colorScheme, 'light');
  assert.equal(doc.meta('meta[name="theme-color"]'), THEME_COLORS.light);
  assert.equal(doc.meta('meta[name="color-scheme"]'), 'light');
  assert.equal(currentTheme(doc), 'light');

  writeAppearance('system', { doc, storage, matchMedia: device.matchMedia, target });
  assert.equal(storage.getItem(APPEARANCE_KEY), 'system');
  assert.equal(doc.documentElement.getAttribute('data-theme'), 'dark', 'the device is dark');
  assert.equal(doc.meta('meta[name="theme-color"]'), THEME_COLORS.dark);

  writeAppearance('dark', { doc, storage, matchMedia: device.matchMedia, target });
  assert.equal(doc.documentElement.getAttribute('data-theme'), 'dark');
  assert.deepEqual(heard, ['light', 'system', 'dark']);
  assert.equal(THEME_COLORS.dark, '#131315');
  assert.equal(THEME_COLORS.light, '#f4f4f6');
});

test('appearance: Match system follows the device live, and stops when the user picks', () => {
  const doc = fakeDoc();
  const storage = memoryStorage({ [APPEARANCE_KEY]: 'system' });
  const device = fakeDevice(false);
  const target = fakeTarget();
  const stop = installAppearance({ doc, storage, matchMedia: device.matchMedia, target });
  assert.equal(doc.documentElement.getAttribute('data-theme'), 'light', 'the device is light');
  device.flip(true);
  assert.equal(doc.documentElement.getAttribute('data-theme'), 'dark', 'the device went dark');
  device.flip(false);
  assert.equal(doc.documentElement.getAttribute('data-theme'), 'light', 'and back');

  // A fixed choice ignores the device.
  storage.setItem(APPEARANCE_KEY, 'dark');
  applyAppearance({ doc, storage, matchMedia: device.matchMedia });
  device.flip(false);
  assert.equal(doc.documentElement.getAttribute('data-theme'), 'dark');

  // Another tab's choice shows here (the storage event).
  storage.setItem(APPEARANCE_KEY, 'light');
  target.fire('storage', { key: APPEARANCE_KEY });
  assert.equal(doc.documentElement.getAttribute('data-theme'), 'light');

  stop();
  assert.equal(device.listenerCount(), 0, 'stopping takes the listener off');
});

// ---- before the first paint ----

function bootScript() {
  const html = read('../index.html');
  const at = html.indexOf(`getItem('${APPEARANCE_KEY}')`);
  assert.ok(at > 0, 'index.html reads the choice');
  assert.ok(at < html.indexOf('<body'), 'in <head>, before anything paints');
  const start = html.lastIndexOf('<script>', at) + '<script>'.length;
  const end = html.indexOf('</script>', at);
  return html.slice(start, end);
}

function runBoot({ saved, look, deviceDark }) {
  const attrs = new Map();
  const root = {
    style: {},
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
  };
  const seed = {};
  if (saved !== undefined) seed[APPEARANCE_KEY] = saved;
  if (look) seed['survey:look'] = '1';
  const window = {
    localStorage: memoryStorage(seed),
    matchMedia: (q) => ({ matches: q === '(prefers-color-scheme: dark)' ? deviceDark : false }),
  };
  vm.runInNewContext(bootScript(), { window, document: { documentElement: root } });
  return { theme: attrs.get('data-theme'), look: attrs.get('data-look') ?? null, scheme: root.style.colorScheme };
}

test('appearance: index.html puts the saved mode on <html> before the first paint', () => {
  assert.deepEqual(runBoot({ deviceDark: false }), { theme: 'dark', look: null, scheme: 'dark' }, 'nothing saved: dark');
  assert.deepEqual(runBoot({ saved: 'light', look: true, deviceDark: true }), { theme: 'light', look: 'suite', scheme: 'light' });
  assert.deepEqual(runBoot({ saved: 'dark', look: true, deviceDark: false }), { theme: 'dark', look: 'suite', scheme: 'dark' });
  assert.deepEqual(runBoot({ saved: 'system', look: true, deviceDark: false }), { theme: 'light', look: 'suite', scheme: 'light' });
  assert.deepEqual(runBoot({ saved: 'system', look: true, deviceDark: true }), { theme: 'dark', look: 'suite', scheme: 'dark' });
  assert.equal(runBoot({ saved: 'nonsense', deviceDark: false }).theme, 'dark');
});

test('appearance: the first frame paints the right ground in each mode', () => {
  const html = read('../index.html');
  assert.ok(html.includes(`html[data-theme="light"] body { background: ${THEME_COLORS.light}`), 'light ground');
  assert.ok(html.includes(`html[data-look="suite"] body { background: ${THEME_COLORS.dark}`), 'dark ground');
});

// ---- the setting itself ----

test('appearance: Settings -> General has the Appearance row with Light, Dark and Match system', () => {
  const src = read('../src/components/AccountSettings.jsx');
  const general = src.indexOf("activeTab === 'general' && (");
  const nextTab = src.indexOf("activeTab === 'subscription'", general);
  const row = src.indexOf('data-pref-row="appearance"');
  assert.ok(general > 0 && row > general && row < nextTab, 'the row is in the General tab');
  const block = src.slice(row, src.indexOf('</section>', row));
  assert.match(block, />Appearance</);
  assert.match(block, /<ButtonGroup/, 'the segmented control Settings uses elsewhere');
  assert.match(block, /size="sm"/);
  assert.match(block, /\{ value: 'light', label: 'Light' \},\s*\{ value: 'dark', label: 'Dark' \},\s*\{ value: 'system', label: 'Match system' \}/);
  assert.match(block, /onChange=\{\(choice\) => setAppearance\(writeAppearance\(choice\)\)\}/);
  assert.match(src, /useState\(\(\) => readAppearance\(\)\)/);
  assert.match(src, /from '\.\.\/appearance\.js'/);
});

test('appearance: the app follows the device for the whole visit', () => {
  const look = read('../src/suiteLook.js');
  assert.match(look, /installAppearance\(\{ target \}\)/);
  assert.match(look, /applyAppearance\(/);
  assert.match(read('../src/main.jsx'), /installSuiteLook\(\)/);
});

test('appearance: the light set is a full set, so no dark value leaks through', () => {
  const css = read('../src/styles/tokens.css');
  const start = css.indexOf('\nhtml[data-theme="light"] {');
  const end = css.indexOf('\n}', start);
  const lightBlock = css.slice(start, end);
  const darkStart = css.indexOf('\nhtml[data-look="suite"] {');
  const darkBlock = css.slice(darkStart, css.indexOf('\n}', darkStart));
  const colourNames = [...darkBlock.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)]
    .filter(([, name, value]) => /#|rgba?\(/.test(value) && !name.startsWith('--font'))
    .map(([, name]) => name);
  assert.ok(colourNames.length > 30, 'read the dark set');
  for (const name of colourNames) {
    assert.ok(lightBlock.includes(`${name}:`), `light mode sets ${name}`);
  }
  // It comes after the dark set, so it wins at the same weight.
  assert.ok(start > darkStart, 'light block after the suite block');
  assert.match(css, /html\[data-theme="light"\]\[data-backdrop-blur="off"\]/);
});

test('appearance: Home paints no dark colour of its own', () => {
  const hub = read('../src/home/hub.css');
  // Panels, drawers and scrims read tokens; a typed dark fill would stay dark
  // in light mode under dark words.
  for (const bad of ['rgba(12,15,21', 'rgba(8,10,15', 'rgba(0,0,0,0.52)', 'rgba(0,0,0,0.5)', 'rgba(0, 0, 0, .35)', 'rgba(0, 0, 0, 0.34)']) {
    assert.ok(!hub.includes(bad), `hub.css still types ${bad}`);
  }
  assert.match(hub, /html\[data-theme="light"\] \.survey-hub \{\s*--blue:/, 'tag hues deepen in light');
  assert.ok(!read('../src/components/ToastHost.css').includes('rgba(0, 0, 0, 0.5)'), 'toasts take --shadow-popover');
});
