// Survey #2390: the reset page's buttons take the shared button classes, so
// the main one is the accent with its own hover and press, never red or
// green, and the plain one has hover and press too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/ResetPasswordPage.jsx', import.meta.url), 'utf8');

test('no button paints itself with the status colour', () => {
  assert.doesNotMatch(src, /btnPrimary\(|btnGhost\(/);
  assert.doesNotMatch(src, /<button[^>]*style=/);
});

test('every main button is the accent kind, every other one the plain kind', () => {
  const buttons = src.match(/<button[^>]*>/g) || [];
  assert.equal(buttons.length, 5);
  const main = buttons.filter((b) => b.includes('className="hub-btn hub-btn--primary"'));
  const plain = buttons.filter((b) => b.includes('className="hub-btn"'));
  assert.equal(main.length, 3);
  assert.equal(plain.length, 2);
  for (const b of main) assert.doesNotMatch(b, /is-danger/);
});
