import test from 'node:test';
import assert from 'node:assert/strict';
import { endLostDrags } from '../src/utils/lostRelease.js';

// jsdom's events are never "trusted", so the window here is a plain list of listeners.
function bench() {
  const heard = {};
  const said = [];
  class Said { constructor(type, init) { Object.assign(this, init, { type }); } }
  const document = { dispatchEvent: (event) => said.push([event.type, event.clientX, event.clientY, event.buttons]) };
  const win = {
    document, PointerEvent: Said, MouseEvent: Said,
    addEventListener: (type, fn, capture) => { assert.equal(capture, true); heard[type] = fn; },
    removeEventListener: (type) => { delete heard[type]; },
  };
  const stop = endLostDrags(win);
  const target = { isConnected: true, dispatchEvent: document.dispatchEvent };
  const send = (type, x, y, buttons, more = {}) => {
    let stopped = false;
    heard[type]?.({ type, clientX: x, clientY: y, buttons, button: 0, pointerId: 1, pointerType: 'mouse', isTrusted: true, target, stopImmediatePropagation: () => { stopped = true; }, ...more });
    return stopped;
  };
  return { send, said, stop, heard };
}

test('a mouse that comes back with no button down ends the drag at the last held spot', () => {
  const { send, said } = bench();
  send('pointerdown', 10, 10, 1);
  assert.equal(send('pointermove', 40, 50, 1), false);
  assert.equal(send('pointermove', 300, 400, 0), true, 'the drag never hears of that move');
  assert.deepEqual(said, [['pointerup', 40, 50, 0], ['mouseup', 40, 50, 0]]);
  assert.equal(send('pointermove', 310, 400, 0), false, 'from there on it is a plain move');
  assert.equal(said.length, 2);
});

test('a release that was heard, a finger, a pen and a script’s own events are left alone', () => {
  for (const more of [{ pointerType: 'touch' }, { pointerType: 'pen' }, { isTrusted: false }]) {
    const { send, said } = bench();
    send('pointerdown', 10, 10, 1, more);
    assert.equal(send('pointermove', 300, 400, 0, more), false);
    assert.deepEqual(said, []);
  }
  for (const end of ['pointerup', 'pointercancel']) {
    const { send, said } = bench();
    send('pointerdown', 10, 10, 1);
    send(end, 20, 20, 0);
    assert.equal(send('pointermove', 300, 400, 0), false);
    assert.deepEqual(said, []);
  }
});

test('it can be taken out again', () => {
  const { stop, heard } = bench();
  stop();
  assert.deepEqual(heard, {});
});
