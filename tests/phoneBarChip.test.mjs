import test from 'node:test';
import assert from 'node:assert/strict';
import { liftScaleChipOverBar } from '../src/utils/phoneBarChip.js';

test('the No scale set chip clears the picked mark\'s bar only when the bar stands where the chip rests', () => {
  const style = new Map();
  globalThis.document = { documentElement: { style: { setProperty: (name, value) => style.set(name, value) } } };
  const attrs = {};
  const bar = { offsetHeight: 44, setAttribute: (name, value) => { attrs[name] = value; } };

  liftScaleChipOverBar(bar, 623, 793);
  assert.equal(attrs['data-over-chip'], 'true');
  assert.equal(style.get('--over-phone-bar'), '178px', 'the chip\'s foot is 8px over the bar\'s top');

  liftScaleChipOverBar(bar, 530, 793);
  assert.equal(attrs['data-over-chip'], 'false', 'a bar on a short page is already clear of the chip');
  delete globalThis.document;
});
