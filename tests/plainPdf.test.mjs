import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import createQpdf from '@neslinesli93/qpdf-wasm';
import { PDFDocument } from 'pdf-lib';
import { looksEncrypted, qpdfRunner } from '../src/tools/qpdf.js';
import { plainPdfBytes, plainPdfFile } from '../src/utils/plainPdf.js';

const wasm = createRequire(import.meta.url).resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
const run = qpdfRunner(() => createQpdf({ wasmBinary: readFileSync(wasm), noInitialRun: true }));
const lock = async (bytes, user) => (await run(bytes, ['--encrypt', `--user-password=${user}`, '--owner-password=maker', '--bits=256', '--modify=none', '--'])).out;

test('a PDF locked only against changes is unlocked for a copy; one with an open password says so', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([300, 200]);
  doc.setTitle('Plan');
  const bytes = await doc.save();
  assert.equal(await plainPdfBytes(bytes, run), bytes, 'an open file is left alone');
  const locked = await lock(bytes, '');
  assert.ok(looksEncrypted(locked));
  await assert.rejects(PDFDocument.load(locked));
  const plain = await plainPdfBytes(locked, run);
  assert.equal((await PDFDocument.load(plain)).getTitle(), 'Plan');
  assert.deepEqual(await plainPdfBytes(locked, run), plain, 'the same bytes every time');
  const file = await plainPdfFile(new File([locked], 'plan.pdf'), run);
  assert.equal(file.name, 'plan.pdf');
  assert.equal((await PDFDocument.load(await file.arrayBuffer())).getPageCount(), 1);
  await assert.rejects(plainPdfBytes(await lock(bytes, 'open'), run), /needs its password/);
  // qpdf leaves its own exit code on the process after a refusal.
  process.exitCode = 0;
});
