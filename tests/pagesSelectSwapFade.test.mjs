/**
 * KAL-863 (owner 2026-12-02: nothing gets shoved). In the phone Pages sheet,
 * Select / Done used to swap the header row and the action bar in one render:
 * the bar pill jumped ~98px wider (Copy / Duplicate / Delete / More) or
 * narrower (Add / Paste / Select) in one frame. Now both versions stay drawn
 * in one slot and cross-fade; the one not in use is hidden, inert and
 * aria-hidden. Opacity only, so reduced motion (0ms token) is instant.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const panel = read('src/sidebar/PagesPanel.jsx');
const css = read('src/mobile/mobilePdfViewer.css').replace(/\/\*[\s\S]*?\*\//g, '');
const block = (selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `${selector} not found`);
  return css.slice(at, css.indexOf('}', at) + 1);
};

test('both header rows and both bars stay drawn, the unused one away', () => {
  assert.match(panel, /const awayProps = \(away\) => \(away \? \{ 'aria-hidden': 'true', inert: true \} : \{\}\);/);
  assert.match(panel, /className="mobile-pages-swap mobile-pages-counter-slot"/);
  assert.match(panel, /className="mobile-pages-swap mobile-pages-actions-slot"/);
  assert.match(panel, /mobile-pages-counter is-selecting\$\{selectMode \? '' : ' is-away'\}`\} \{\.\.\.awayProps\(!selectMode\)\}/);
  assert.match(panel, /mobile-pages-counter\$\{selectMode \? ' is-away' : ''\}`\} \{\.\.\.awayProps\(selectMode\)\}/);
  assert.match(panel, /aria-label="Page actions" \{\.\.\.awayProps\(selectMode\)\}/);
  assert.match(panel, /aria-label="Selected pages actions" \{\.\.\.awayProps\(!selectMode\)\}/);
  // No render-time swap of the bars any more.
  assert.doesNotMatch(panel, /mobileMode && !selectMode && \(/);
  assert.doesNotMatch(panel, /mobileMode && selectMode && \(/);
});

test('the slot stacks them and cross-fades on the state time', () => {
  assert.match(block('.mobile-pages-swap'), /display:\s*grid/);
  const child = block('.mobile-pages-swap > *');
  assert.match(child, /grid-area:\s*1 \/ 1/);
  assert.match(child, /transition:\s*opacity var\(--motion-state\) var\(--ease-out\), visibility 0s;/);
  const away = block('.mobile-pages-swap > .is-away');
  assert.match(away, /opacity:\s*0/);
  assert.match(away, /visibility:\s*hidden/);
  assert.match(away, /pointer-events:\s*none/);
  assert.match(away, /visibility 0s linear var\(--motion-state\)/);
  assert.doesNotMatch(away + child, /\b(width|height|top|left|all)\b[^;]*var\(--motion/);
});

test('the bar keeps its place in the sheet: the slot takes its old margins', () => {
  assert.match(block('.mobile-pages-actions-slot'), /margin:\s*8px 0 4px/);
  assert.match(block('.mobile-pages-actions-slot'), /justify-items:\s*center/);
  assert.match(block('.mobile-pages-actions-slot > .mobile-pages-actions'), /margin:\s*0/);
  assert.match(block('.mobile-pages-counter-slot'), /flex:\s*0 0 28px/);
});
