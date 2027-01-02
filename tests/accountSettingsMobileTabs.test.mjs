import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const css = read('src/home/settingsWindow.css');
const rule = (selector) => css.slice(css.indexOf(`\n${selector} {`)).match(/\{([^}]*)\}/)[1];

// The page lies on the ground, its cards on the panel grey, and a field or a
// button on the raised grey, on a computer and on a phone alike.
test('Settings: the page is the ground, cards are the panel, fields and buttons are raised', () => {
  assert.match(rule('.kvset-main'), /background: var\(--kv-ground\)/);
  assert.match(rule('.kvset-card'), /background: var\(--kv-panel\)/);
  for (const selector of ['.kvset .kvset-input', '.kvset-btn', '.kvset-seg']) assert.match(rule(selector), /background: var\(--kv-raised\)/, selector);
  const phone = css.slice(css.indexOf('/* ---- a phone ---- */'));
  assert.match(phone, /\.kvset-side \{[^}]*background: var\(--kv-ground\)/);
  assert.match(phone, /\.kvset-group \{[^}]*background: var\(--kv-panel\)/);
});

test('the sections are named for a screen reader, and the one on screen says so', () => {
  const js = read('src/home/settingsWindow.js');
  assert.match(js, /el\('nav', \{ class: 'kvset-list', 'aria-label': 'Settings sections' \}\)/);
  assert.match(js, /'aria-current': one\.id === shown \? 'page' : null/);
});

test('the Settings window has a name for a screen reader', () => {
  assert.match(read('src/components/AccountSettings.jsx'), /role="dialog"\s+aria-modal="true"\s+aria-label="Settings"/);
});
