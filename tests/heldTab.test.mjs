import test from 'node:test';
import assert from 'node:assert/strict';
import { heldTab, TAB_LIFT_MS } from '../src/tabs/heldTab.js';
import { LONG_PRESS_MS } from '../src/utils/touchLongPress.js';

const touch = { type: 'touchstart' };
const still = { x: 1, y: 2 };

test('a finger that rests on a tab opens it, and held on opens its menu', () => {
  assert.equal(heldTab({ activatorEvent: touch, delta: still }, 40), 'open');
  assert.equal(heldTab({ activatorEvent: touch, delta: still }, LONG_PRESS_MS - TAB_LIFT_MS - 1), 'open');
  assert.equal(heldTab({ activatorEvent: touch, delta: still }, LONG_PRESS_MS - TAB_LIFT_MS), 'menu');
});

test('a finger that moved the tab, a mouse and the keyboard only reorder', () => {
  assert.equal(heldTab({ activatorEvent: touch, delta: { x: 6, y: 0 } }, 40), null);
  assert.equal(heldTab({ activatorEvent: { type: 'mousedown' }, delta: still }, 400), null);
  assert.equal(heldTab({ activatorEvent: { type: 'keydown' }, delta: { x: 0, y: 0 } }, 400), null);
});

test('every strip that lifts by a held finger hands over its own drag end, for a finger that leaves in the very moment of the lift', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const file of ['TabBar.jsx', 'components/SurveyModuleTabs.jsx', 'home/TemplatesEditor.jsx', 'sidebar/PagesPanel.jsx']) {
    const source = await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.match(source, /useHeldTab\(/, file);
    assert.match(source, /lifted\(event, handle\w+End\)/, file);
    assert.doesNotMatch(source, /lifted\(\)|=\{lifted\}/, file);
  }
});
