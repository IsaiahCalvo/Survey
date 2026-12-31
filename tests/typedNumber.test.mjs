import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTypedNumber, plainNumberMarks } from '../src/utils/typedNumber.js';
import { typedAnswer } from '../src/services/answerSets.js';
import { checklistItemKind } from '../supabase/functions/_shared/kitShape.js';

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

test('a number answer typed with a decimal comma is saved, not dropped', () => {
  const answer = (typed) => typedAnswer({ kind: 'number' }, plainNumberMarks(typed));
  assert.equal(checklistItemKind({ kind: 'number' }), 'number');
  assert.equal(answer('2,5'), '2.5');
  assert.equal(answer('1.000,5'), '1000.5');
  assert.equal(answer('1,200'), '1200');
  const box = readFileSync(new URL('../src/components/TypedAnswerInput.jsx', import.meta.url), 'utf8');
  assert.match(box, /typedAnswer\(item, number \? plainNumberMarks\(draft\) : draft\)/);
  const settings = readFileSync(new URL('../src/home/AnswerSetEditor.jsx', import.meta.url), 'utf8');
  assert.match(settings, /raw === '' \? undefined : parseTypedNumber\(raw\)/);
});
