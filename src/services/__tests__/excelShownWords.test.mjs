import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { excelCellAnswer, excelCellHolds } from '../exportFormats/sheetLayout.js';
import { takeShownWords } from '../excelShownWords.js';

test('a column of words takes what Excel shows; a number, a date and a plain cell keep their value', async () => {
  const book = new ExcelJS.Workbook();
  const made = book.addWorksheet('Doors');
  made.addRow(['Item', 'Notes', 'Width', 'Checked on', 'Finish']);
  const put = (at, value, numFmt) => Object.assign(made.getCell(at), { value, ...(numFmt ? { numFmt } : {}) });
  put('A2', 101); put('B2', new Date(Date.UTC(1899, 11, 30, 14, 30)), 'h:mm AM/PM'); put('C2', 1200, '$#,##0'); put('D2', new Date(Date.UTC(2026, 11, 31)), 'm/d/yyyy'); put('E2', 0.5, '0%');
  put('A3', 7, '000'); put('B3', { formula: '0.1+0.2', result: 0.1 + 0.2 }); put('C3', 0.5, '0%'); put('E3', 'Brass');
  put('B4', new Date(Date.UTC(2026, 11, 31)), 'm/d/yyyy');
  const read = new ExcelJS.Workbook();
  await read.xlsx.load(await book.xlsx.writeBuffer());
  const worksheet = read.worksheets[0];
  const jsonData = [];
  worksheet.eachRow((row, number) => {
    const rowData = [];
    row.eachCell({ includeEmpty: true }, (cell, column) => { rowData[column - 1] = excelCellAnswer(excelCellHolds(cell)); });
    rowData.sheetRowNumber = number;
    jsonData.push(rowData);
  });
  takeShownWords({ worksheet, jsonData, headerRow: jsonData[0], checklistItems: [
    { id: 'w', text: 'Width', kind: 'number' }, { id: 'd', text: 'Checked on', kind: 'date' }, { id: 'f', text: 'Finish', kind: 'text' }] });
  assert.deepEqual([...jsonData[1]], ['101', '2:30 PM', '1200', '2026-12-31', '50%']);
  assert.deepEqual([jsonData[2][0], jsonData[2][1], jsonData[2][2], jsonData[2][4]], ['007', '0.3', '0.5', 'Brass']);
  assert.equal(jsonData[3][1], '12/31/2026');
});
