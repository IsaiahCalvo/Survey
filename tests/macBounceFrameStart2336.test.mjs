// #2336 (Nightly native-bounce): springing home from a wheel stretch dropped
// 2.4-3.3 px more in one frame than the Mac curve allows. The spring started
// at the wheel event's timeStamp, which can be older than the frame that
// already drew the stretch. Now every change of motion starts no earlier than
// the last frame drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMacWheelOverscroll } from '../src/utils/elasticEdges.js';

const D = 800;
const FRAME = 1000 / 60;

function stretched() {
  const c = createMacWheelOverscroll();
  let t = 0;
  for (let i = 0; i < 12; i += 1) {
    t = i * 8;
    c.wheel('y', { delta: 30, room: 0, dimension: D, cancelable: true, now: t });
  }
  return { c, t };
}

test('a release stamped before the last drawn frame springs from that frame', () => {
  const late = stretched();
  const drawnAt = late.t + 20;
  const shown = late.c.frame(drawnAt).y;
  assert.ok(shown > 1, 'the stretch is showing');
  // The release event waited while that frame painted: its stamp is older.
  late.c.release(drawnAt - 12);
  const lateNext = late.c.frame(drawnAt + FRAME).y;

  const onTime = stretched();
  onTime.c.frame(drawnAt);
  onTime.c.release(drawnAt);
  const onTimeNext = onTime.c.frame(drawnAt + FRAME).y;

  assert.ok(Math.abs(lateNext - onTimeNext) < 1e-9,
    `late stamp ${lateNext.toFixed(3)} px vs on time ${onTimeNext.toFixed(3)} px`);
  assert.ok(lateNext < shown && lateNext > 0, 'still springing home');
});

test('with no frame drawn yet the event time still starts the spring', () => {
  const { c, t } = stretched();
  c.release(t + 5);
  const a = c.frame(t + 5 + FRAME).y;
  const ref = stretched();
  ref.c.release(ref.t + 5);
  assert.equal(ref.c.frame(ref.t + 5 + FRAME).y, a);
});
