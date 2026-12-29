import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { endTypingAfterPress } from '../src/utils/endTypingAfterPress.js';

function rig() {
  const on = new Map(); const timers = []; const doc = {};
  const field = { ownerDocument: doc, blurs: 0, blur() { this.blurs += 1; doc.activeElement = null; } };
  doc.activeElement = field;
  const win = {
    addEventListener: (t, f) => on.set(t, f),
    removeEventListener: (t, f) => { if (on.get(t) === f) on.delete(t); },
    setTimeout: (f) => timers.push(f), clearTimeout: () => {},
  };
  return { field, win, on, timers };
}

test('a finger lets go of the field only once its tap has landed', () => {
  const { field, win, on } = rig();
  endTypingAfterPress({ pointerType: 'touch' }, field, win);
  assert.equal(field.blurs, 0);
  on.get('pointerup')();
  assert.equal(field.blurs, 0);
  on.get('click')();
  assert.equal(field.blurs, 1);
  assert.equal(on.size, 0);
});

test('a tap that makes no click, and a scroll, still end the typing', () => {
  const a = rig();
  endTypingAfterPress({ pointerType: 'touch' }, a.field, a.win);
  a.on.get('pointerup')(); a.timers[0]();
  assert.equal(a.field.blurs, 1);
  const b = rig();
  endTypingAfterPress({ pointerType: 'pen' }, b.field, b.win);
  b.on.get('pointercancel')();
  assert.equal(b.field.blurs, 1);
});

test('a mouse ends it at once, and the note field uses this', () => {
  const { field, win, on } = rig();
  endTypingAfterPress({ pointerType: 'mouse' }, field, win);
  assert.equal(field.blurs, 1);
  assert.equal(on.size, 0);
  assert.match(fs.readFileSync('src/components/SurveyMarkerNotes.jsx', 'utf8'), /endTypingAfterPress\(event, el\)/);
});
