import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { PDFDocument, decodePDFRawStream } from 'pdf-lib';
import { excelCellWords } from '../src/utils/excel/excel-cell-words.ts';
import { strToU8, unzipSync, strFromU8, zipSync } from 'fflate';
import { excelCellAnswer, excelCellHolds } from '../src/services/exportFormats/sheetLayout.js';
import { loadWorkbook } from '../src/utils/excel/loadWorkbook.js';
import { officeImportPdf } from '../src/services/officeDriveImport.js';

const asFile = async (book, name = 'sheet.xlsx') => new File([await book.xlsx.writeBuffer()], name);

test('cells read as Excel shows them', () => {
  const day = new Date(Date.UTC(2026, 11, 1, 15, 4, 9));
  for (const [value, format, words] of [
    [day, 'm/d/yyyy', '12/1/2026'],
    [day, 'h:mm AM/PM', '3:04 PM'],
    [1249.5, '$#,##0.00', '$1,249.50'],
    [-12, '#,##0.00;(#,##0.00)', '(12.00)'],
    [0.256, '0%', '26%'],
    [0.1 + 0.2, undefined, '0.3'],
    [{ formula: 'A2*2', result: 2499 }, '$#,##0.00', '$2,499.00'],
    [{ formula: '1/0', result: { error: '#DIV/0!' } }, undefined, '#DIV/0!'],
    ['Room 101', undefined, 'Room 101'],
    // A formula that came to nothing or No is an answer, not an empty cell.
    [{ formula: 'A1-A1', result: 0 }, '0.0', '0.0'],
    [{ formula: 'FALSE()', result: false }, undefined, 'FALSE'],
    [null, undefined, ''],
    // Hours that count on past a day, and parts of a second.
    [new Date(Date.UTC(1900, 0, 9, 15, 10, 10)), '[h]:mm:ss', '255:10:10'],
    [new Date(Date.UTC(1899, 11, 30, 0, 1, 10, 100)), 'mm:ss.0', '01:10.1'],
  ]) {
    const cell = new ExcelJS.Workbook().addWorksheet('s').getCell('A1');
    cell.value = value;
    if (format) cell.numFmt = format;
    assert.equal(excelCellWords(cell), words);
  }
});

test('a sheet a little too wide stays on one page', async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Cameras');
  for (let row = 1; row <= 20; row += 1) sheet.addRow(Array.from({ length: 9 }, (_, at) => `Cell ${row}-${at}`));
  for (let column = 1; column <= 9; column += 1) sheet.getColumn(column).width = 18;
  const pdf = await PDFDocument.load(await (await officeImportPdf(await asFile(book))).arrayBuffer());
  assert.equal(pdf.getPageCount(), 1);
});

test('a broken workbook or drawing says so in plain words', async () => {
  await assert.rejects(officeImportPdf(new File(['not a workbook'], 'sheet.xlsx')), /can’t read that workbook/);
  await assert.rejects(officeImportPdf(new File(['not a drawing'], 'plan.vsdx')), /can’t read that Visio drawing/);
});

test('cells keep letters outside plain Latin', async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Двери');
  sheet.addRow(['12\u2032 6\u2033 \u2264 5 \u03a9', 'Дверь 中文', '\u05d3\u05dc\u05ea']);
  const pdf = await PDFDocument.load(await (await officeImportPdf(await asFile(book))).arrayBuffer());
  const ink = pdf.getPage(0).node.Contents().asArray()
    .map((ref) => new TextDecoder().decode(decodePDFRawStream(pdf.context.lookup(ref)).decode())).join('\n');
  // A question mark is 3F in the standard fonts.
  assert.doesNotMatch(ink, /<(?:[0-9A-F]{2})*?3F(?:[0-9A-F]{2})*> Tj/);
  assert.ok(new Set([...ink.matchAll(/\/(\S+) [\d.]+ Tf/g)].map((found) => found[1])).size >= 3);
});

test('an empty merged box, and a sheet that claims a million rows', async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Doors');
  sheet.addRow(['Door', 'Lock']);
  sheet.mergeCells('A3:B4');
  sheet.getCell('A1048576').font = { bold: true };
  const pdf = await PDFDocument.load(await (await officeImportPdf(await asFile(book))).arrayBuffer());
  assert.equal(pdf.getPageCount(), 1);
});

test('a workbook another program wrote its own way is read', async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Doors').addRows([['Door', 'Lock'], ['101', 'Mortise']]);
  const files = unzipSync(new Uint8Array(await book.xlsx.writeBuffer()));
  const change = (name, work) => { files[name] = strToU8(work(strFromU8(files[name]))); };
  const prefix = (xml) => xml.replace(/<(\/?)(?=[a-zA-Z])/g, '<$1x:').replace(' xmlns=', ' xmlns:x=');
  change('xl/workbook.xml', prefix);
  change('xl/worksheets/sheet1.xml', (xml) => prefix(xml.replace(/(<(?:c|row)[^>]*?) r="[A-Z]*\d+"/g, '$1')));
  change('docProps/core.xml', (xml) => xml.replace('</cp:coreProperties>', '<cp:other>1</cp:other></cp:coreProperties>'));
  const read = await loadWorkbook(ExcelJS, zipSync(files));
  assert.deepEqual(read.getWorksheet('Doors').getRow(2).values.slice(1), ['101', 'Mortise']);
  await assert.rejects(loadWorkbook(ExcelJS, new Uint8Array([1, 2, 3])));
});

test('an answer is read from a formula, a link and words with two looks', async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Doors').addRow([
    { formula: 'B9', result: 'Y' }, { formula: 'A9', result: 0 }, { formula: '1/0', result: { error: '#DIV/0!' } },
    { richText: [{ text: 'N' }, { font: { bold: true }, text: '/A' }] }, { text: 'See photo', hyperlink: 'https://example.com' }, 4, { formula: 'FALSE()', result: false },
  ]);
  const read = new ExcelJS.Workbook();
  await read.xlsx.load(await book.xlsx.writeBuffer());
  const answers = [1, 2, 3, 4, 5, 6, 7].map((at) => excelCellAnswer(excelCellHolds(read.worksheets[0].getCell(1, at))));
  assert.deepEqual(answers, ['Y', '0', null, 'N/A', 'See photo', '4', 'FALSE']);
});

test('a cell coloured from the theme or by number keeps its colour', async () => {
  const { excelColours } = await import('../src/utils/excel/excel-colours.ts');
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Doors').getCell('A1').value = 'Door';
  const read = new ExcelJS.Workbook();
  await read.xlsx.load(await book.xlsx.writeBuffer());
  const colourOf = excelColours(read);
  const hex = (colour) => { const ink = colourOf(colour); return ink && [ink.red, ink.green, ink.blue].map((part) => Math.round(part * 255).toString(16).padStart(2, '0')).join(''); };
  assert.deepEqual([{ theme: 0 }, { theme: 1 }, { theme: 4 }, { indexed: 10 }, { argb: 'FF123456' }].map(hex), ['ffffff', '000000', '4f81bd', 'ff0000', '123456']);
  // Excel's "Lighter 80%" and "Darker 25%", which it rounds its own way.
  const near = (colour, wanted) => [0, 2, 4].every((at) => Math.abs(parseInt(hex(colour).slice(at, at + 2), 16) - parseInt(wanted.slice(at, at + 2), 16)) <= 1);
  assert.ok(near({ theme: 4, tint: 0.7999816888943144 }, 'dce6f1'));
  assert.ok(near({ theme: 4, tint: -0.249977111117893 }, '366092'));
  assert.deepEqual([undefined, {}, { indexed: 64 }].map(hex), [null, null, null]);
});
