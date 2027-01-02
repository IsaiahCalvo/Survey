// Settings > Account polish (KAL-652 batch 15, KAL-1088).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const jsx = readFileSync(new URL('../src/components/AccountSettings.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/home/settingsWindow.css', import.meta.url), 'utf8');

test('the account shows plain rows, not boxes that look like fields', () => {
  assert.match(jsx, /<Row id="name" state=\{/);
  assert.match(jsx, /<Row id="email"[^>]*state=\{user\.email\} \/>/);
  // The fields come only after Change is pressed.
  assert.match(jsx, /\{editing \? \(\s*<form className="kvset-form" data-setting="name"/);
  assert.match(jsx, /aria-label="Change your name" onClick=/);
});

test('account actions are rows, Delete last and in a card of its own', () => {
  const page = jsx.slice(jsx.indexOf('<Row id="name"'));
  const order = ['<Row id="name"', '<Row id="email"', '<Row id="sign-out"', '<Part danger>', '<Row id="delete-account"'].map((row) => page.indexOf(row));
  assert.ok(order.every((at, i) => at >= 0 && (!i || at > order[i - 1])), String(order));
  // Whoever deletes is shown the way to keep a copy first.
  assert.match(page, /go\('privacy', 'download-data'\)\}>Download your data first</);
});

test('Settings buttons: no hover lift, press at once, red stays red', () => {
  assert.doesNotMatch(css, /translateY|translate: 0 -1px/, 'hover is a colour step, nothing moves');
  assert.doesNotMatch(css, /transition: all/, 'no catch-all transition');
  assert.match(css, /\.kvset-btn:active \{[^}]*transition: none;/);
  // No other step of the red button sets its words' colour.
  assert.equal((css.match(/\.kvset-btn\.is-danger/g) || []).length, 1);
  assert.doesNotMatch(css.match(/\.kvset-btn:hover \{([^}]*)\}/)[1] + css.match(/\n\.kvset-btn:active \{([^}]*)\}/)[1], /(?:^|[; ])color:/);
});
