import test from 'node:test';
import assert from 'node:assert/strict';
import { selectPageText } from '../src/utils/selectPageText.js';

const run = (options) => {
  let time = 0; let frames = 0; const picked = [];
  return selectPageText({
    without: () => false, wanted: () => true, layer: () => null,
    frame: async () => { time += 16; frames += 1; options.onFrame?.(frames); },
    now: () => time, select: (el) => picked.push(el), ...options,
  }).then((how) => ({ how, frames, picked }));
};

test('words that come later are still selected', async () => {
  let at = null; const words = { textContent: 'Sheet 14' };
  const { how, picked } = await run({ layer: () => at, onFrame: (n) => { if (n === 40) at = words; } });
  assert.equal(how, 'selected'); assert.deepEqual(picked, [words]);
});
test('a page known to hold no words says so soon', async () => {
  const { how, frames, picked } = await run({ layer: () => ({ textContent: ' ' }), without: () => true });
  assert.equal(how, 'none'); assert.ok(frames < 20); assert.equal(picked.length, 0);
});
test('words read from a scan come a few frames after the news of them', async () => {
  let at = null; const words = { textContent: 'Read' };
  const { how } = await run({ layer: () => at, without: () => true, onFrame: (n) => { if (n === 6) at = words; } });
  assert.equal(how, 'selected');
});
test('picking another tool drops the wait, with no message', async () => {
  let wanted = true;
  const { how, picked } = await run({ wanted: () => wanted, onFrame: (n) => { if (n === 10) wanted = false; } });
  assert.equal(how, 'dropped'); assert.equal(picked.length, 0);
});
test('it does not wait for ever', async () => { assert.equal((await run({})).how, 'none'); });
