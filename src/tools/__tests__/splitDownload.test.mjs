import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { runInAppTool } from '../inApp.js';
import { everyN } from '../ranges.js';
import { makeZipBlob } from '../zip.js';

test('ZIP preserves each split or batch entry even when names and generated suffixes clash', async () => {
  const names = ['Plan.pdf', 'Plan (2).pdf', 'plan.pdf', 'Plan.pdf', 'Plan (3).pdf'];
  const blob = makeZipBlob(names.map((name, i) => ({ name, bytes: new Uint8Array([i]) })));
  const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true });
  const entries = Object.values(zip.files);
  assert.equal(new Set(entries.map((f) => f.name.toLowerCase())).size, names.length);
  assert.deepEqual(await Promise.all(entries.map(async (f) => (await f.async('uint8array'))[0])), [0, 1, 2, 3, 4]);
});

test('in-app split names each requested output separately before save, open or download', async () => {
  const source = await PDFDocument.create();
  source.addPage([200, 500]);
  source.addPage([300, 500]);
  const files = await runInAppTool('split', [{ name: 'A.pdf', bytes: await source.save() }], { ranges: '1,1,2' });
  assert.deepEqual(files.map((f) => f.name), ['A (pages 1).pdf', 'A (pages 1) 2.pdf', 'A (pages 2).pdf']);
  assert.deepEqual(await Promise.all(files.map(async (f) => (await PDFDocument.load(f.bytes)).getPage(0).getWidth())), [200, 200, 300]);
});

test('invalid pages per file cannot silently create a full set of single-page outputs', () => {
  for (const n of [0, -1, 1.75, NaN, Infinity]) assert.throws(() => everyN(3, n), /whole number/);
});
