import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { holdDragCursor, setReorderLive } from '../src/reorder/dragCursor.js';

function page() {
  const el = () => { const a = {}; return { a, setAttribute: (k, v) => { a[k] = v; }, getAttribute: (k) => a[k] ?? null, removeAttribute: (k) => { delete a[k]; } }; };
  const listeners = new Set(); const classes = new Set(); const under = el();
  return { under, el, listeners, classes, doc: {
    documentElement: el(), body: { classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } },
    querySelectorAll: () => [under],
    addEventListener: (_n, f) => listeners.add(f), removeEventListener: (_n, f) => listeners.delete(f),
  }, over: (target) => listeners.forEach((f) => f({ target })) };
}

test('only the element under the pointer wears the drag cursor, and it moves with the pointer', () => {
  const p = page(); const next = p.el();
  setReorderLive(true, p.doc);
  assert.equal(p.under.a['data-drag-cursor'], 'grabbing');
  assert.ok(p.classes.has('drag-rearrange-dragging'));
  p.over(next);
  assert.deepEqual([p.under.a, next.a], [{}, { 'data-drag-cursor': 'grabbing' }]);
  setReorderLive(false, p.doc);
  assert.deepEqual([next.a, p.listeners.size, p.classes.size], [{}, 0, 0]);
});

test('a copy drag shows the copy cursor and leaves nothing behind', () => {
  const p = page();
  holdDragCursor('copy', p.doc); holdDragCursor('copy', p.doc);
  assert.equal(p.under.a['data-drag-cursor'], 'copy');
  assert.equal(p.listeners.size, 1);
  holdDragCursor(null, p.doc);
  assert.deepEqual([p.under.a, p.listeners.size], [{}, 0]);
});

test('no rule gives every element on the page a drag cursor: that restyles the whole app', () => {
  for (const file of ['src/styles/states.css', 'src/styles.css']) {
    assert.doesNotMatch(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), /body[.\w-]*drag[\w-]*(\s+\*)?\s*[,{][^}]*cursor/);
  }
});
