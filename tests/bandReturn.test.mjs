import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_BAND_RETURN, bandReturnStep } from '../src/utils/bandReturn.js';

const go = (kept, fromScale, toScale, scrollTop) => bandReturnStep(kept, { fromScale, toScale, scrollTop });

test('closing a side panel puts the page back where it was before it opened', () => {
  const open = go(NO_BAND_RETURN, 0.96, 0.8, 0);
  assert.equal(open.top, null, 'opening keeps the middle of the view still');
  const close = go({ ...open.next, rest: 0 }, 0.8, 0.96, 0);
  assert.equal(close.top, 0);
  assert.deepEqual(close.next.steps, []);
});

test('a page moved while the panel was open is left alone', () => {
  const open = go(NO_BAND_RETURN, 0.96, 0.8, 0);
  assert.equal(go({ ...open.next, rest: 0 }, 0.8, 0.96, 400).top, null);
});

test('two panels opened and closed, one inside the other', () => {
  const left = go(NO_BAND_RETURN, 1, 0.8, 10);
  const right = go({ ...left.next, rest: 4 }, 0.8, 0.6, 4);
  const offRight = go({ ...right.next, rest: 0 }, 0.6, 0.8, 0);
  assert.equal(offRight.top, 4);
  assert.equal(go({ ...offRight.next, rest: 4 }, 0.8, 1, 4).top, 10);
});

test('a phone turned on its side and back, over and over, keeps the page where it was', () => {
  const turn = (kept, fromScale, toScale, scrollTop, maxTop) => bandReturnStep(kept, { fromScale, toScale, scrollTop, maxTop, sameScale: 1e-6 });
  let kept = NO_BAND_RETURN;
  for (let i = 0; i < 4; i += 1) {
    const side = turn(kept, 0.27, 0.21, 216, 1214);
    assert.equal(side.top, null);
    const up = turn({ ...side.next, rest: 155 }, 0.21, 0.27, 155, 1300);
    assert.equal(up.top, 216);
    kept = { ...up.next, rest: 216 };
  }
  assert.deepEqual(kept.steps, []);
});

test('a taller view that cuts the resting spot short is not a person moving the page', () => {
  const side = go(NO_BAND_RETURN, 0.27, 0.21, 1214);
  const kept = { ...side.next, rest: 1300 };
  assert.equal(bandReturnStep(kept, { fromScale: 0.21, toScale: 0.27, scrollTop: 1040, maxTop: 1040 }).top, 1214);
  assert.equal(bandReturnStep(kept, { fromScale: 0.21, toScale: 0.27, scrollTop: 700, maxTop: 1040 }).top, null);
});

test('a window sized to nearly the same zoom is not taken for the way back', () => {
  const side = go(NO_BAND_RETURN, 0.27, 0.21, 9000);
  assert.equal(bandReturnStep({ ...side.next, rest: 7000 }, { fromScale: 0.21, toScale: 0.2705, scrollTop: 7000, sameScale: 1e-6 }).top, null);
});
