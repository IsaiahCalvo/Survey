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
