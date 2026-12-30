import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import createQpdf from '@neslinesli93/qpdf-wasm';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { qpdfRunner } from '../src/tools/qpdf.js';

// A plan its maker locked against changes opens for anyone, but its pages copy
// scrambled unless the lock comes off first (KAL-1055).
const wasm = createRequire(import.meta.url).resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
const run = qpdfRunner(() => createQpdf({ wasmBinary: readFileSync(wasm), noInitialRun: true }));
mock.module('../src/tools/browser.js', { namedExports: { runQpdf: run } });
const { plainPdfBytes } = await import('../src/utils/plainPdf.js');
const { applyWalkFloorPageOrder } = await import('../supabase/functions/_shared/suite/walkthruHandoffRun.js');
const { pdfDrawingHash } = await import('../src/suite/jobSheets.js');
const { readPlotJobDrawing } = await import('../src/suite/plotJobPdfs.js');

async function plan(...words) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const word of words) doc.addPage([400, 300]).drawText(word, { x: 40, y: 150, font });
  return doc.save();
}
const lock = async (bytes) => (await run(bytes, ['--encrypt', '--user-password=', '--owner-password=maker', '--bits=256', '--modify=none', '--'])).out;

async function wordsOf(bytes) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const out = [];
  for (let n = 1; n <= doc.numPages; n += 1) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    out.push(items.map((item) => item.str).join(''));
  }
  return out;
}

test('a locked plan with a hidden page keeps its words when the walk comes in', async () => {
  const blob = new Blob([await lock(await plan('LOBBY', 'ROOF', 'CELLAR'))], { type: 'application/pdf' });
  const pageOrder = [0, 1, 2].map((page) => ({ key: `a::f::${page}`, floorId: 'f', assetId: 'a', pageIndex: page, page_index: page, hidden: page === 1 }));
  const out = await applyWalkFloorPageOrder({ blob, floorId: 'f', assetId: 'a', pageOrder, plainPdf: (bytes) => plainPdfBytes(bytes) });
  assert.deepEqual(await wordsOf(await out.blob.arrayBuffer()), ['LOBBY', 'CELLAR']);
});

test('a locked plan and its unlocked copy are the same drawing', async () => {
  const open = await plan('LOBBY');
  const locked = await lock(open);
  const print = await pdfDrawingHash(locked);
  assert.ok(print);
  assert.equal(await pdfDrawingHash(await plainPdfBytes(locked)), print);
});

test('one page of a locked set in a Plot file comes in readable', async () => {
  const locked = Buffer.from(await lock(await plan('LOBBY', 'ROOF'))).toString('base64');
  const job = { kind: 'plot.plt', version: 2, sheets: [{ id: 's', viewport: { underlay: { source: { kind: 'pdf', fileName: 'Set.pdf', page: 2, bytesBase64: locked } } } }] };
  const { files } = await readPlotJobDrawing(new TextEncoder().encode(JSON.stringify(job)), 'Job.plt');
  assert.deepEqual(await wordsOf(await files[0].arrayBuffer()), ['ROOF']);
});

test('answers typed into a locked form land in their own boxes once the lock is off', async () => {
  const doc = await PDFDocument.create();
  const form = doc.getForm();
  const page = doc.addPage([400, 300]);
  doc.addPage([400, 300]);
  // Made in another order than they sit on the page, so the numbers change with the lock.
  for (const [name, y] of [['Checked by', 40], ['Date', 80], ['Sheet', 120]]) form.createTextField(name).addToPage(page, { x: 30, y, width: 150, height: 16 });
  const choice = form.createRadioGroup('Approved');
  choice.addOptionToPage('Yes', page, { x: 30, y: 200, width: 14, height: 14 });
  choice.addOptionToPage('No', page, { x: 60, y: 200, width: 14, height: 14 });
  const locked = await lock(await doc.save());
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const widgetsOf = async (bytes) => (await (await (await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise).getPage(1)).getAnnotations()).filter((a) => a.subtype === 'Widget');
  const typed = (await widgetsOf(locked)).map((box) => ({ fieldId: box.id, fieldName: box.fieldName, rect: box.rect, value: box.radioButton ? box.rect[0] === 60 || box.rect[0] === 59.5 : `<${box.fieldName}>` }));
  assert.equal(typed.filter((entry) => entry.value === true).length, 1);

  const { applyFormFieldValuesToPdfDoc, fillFormFields } = await import('../src/utils/pdfFormFieldExport.js');
  const wordsIn = async (bytes) => (await widgetsOf(bytes)).filter((box) => !box.radioButton).map((box) => box.fieldValue === `<${box.fieldName}>`);
  const chosen = async (bytes) => (await widgetsOf(bytes)).filter((box) => box.radioButton && box.fieldValue === box.buttonValue).map((box) => Math.round(box.rect[0]));

  // An export in Survey: the answers know their page and place.
  const unlocked = await PDFDocument.load(await plainPdfBytes(locked));
  applyFormFieldValuesToPdfDoc(unlocked, typed.map((entry) => ({ ...entry, pageNumber: 1 })));
  const exported = await unlocked.save({ updateFieldAppearances: false });
  assert.deepEqual(await wordsIn(exported), [true, true, true]);
  assert.equal((await chosen(exported)).length, 1);
  assert.ok((await chosen(exported))[0] >= 59);

  // A walk's answers know only the box's number and name.
  const filled = await fillFormFields(locked, typed.map(({ rect, ...entry }) => entry));
  assert.deepEqual(await wordsIn(filled), [true, true, true]);
  assert.ok((await chosen(filled))[0] >= 59);
});
