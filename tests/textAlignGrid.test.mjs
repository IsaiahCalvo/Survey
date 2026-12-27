// KAL-1024: the one text alignment control (nine spots) and what it moves.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TEXT_ALIGN_CELLS, hasTextAlignRoom, textAlignButtonLabel, textAlignCellIndex, textAlignKeyMove, textAlignRowIsLive,
} from '../src/utils/textAlignGrid.js';
import {
  calloutCanMoveUpDown, groupTextAlignState, readCalloutTextStyle, refitCalloutToText, refitTextboxToText, textboxCanMoveUpDown,
} from '../src/utils/selectedTextFormatting.js';
import { calloutImportSignature } from '../src/utils/calloutImportSignature.js';

test('nine spots in reading order, each named', () => {
  assert.equal(TEXT_ALIGN_CELLS.length, 9);
  assert.equal(TEXT_ALIGN_CELLS[0].label, 'Top left');
  assert.equal(TEXT_ALIGN_CELLS[4].label, 'Middle center');
  assert.equal(TEXT_ALIGN_CELLS[8].label, 'Bottom right');
  TEXT_ALIGN_CELLS.forEach((cell, index) => assert.equal(textAlignCellIndex(cell.textAlign, cell.verticalAlign), index));
  assert.equal(textAlignButtonLabel('center', 'bottom'), 'Text alignment, bottom center');
  assert.equal(textAlignButtonLabel('center', 'bottom', true), 'Text alignment, mixed');
});

test('arrow keys move in two directions, stop at the edges and step over dimmed rows', () => {
  assert.equal(textAlignKeyMove('ArrowRight', 0), 1);
  assert.equal(textAlignKeyMove('ArrowRight', 2), 2);
  assert.equal(textAlignKeyMove('ArrowDown', 1), 4);
  assert.equal(textAlignKeyMove('ArrowUp', 1), 1);
  assert.equal(textAlignKeyMove('End', 3), 5);
  assert.equal(textAlignKeyMove('a', 3), null);
  const onlyMiddle = (row) => row === 'middle';
  assert.equal(textAlignKeyMove('ArrowDown', 4, onlyMiddle), 4);
  assert.equal(textAlignKeyMove('ArrowDown', 1, (row) => row !== 'middle'), 7);
});

test('a box that hugs its words dims the rows that would do nothing, never the one in force', () => {
  assert.equal(textAlignRowIsLive('top', { verticalAlign: 'middle', canMoveUpDown: false }), false);
  assert.equal(textAlignRowIsLive('middle', { verticalAlign: 'middle', canMoveUpDown: false }), true);
  assert.equal(textAlignRowIsLive('top', { verticalAlign: 'middle', canMoveUpDown: true }), true);
  assert.equal(hasTextAlignRoom({ outerHeight: 32, textHeight: 20, pad: 6 }), false);
  assert.equal(hasTextAlignRoom({ outerHeight: 60, textHeight: 20, pad: 6 }), true);
});

// One line of words is 1.5 x the font size tall, whatever the width.
const measure = ({ query, fontSize }) => (query === 'widestWord' ? 10 : fontSize * 1.5);
const page = { width: 600, height: 800 };
const note = (height, more = {}) => ({ type: 'textbox', text: 'Move', width: 100, height, fontSize: 16, ...more });
const callout = (height, style = {}) => ({
  id: 'c', text: 'Move', style: { fontSize: 16, ...style },
  textBoxPosition: { x: 0.2, y: 0.2 }, textBoxWidth: 100 / 600, textBoxHeight: height / 800,
  knee: { x: 0.1, y: 0.4 }, arrowTip: { x: 0.05, y: 0.5 },
});

test('room to move up and down is read from the words and the box', () => {
  assert.equal(textboxCanMoveUpDown(note(36), measure), false);
  assert.equal(textboxCanMoveUpDown(note(90), measure), true);
  assert.equal(calloutCanMoveUpDown(callout(24), page, measure), false);
  assert.equal(calloutCanMoveUpDown(callout(90), page, measure), true);
});

test('a font change keeps a snug box snug and never shrinks one with spare height', () => {
  const snug = refitTextboxToText(note(36, { fontSize: 10 }), measure, { before: note(36) });
  assert.equal(snug.height, 10 * 1.5 + 12);
  assert.equal(refitTextboxToText(note(90, { fontSize: 10 }), measure, { before: note(90) }).height, 90);
  // ...but it still grows when the words no longer fit.
  assert.equal(refitTextboxToText(note(90, { fontSize: 60 }), measure, { before: note(90) }).height, 60 * 1.5 + 12);
  const tall = refitCalloutToText(callout(90, { fontSize: 10 }), page, measure, { before: callout(90) });
  assert.ok(Math.abs(tall.textBoxHeight * 800 - 90) < 1e-6);
  const hug = refitCalloutToText(callout(24, { fontSize: 10 }), page, measure, { before: callout(24) });
  assert.ok(Math.abs(hug.textBoxHeight * 800 - 15) < 1e-6);
});

test('several picked boxes that disagree light no spot', () => {
  const a = { textAlign: 'left', verticalAlign: 'top' };
  assert.deepEqual(groupTextAlignState([a, a], [() => false, () => false]), { alignMixed: false, canMoveUpDown: false });
  assert.deepEqual(groupTextAlignState([a, { ...a, verticalAlign: 'bottom' }], [() => false, () => true]), { alignMixed: true, canMoveUpDown: true });
});

test('a callout saved before this has its words in the middle, as it always drew', () => {
  assert.equal(readCalloutTextStyle({ style: {} }).verticalAlign, 'middle');
  assert.equal(readCalloutTextStyle({ style: { verticalAlign: 'top' } }).verticalAlign, 'top');
  const base = callout(24);
  assert.equal(calloutImportSignature(base), calloutImportSignature(callout(24, { verticalAlign: 'middle' })));
  assert.notEqual(calloutImportSignature(base), calloutImportSignature(callout(24, { verticalAlign: 'top' })));
});
