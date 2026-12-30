import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { installHeldRowMenu } from '../src/utils/heldRowMenu.js';
import { installNativeContextMenuGuard } from '../src/utils/nativeContextMenuGuard.js';

const ROOT = path.join(import.meta.dirname, '..');

function setUp({ takes = true } = {}) {
  const { window } = new JSDOM('<div data-held-menu><button id="row">Row</button><input id="name"><i data-drag-handle id="grip"></i></div><p id="other">x</p>');
  window.PointerEvent ||= class extends window.MouseEvent {
    constructor(type, init = {}) { super(type, init); Object.assign(this, { pointerId: init.pointerId, pointerType: init.pointerType, isPrimary: init.isPrimary }); }
  };
  const timers = [];
  window.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  window.clearTimeout = (id) => { if (timers[id - 1]) timers[id - 1].fn = () => {}; };
  const menus = []; const swallowed = [];
  window.document.querySelector('[data-held-menu]').addEventListener('contextmenu', (e) => {
    menus.push([e.pointerType, e.clientX, e.clientY]);
    if (takes) { e.preventDefault(); e.stopPropagation(); }
  });
  installNativeContextMenuGuard(window);
  installHeldRowMenu(window, { swallow: (e) => swallowed.push(e.pointerId) });
  const send = (type, id, init = {}) => window.document.getElementById(id).dispatchEvent(
    new window.PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 4, isPrimary: true, clientX: 10, clientY: 20, ...init }),
  );
  return { menus, swallowed, send, timers, hold: () => timers.forEach((t) => t.fn()) };
}

test('a finger held on a row opens its menu, and the rest of that press does nothing', () => {
  const s = setUp(); s.send('pointerdown', 'row');
  assert.equal(s.timers[0].ms, 380); s.hold();
  assert.deepEqual(s.menus, [['touch', 10, 20]]); assert.deepEqual(s.swallowed, [4]);
});

test('a row that does not take it keeps its tap', () => {
  const s = setUp({ takes: false }); s.send('pointerdown', 'row'); s.hold();
  assert.equal(s.menus.length, 1); assert.deepEqual(s.swallowed, []);
});

test('no menu for a mouse, a second finger, a moved or lifted finger, a field, a grip or another part', () => {
  for (const go of [
    (s) => s.send('pointerdown', 'row', { pointerType: 'mouse' }),
    (s) => { s.send('pointerdown', 'row'); s.send('pointerdown', 'row', { pointerId: 5, isPrimary: false }); },
    (s) => { s.send('pointerdown', 'row'); s.send('pointermove', 'row', { clientY: 30 }); },
    (s) => { s.send('pointerdown', 'row'); s.send('pointerup', 'row'); },
    (s) => { s.send('pointerdown', 'row'); s.send('pointercancel', 'row'); },
    (s) => s.send('pointerdown', 'name'), (s) => s.send('pointerdown', 'grip'), (s) => s.send('pointerdown', 'other'),
  ]) { const s = setUp(); go(s); s.hold(); assert.deepEqual(s.menus, [], String(go)); }
});

// Every list row whose menu a right click opens can be reached by a finger.
const BY_ANOTHER_WAY = {
  'src/sidebar/PagesPanel.jsx': 'its own hold (useHeldTab) and a More button',
  'src/sidebar/CommentsPanel.jsx': 'a button for each action',
};
test('a row that opens a menu by right click also opens it for a held finger', () => {
  const files = fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).filter((f) => f.endsWith('.jsx')).map((f) => `src/${f}`);
  let rows = 0;
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    if (!/listMenuPointFrom\(/.test(text) || BY_ANOTHER_WAY[file]) continue;
    for (const hit of text.matchAll(/onContextMenu=\{/g)) {
      if (!text.slice(hit.index, hit.index + 220).includes('listMenuPointFrom(')) continue;
      rows += 1;
      assert.match(text.slice(Math.max(0, hit.index - 160), hit.index), /data-held-menu/, `${file}: a row with a right-click menu needs data-held-menu`);
    }
  }
  assert.ok(rows >= 7, `found ${rows} rows`);
});
