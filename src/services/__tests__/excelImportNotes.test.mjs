import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  changedPlaceNotes, columnLetter, importNotesMessage, matchRenamedSheets, namelessRowNotes, oddAnswerNotes, pushHoldMessage, takeHeaderRow, unmatchedSheetNote, unreadColumnNotes, lostRowIdNotes,
} from '../excelImportNotes.js';
import { DEFAULT_ANSWER_SET } from '../answerSets.js';
import { generateRowIdToken } from '../rowIdToken.js';

const modules = [{ id: 'm1', name: 'Rough-in', categories: [{ id: 'c1', name: 'Door' }, { id: 'c2', name: 'Camera' }] }];
const tokenFor = (scopeId, markerId) => generateRowIdToken({ keyId: 'k1', secret: 's3cret', documentId: 'doc', scopeId, markerId });
// The two ExcelJS calls the matcher makes.
const sheet = (name, rows) => ({
  name,
  eachRow: (fn) => rows.forEach((row) => fn({ eachCell: (cell) => row.forEach((value) => cell({ value })) })),
});

test('a sheet renamed in Excel is found by the Row IDs on it', async () => {
  const door = [['Row ID', 'Item'], [await tokenFor('m1:c1', 'a'), 'Door 1'], ['', 'New door']];
  const camera = sheet('Camera - Rough-in', [['Row ID', 'Item'], [await tokenFor('m1:c2', 'b'), 'Cam 1']]);
  const sheetMap = new Map([['Door - Rough-in', { moduleId: 'm1', categoryId: 'c1' }], ['Camera - Rough-in', { moduleId: 'm1', categoryId: 'c2' }]]);
  const match = matchRenamedSheets({ worksheets: [sheet('My doors', door), camera], modules, sheetMap });
  assert.deepEqual([...match.keys()], ['My doors']);
  assert.equal(match.get('My doors').category.id, 'c1');
  assert.equal(match.get('My doors').moduleId, 'm1');
  assert.equal(match.get('My doors').exportedSheetName, 'Door - Rough-in');
});

test('an uncertain sheet is never matched: a copy, two claims, mixed or no Row IDs', async () => {
  const a = await tokenFor('m1:c1', 'a');
  const b = await tokenFor('m1:c2', 'b');
  const doors = [['Row ID', 'Item'], [a, 'Door 1']];
  const names = (worksheets) => [...matchRenamedSheets({ worksheets, modules }).keys()];
  assert.deepEqual(names([sheet('Door - Rough-in', doors), sheet('Door - Rough-in (2)', doors)]), []);
  assert.deepEqual(names([sheet('One', doors), sheet('Two', doors)]), []);
  assert.deepEqual(names([sheet('Mixed', [['Row ID'], [a], [b]])]), []);
  assert.deepEqual(names([sheet('Typed by hand', [['Row ID', 'Item'], ['', 'Door 1']])]), []);
  assert.deepEqual(names([sheet('Old', [[await tokenFor('gone:gone', 'x')]])]), []);
});

test('a survey sheet with no category is named; the user\'s own sheet is not', () => {
  const survey = [['Row ID', 'Changed By', 'Item'], ['', '', 'Door 1']];
  assert.deepEqual(
    unmatchedSheetNote({ sheetName: 'Doors copy', jsonData: survey }),
    { key: 'sheet|Doors copy', text: 'The sheet “Doors copy” matches no category in this template, so it wasn’t read.', holdsPush: true },
  );
  // Exported by the app for a category that has since been deleted: the push removes it.
  assert.equal(unmatchedSheetNote({ sheetName: 'Gate', jsonData: survey, sheetMap: new Map([['Gate', {}]]) }).holdsPush, false);
  assert.equal(unmatchedSheetNote({ sheetName: 'My sums', jsonData: [['Item', 'Cost'], ['Lock', '10']] }), null);
  assert.equal(unmatchedSheetNote({ sheetName: 'Empty', jsonData: [survey[0]] }), null);
});

test('answers under no header are named by column letter; an empty column is not', () => {
  const headerRow = ['Row ID', 'Item', 'Locked?', undefined, ''];
  const jsonData = [headerRow, ['', 'Door 1', 'Y', null, ' ', 'extra'], ['', 'Door 2', 'N']];
  const notes = unreadColumnNotes({ sheetName: 'Door', headerRow, jsonData });
  assert.deepEqual(notes.map((n) => n.text), ['Column F on “Door” has no header, so it wasn’t read.']);
  assert.equal(columnLetter(26), 'AA');
});

test('of two columns with one header the first is read, and the other is named when it differs', () => {
  const headerRow = ['Item', 'Locked?', 'Notes', 'Locked? '];
  const jsonData = [headerRow, ['Door 1', 'Y', '', 'Y'], ['Door 2', '', '', 'N']];
  const notes = unreadColumnNotes({ sheetName: 'Door', headerRow, jsonData });
  assert.deepEqual(notes.map((n) => n.text), ['“Door” has two “Locked?” columns. Only column B was read, not D.']);
  assert.deepEqual(headerRow, ['Item', 'Locked?', 'Notes', '']);

  // A copy with the same answers loses nothing, so there is nothing to say.
  const same = ['Item', 'Locked?', 'Locked?'];
  assert.deepEqual(unreadColumnNotes({ sheetName: 'Door', headerRow: same, jsonData: [same, ['Door 1', 'Y', 'Y']] }), []);
});

