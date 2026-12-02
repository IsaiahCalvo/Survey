// Tester #1913 (phone 390x625): a late viewer report moved the phone's Pages
// mark from the tapped page to the next one. The phone marks the current
// page, so while the clicked hold lasts it marks the held page.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { endsClickedPageHold, shownCurrentKey } from '../src/sidebar/clickedPageHold.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const panel = fs.readFileSync(path.join(root, 'src/sidebar/PagesPanel.jsx'), 'utf8');

test('a held page stays marked when a late report names the next page', () => {
  assert.equal(shownCurrentKey('p2', 'p3'), 'p2');
});

test('with no hold the mark follows the viewer', () => {
  assert.equal(shownCurrentKey(null, 'p3'), 'p3');
});

test('a held page that is gone (deleted) gives the mark back to the viewer', () => {
  assert.equal(shownCurrentKey('p2', 'p3', (key) => key !== 'p2'), 'p3');
});

test('a finger scroll on the viewer still ends the hold', () => {
  const viewer = { closest: (sel) => (sel === '[data-mobile-pdf-surface]' ? {} : null) };
  assert.equal(endsClickedPageHold({ type: 'touchmove', target: viewer }), true);
});

test('the phone card mark uses the held page and the hold clears it', () => {
  assert.match(panel, /const phoneCurrentKey = shownCurrentKey\(heldKey, currentKey,/);
  assert.match(panel, /const isShownCurrent = mobileMode \? cardKey === phoneCurrentKey : isCurrent;/);
  assert.match(panel, /mobile-page-card\$\{isShownCurrent && !selectMode \? ' is-active' : ''\}/);
  assert.match(panel, /clickedPickRef\.current = null;\n\s+setHeldKey\(null\);/);
  assert.match(panel, /setHeldKey\(key \|\| null\);/);
});
