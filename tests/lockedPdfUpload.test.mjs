// KAL-1001: a PDF with a password could be opened in the viewer but not added
// to an account. Survey now asks for the password as it is added; the stored
// file keeps it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { carryUnlocked, fileToOpen, isSkipped, isUnlocked, readableBytes } from '../src/home/lockedPdfUpload.js';
import { checkPickedPdfs } from '../src/home/pdfPickCheck.js';
import { renamedFile } from '../src/home/uploadCheck.js';

const enc = (text) => new TextEncoder().encode(text);
const LOCKED = '%PDF-1.7 /Encrypt 5 0 R';
const pdf = (text, name = 'Plan.pdf') => new File([enc(text)], name, { type: 'application/pdf' });
const countPages = async (bytes) => {
  if (new TextDecoder().decode(bytes) === LOCKED) throw Object.assign(new Error('No password given'), { name: 'PasswordException' });
  return 3;
};

test('only a PDF that needs a password asks, and only once', async () => {
  const asked = [];
  const ask = async (file) => { asked.push(file.name); return enc('%PDF-1.7 open'); };
  const plain = pdf('%PDF-1.7');
  assert.deepEqual(await readableBytes(plain, enc('%PDF-1.7'), { countPages, ask }), enc('%PDF-1.7'));
  // Encrypted with only an owner password: it opens as it is.
  await readableBytes(pdf('x'), enc('%PDF-1.7 /Encrypt none'), { countPages, ask });
  assert.deepEqual(asked, []);
  const locked = pdf(LOCKED);
  assert.deepEqual(await readableBytes(locked, enc(LOCKED), { countPages, ask }), enc('%PDF-1.7 open'));
  await readableBytes(locked, enc(LOCKED), { countPages, ask });
  // The upload check hands on a renamed copy: the answer goes with it.
  const renamed = renamedFile(locked, { fileName: 'Plan.pdf', name: 'Level 1' });
  assert.notEqual(renamed, locked);
  await readableBytes(renamed, enc(LOCKED), { countPages, ask });
  assert.deepEqual(asked, ['Plan.pdf']);
});

test('the file that is stored stays locked; the tab opens the unlocked copy', async () => {
  const locked = pdf(LOCKED);
  locked.id = 'doc-1';
  await readableBytes(locked, enc(LOCKED), { countPages, ask: async () => enc('%PDF-1.7 open') });
  assert.equal(await locked.text(), LOCKED);
  const shown = fileToOpen(locked);
  assert.equal(await shown.text(), '%PDF-1.7 open');
  assert.equal(shown.id, 'doc-1');
  assert.equal(shown.unlockedForThisTab, true);
  assert.equal(fileToOpen(locked), shown);
  const plain = pdf('%PDF-1.7');
  assert.equal(fileToOpen(plain), plain);
});

test('a skipped file is refused with its reason, and the others go on', async () => {
  const locked = pdf(LOCKED, 'Locked.pdf');
  const read = async (bytes, file) => countPages(await readableBytes(file, bytes, { countPages, ask: async () => null }));
  const { accepted, refused } = await checkPickedPdfs([locked, pdf('%PDF-1.7', 'Fine.pdf')], { readBytes: (file) => file.arrayBuffer(), countPages: read });
  assert.deepEqual(accepted.map((entry) => entry.file.name), ['Fine.pdf']);
  assert.match(refused[0].error, /locked with a password\. Add it again and type the password\./);
  assert.equal(isUnlocked(locked), false);
  assert.equal(carryUnlocked(locked, locked), locked);
});

test('the upload review takes a skipped file off its list, so the files beside it can go', async () => {
  const locked = pdf(LOCKED, 'Locked.pdf');
  const open = pdf(LOCKED, 'Open.pdf');
  await readableBytes(locked, enc(LOCKED), { countPages, ask: async () => null });
  await readableBytes(open, enc(LOCKED), { countPages, ask: async () => enc('%PDF-1.7 open') });
  assert.equal(isSkipped(locked), true);
  assert.equal(isSkipped(open), false);
  assert.equal(isSkipped(pdf('%PDF-1.7')), false);
  const dash = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(dash, /if \(session\.allowRemove && isSkipped\(file\)\) \{/);
});

test('every way to add a PDF reads it through the password question', () => {
  const dash = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.equal((dash.match(/readPicked\(/g) || []).length, 5, 'review, upload check, desktop picker, browser, Create project');
  assert.equal((dash.match(/countPdfPages\(shownBytes\)/g) || []).length, 2);
});
