import assert from 'node:assert/strict';
import JSZip from 'jszip';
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

test('a table keeps the look Excel gives it, its bands counted over the rows that show', async () => {
  const { tableLooks } = await import('../src/utils/excel/excel-tables.ts');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Doors');
  sheet.addTable({ name: 'Doors', ref: 'B2', headerRow: true, totalsRow: true, style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: [{ name: 'Door', totalsRowLabel: 'Total' }, { name: 'Lock' }], rows: [['101', 'A'], ['102', 'B'], ['103', 'C'], ['104', 'D']] });
  sheet.getRow(4).hidden = true;
  const read = new ExcelJS.Workbook();
  await read.xlsx.load(await book.xlsx.writeBuffer());
  const look = tableLooks(read.worksheets[0]);
  assert.deepEqual(look(2, 2), { fill: { theme: 4 }, ink: { theme: 0 }, bold: true });
  assert.deepEqual([3, 5, 6].map((row) => look(row, 3).fill), [{ theme: 4, tint: 0.8 }, undefined, { theme: 4, tint: 0.8 }]);
  assert.deepEqual(look(7, 2), { bold: true });
  assert.deepEqual([look(1, 2), look(3, 1), look(8, 2)], [null, null, null]);
});

test('the colours of a sheet’s rules show: answers, words, numbers and two items with one name', async () => {
  const { ruleLooks } = await import('../src/utils/excel/excel-rules.ts');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Doors');
  sheet.addRows([['101', 'y', 4, 'Pass, late'], ['102', 'N', 12, 'Open'], ['101', null, null, 'pass']]);
  sheet.getCell('B4').value = { formula: 'IF(1,"Y")', result: 'Y' };
  sheet.getCell('B5').value = { formula: '1/0', result: { error: '#DIV/0!' } };
  const fill = (argb) => ({ fill: { type: 'pattern', pattern: 'solid', bgColor: { argb } } });
  sheet.addConditionalFormatting({ ref: 'B1:B9', rules: [
    { type: 'cellIs', operator: 'equal', formulae: ['"Y"'], priority: 1, style: fill('FFC6EFCE') },
    { type: 'cellIs', operator: 'notEqual', formulae: ['"Y"'], priority: 2, style: fill('FFFFC7CE') },
    { type: 'cellIs', operator: 'equal', formulae: ['$Z$1'], priority: 3, style: fill('FF000000') }] });
  sheet.addConditionalFormatting({ ref: 'C1:C3', rules: [{ type: 'cellIs', operator: 'greaterThan', formulae: ['10'], priority: 4, style: fill('FFFF0000') }] });
  sheet.addConditionalFormatting({ ref: 'D1:D3', rules: [{ type: 'containsText', operator: 'containsText', text: 'pass', priority: 5, style: fill('FF00FF00') }] });
  sheet.addConditionalFormatting({ ref: 'A1:A3', rules: [{ type: 'expression', formulae: ['COUNTIF($A:$A, A1)>1'], priority: 6, style: { font: { color: { argb: 'FF9C0006' } } } }] });
  const read = new ExcelJS.Workbook();
  await read.xlsx.load(await book.xlsx.writeBuffer());
  const look = ruleLooks(read.worksheets[0]);
  const fills = (...cells) => cells.map((at) => look(read.worksheets[0].getCell(at))?.fill?.argb ?? null);
  assert.deepEqual(fills('B1', 'B2', 'B4', 'B5'), ['FFC6EFCE', 'FFFFC7CE', 'FFC6EFCE', null]);
  assert.deepEqual(fills('C1', 'C2', 'C3'), [null, 'FFFF0000', null]);
  assert.deepEqual(fills('D1', 'D2', 'D3'), ['FF00FF00', null, 'FF00FF00']);
  assert.deepEqual(['A1', 'A2', 'A3'].map((at) => look(read.worksheets[0].getCell(at))?.ink?.argb ?? null), ['FF9C0006', null, 'FF9C0006']);
});

test('tables from other programs and drop-down lists on whole columns do not stop a workbook', async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Cameras');
  sheet.addTable({ name: 'Cams', ref: 'A1', columns: [{ name: 'Tag' }, { name: 'Type' }], rows: [['C-1-01', 'Dome']] });
  const zip = await JSZip.loadAsync(await book.xlsx.writeBuffer());
  const change = async (name, from, to) => {
    const text = await zip.file(name).async('string');
    assert.ok(text.includes(from));
    zip.file(name, text.replace(from, to));
  };
  // openpyxl writes the whole path, which is as right as Excel's short one.
  await change('xl/worksheets/_rels/sheet1.xml.rels', '../tables/', '/xl/tables/');
  await change('xl/worksheets/sheet1.xml', '</sheetData>', '</sheetData><dataValidations count="1"><dataValidation type="list" sqref="A2:XFD1048576"><formula1>"Dome,PTZ"</formula1></dataValidation></dataValidations>');
  const pdf = await PDFDocument.load(await (await officeImportPdf(new File([await zip.generateAsync({ type: 'arraybuffer' })], 'sheet.xlsx'))).arrayBuffer());
  assert.equal(pdf.getPageCount(), 1);
});

test('a bold heading in Russian prints bold', async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Plan');
  sheet.columns = [{ width: 16 }, { width: 16 }];
  sheet.addRow(['Камера', 'Dome']).font = { bold: true };
  const pdf = await PDFDocument.load(await (await officeImportPdf(await asFile(book))).arrayBuffer());
  const names = pdf.context.enumerateIndirectObjects().map(([, one]) => String(one)).filter((one) => one.includes('/BaseFont')).join();
  assert.match(names, /SurveySans-Bold/);
  assert.doesNotMatch(names, /SurveySans-Regular/);
});
