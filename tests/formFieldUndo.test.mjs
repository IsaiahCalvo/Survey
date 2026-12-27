import assert from 'node:assert/strict';
import test from 'node:test';
import { forgetEchoedFormValues, formValuesBackToFile, pdfFormFieldFileValue } from '../src/components/pdfjsFormLocalValueGuard.js';

test('undoing the first answer puts the field back to what the file holds', () => {
  const file = new Map([['name', { value: 'from file', group: null }], ['ok', { value: false, group: null }]]);
  const back = formValuesBackToFile(new Map([['name', 'Ann'], ['ok', true]]), new Map([['ok', true]]), file);
  assert.deepEqual(back, [{ fieldId: 'name', value: 'from file' }]);
});

test('undoing a radio choice picks the file\'s own button again', () => {
  const file = new Map([['good', { value: true, group: 'condition' }], ['poor', { value: false, group: 'condition' }]]);
  const back = formValuesBackToFile(new Map([['poor', true]]), new Map(), file);
  assert.deepEqual(back, [{ fieldId: 'poor', value: false }, { fieldId: 'good', value: true }]);
});

test('a local value that was saved no longer blocks what Undo brings back', () => {
  const local = new Map([['a', 'ab'], ['b', 'newer']]);
  forgetEchoedFormValues(local, new Map([['a', 'ab'], ['b', 'older']]));
  assert.deepEqual([...local], [['b', 'newer']]);
});

test('the file value of each kind of field', () => {
  assert.equal(pdfFormFieldFileValue({ checkBox: true, fieldValue: 'Yes', exportValue: 'Yes' }), true);
  assert.equal(pdfFormFieldFileValue({ checkBox: true, fieldValue: 'Off', exportValue: 'Yes' }), false);
  assert.equal(pdfFormFieldFileValue({ radioButton: true, fieldValue: 'a', buttonValue: 'b' }), false);
  assert.equal(pdfFormFieldFileValue({ fieldValue: ['x'] }), 'x');
  assert.equal(pdfFormFieldFileValue({ fieldValue: null }), '');
});
