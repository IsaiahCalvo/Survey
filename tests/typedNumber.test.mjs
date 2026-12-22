import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTypedNumber, plainNumberMarks } from '../src/utils/typedNumber.js';

test('decimal commas, thousands marks and signs (KAL-975: 8,5 was read as 85)', () => {
  for (const [typed, want] of [
    ['8,5', 8.5], ['2.5', 2.5], ['0,125', 0.125], [',5', 0.5], ['.5', 0.5], ['1,000', 1000], ['1,000.5', 1000.5],
    ['1.000,5', 1000.5], ['1,234,567', 1234567], ['1.234.567', 1234567], ['1 000', 1000], ['12,25', 12.25],
    ['-60,5', -60.5], ['\u221260.5', -60.5], ['+3', 3], ['1.250', 1.25],
  ]) assert.equal(parseTypedNumber(typed), want, typed);
  for (const bad of ['', 'abc', '1,2,3', '1.2,3.4', '1e3', '3 4', null]) assert.equal(parseTypedNumber(bad), null, String(bad));
});

test('numbers inside a longer text keep the rest of it', () => {
  assert.equal(plainNumberMarks(`8,5 ft`), '8.5 ft');
  assert.equal(plainNumberMarks(`12 1/2"`), '12 1/2"');
  assert.equal(plainNumberMarks(`20', 6"`), `20', 6"`);
  assert.equal(plainNumberMarks('1 100/200'), '1 100/200');
});
