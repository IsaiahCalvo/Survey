import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { PDFDocument, decodePDFRawStream } from 'pdf-lib';
import { excelCellWords } from '../src/utils/excel/excel-cell-words.ts';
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

test('a sheet formatted down to its end opens, with the lines to fill in kept', async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Cameras');
  sheet.addRow(['Tag', 'Location']);
  sheet.addRow(['C-1-01', 'Lobby']);
  for (let row = 3; row <= 2000; row += 1) sheet.getCell(row, 1).border = { bottom: { style: 'thin' } };
  sheet.getCell(1048576, 16384).border = { bottom: { style: 'thin' } };
  const pdf = await PDFDocument.load(await (await officeImportPdf(await asFile(book))).arrayBuffer());
  assert.equal(pdf.getPageCount(), 2);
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
