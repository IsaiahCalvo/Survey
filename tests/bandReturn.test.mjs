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