test('a row with answers but no Item name is named by its sheet row', () => {
  const headerRow = ['Row ID', 'Changed By', 'Item', 'Locked?'];
  const typed = Object.assign(['', '', '', 'Y'], { sheetRowNumber: 9 });
  const jsonData = [headerRow, ['', '', 'Door 1', 'Y'], ['', 'CS', '', ''], typed];
  assert.deepEqual(namelessRowNotes({ sheetName: 'Door', headerRow, jsonData }).map((n) => n.text), [
    'Row 9 on “Door” has no Item name, so it wasn’t read.',
  ]);
});

test('an answer its line does not take is named, unless the app already holds it', async () => {
  const headerRow = ['Row ID', 'Item', 'Locked?', 'Width'];
  const checklistItems = [{ id: 'l1', text: 'Locked?' }, { id: 'l2', text: 'Width', kind: 'number' }];
  const a = await tokenFor('m1:c1', 'a');
  const jsonData = [headerRow, [a, 'Door 1', 'Maybe', '36'], ['', 'Door 2', 'N/A', 'wide'], ['', 'Door 3', '', '']];
  const run = (markers) => oddAnswerNotes({ sheetName: 'Door', headerRow, jsonData, checklistItems, answerSet: DEFAULT_ANSWER_SET, markers });
  assert.deepEqual(run({}).map((n) => n.odd), [
    { value: 'Maybe', item: 'Locked?', row: 'Door 1' }, { value: 'wide', item: 'Width', row: 'Door 2' },
  ]);
  const held = { a: { checklistResponses: { l1: { selection: 'Maybe' } } } };
  assert.deepEqual(run(held).map((n) => n.odd.value), ['wide']);
});

test('each note is told once, and a push waits while something was not read', () => {
  const told = new Set();
  const blank = { key: 'b', text: 'Column J on “Door” has no header, so it wasn’t read.', holdsPush: true };
  const odd = { key: 'o', odd: { value: 'Maybe', item: 'Locked?', row: 'Door 1' } };
  assert.equal(
    importNotesMessage([blank, odd], told),
    'Column J on “Door” has no header, so it wasn’t read. “Maybe” on Door 1 doesn’t fit the line “Locked?”. It was kept as typed.',
  );
  assert.equal(importNotesMessage([blank, odd], told), '');
  assert.equal(
    importNotesMessage([odd, { ...odd, key: 'o2' }], new Set()),
    '2 answers from Excel don’t fit their line, such as “Maybe” on Door 1. They were kept as typed.',
  );
  assert.equal(pushHoldMessage([odd]), '');
  assert.equal(pushHoldMessage([blank]), 'Column J on “Door” has no header, so it wasn’t read. Nothing was pushed. Fix that in Excel and save, then push again.');
  assert.match(pushHoldMessage([blank, blank, blank, blank]), /2 more parts weren’t read\. Nothing was pushed\./);
});

test('a title above the header row is not read as the header', () => {
  const header = ['Row ID', 'Changed By', 'Changed Date', 'Item', 'Cables pulled', 'Entity', 'Notes'];
  const row = ['', '', '', 'Door 101', 'Y'];
  const titled = [['My job'], ['Item list'], header, row];
  assert.deepEqual(takeHeaderRow(titled, null, null), header);
  assert.deepEqual(titled, [header, row]);
  const plain = [header, row];
  assert.equal(takeHeaderRow(plain, null, null), header);
  assert.equal(plain.length, 2);
  // No survey header anywhere: the first row stays the header, as before.
  const other = [['Name', 'Phone'], ['Ann', '1']];
  assert.deepEqual(takeHeaderRow(other, null, null), ['Name', 'Phone']);
  assert.equal(other.length, 2);
});

test('a place typed over in Excel is named; the same place, an empty cell and a stranger row are not', async () => {
  const named = ['Row ID', 'Item', 'Floor', 'Location (device)'];
  const args = {
    sheetName: 'Cameras', named, headerRow: ['Row ID', 'Item', '', ''],
    jsonData: [named, [await tokenFor('m1:c2', 'a'), 'Cam 1', '3', 'Lobby'], [await tokenFor('m1:c2', 'b'), 'Cam 2', '', 'Roof'], ['', 'New', '9', 'x']],
    markers: { a: { name: 'Cam 1', floor: '2', location: 'Lobby' }, b: { name: 'Cam 2', floor: '1', location: 'Yard' } },
  };
  const notes = changedPlaceNotes(args);
  assert.deepEqual(notes.map((note) => note.place), [
    { typed: '3', label: 'Floor', row: 'Cam 1' }, { typed: 'Roof', label: 'Location', row: 'Cam 2' },
  ]);
  const told = new Set();
  assert.equal(importNotesMessage(notes, told), 'Floor “3” on Cam 1 and 1 more wasn’t read: a place is set on the drawing, not in Excel.');
  assert.equal(importNotesMessage(notes, told), '');
  assert.equal(pushHoldMessage(notes), '');
  // A sheet with no place columns has nothing to say.
  assert.deepEqual(changedPlaceNotes({ ...args, headerRow: named }), []);
});

test('a sheet whose Row ID column was deleted says it was not read', () => {
  const sheet = (sheetName, ...jsonData) => ({ sheetName, headerRow: jsonData[0], jsonData });
  const notes = lostRowIdNotes([
    sheet('Doors', ['Item', 'Notes'], ['Door 1', 'Loose']),
    sheet('Cameras', ['Row ID', 'Item'], ['', 'Cam 1']),
    sheet('Empty', ['Item', 'Notes']),
  ]);
  assert.equal(importNotesMessage(notes), 'The “Row ID” column is gone from “Doors”, so that sheet wasn’t read. Put the column back.');
  assert.match(pushHoldMessage(notes), /Nothing was pushed/);
});
