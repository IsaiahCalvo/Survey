// A field saves when the focus leaves it, and a page that goes away takes no
// focus from its field: what was typed last was lost (KAL-1053).
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFinishTypingOnLeave, isTypingField } from '../src/utils/finishTypingOnLeave.js';

function makeWindow({ phone = false, field = { tagName: 'INPUT', type: 'text' } } = {}) {
  const win = new EventTarget();
  const body = { tagName: 'BODY' };
  const log = [];
  Object.assign(field, {
    isConnected: true,
    blur() { log.push('saved'); win.document.activeElement = body; },
    focus() { log.push('typing on'); win.document.activeElement = field; },
  });
  win.document = { activeElement: field, body, visibilityState: 'visible' };
  win.matchMedia = () => ({ matches: phone });
  win.setTimeout = (run) => { win.later = run; };
  return { win, log, field, off: installFinishTypingOnLeave(win), send: (name) => win.dispatchEvent(new Event(name)) };
}

test('a reload or a closed window saves the field; a person who stays types on', () => {
  const { win, log, send } = makeWindow();
  send('beforeunload');
  assert.deepEqual(log, ['saved']);
  send('pagehide');
  assert.deepEqual(log, ['saved']);
  win.later();
  assert.deepEqual(log, ['saved', 'typing on']);
});

test('a field that closed as it saved, or a focus that moved on, is not taken back', () => {
  const closed = makeWindow(); closed.send('beforeunload'); closed.field.isConnected = false; closed.win.later();
  const moved = makeWindow(); moved.send('beforeunload'); moved.win.document.activeElement = {}; moved.win.later();
  assert.deepEqual([closed.log, moved.log], [['saved'], ['saved']]);
});

test('going behind ends the typing on a phone only', () => {
  for (const [phone, expected] of [[true, ['saved']], [false, []]]) {
    const { win, log, send } = makeWindow({ phone });
    send('visibilitychange');
    assert.deepEqual(log, []);
    win.document.visibilityState = 'hidden'; send('visibilitychange');
    assert.deepEqual(log, expected);
  }
});

test('only what is typed in counts, and the listeners come off', () => {
  assert.equal(isTypingField({ tagName: 'TEXTAREA' }), true);
  assert.equal(isTypingField({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTypingField({ tagName: 'INPUT', type: 'number' }), true);
  for (const el of [null, { tagName: 'BUTTON' }, { tagName: 'INPUT', type: 'range' }, { tagName: 'INPUT', type: 'checkbox' }]) assert.equal(isTypingField(el), false);
  const { log, off, send } = makeWindow(); off(); send('beforeunload'); send('pagehide');
  assert.deepEqual(log, []);
});
