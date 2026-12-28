import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { addHeaderFooter, addPageNumbers, addWatermark, textToPdf } from '../ops.js';

const words = async (bytes) => {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  let text = '';
  for (let i = 1; i <= doc.numPages; i += 1) text += `${(await (await doc.getPage(i)).getTextContent()).items.map((t) => t.str).join('')}\n`;
  return text;
};
const blank = async () => { const doc = await PDFDocument.create(); doc.addPage([612, 792]); return doc.save(); };
const LINE = 'It’s “Чертёж” – 図面 €5 • Ł';

test('words in any alphabet are written as typed, not as question marks', async () => {
  assert.equal((await words(await textToPdf(LINE))).trim(), LINE);
  assert.equal((await words(await addWatermark(await blank(), { text: LINE }))).trim(), LINE);
  assert.equal((await words(await addPageNumbers(await blank(), { format: 'custom', custom: 'Лист {n}' }))).trim(), 'Лист 1');
  assert.equal((await words(await addHeaderFooter(await blank(), { boxes: { tl: '{file}', bc: '図' }, fileName: 'План' }))).trim(), 'План図');
});

test('curly quotes and dashes need no extra font', async () => {
  assert.ok((await textToPdf('It’s 5 – 6 • €')).length < 1500);
});

test('a long line with no spaces wraps and loses no letter', async () => {
  const long = '図'.repeat(400);
  assert.equal((await words(await textToPdf(long))).replace(/\s/g, ''), long);
});
