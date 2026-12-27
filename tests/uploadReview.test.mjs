// Upload review (Nightly flag upload-review, Drawboard Projects parity
// UP-10..23): rows, split per page, bulk edits, problems and warnings, the
// Show filter, the result handed to the upload and the title-block crop box.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  canSplit, joinRows, patchRows, removeRows, reviewProblems, reviewResult, reviewRows, rowDiscipline, rowShown,
  showCounts, splitRows, titleBlockCropBox, withEarlierSheet, withReviewReading,
} from '../src/home/uploadReview.js';
import { FEATURE_FLAGS } from '../src/featureFlags.js';

const sql = readFileSync(new URL('../supabase/migrations/20261112130000_upload_review_flag.sql', import.meta.url), 'utf8');
const files = [{ name: 'A-101 Plan.pdf' }, { name: 'Set.pdf' }];

test('the flag is a stable (rollout) flag with its row', () => {
  assert.equal(FEATURE_FLAGS['upload-review']?.stage, 'rollout');
  assert.match(sql, /'upload-review', 'off'/);
});

test('rows start reading and fill from a reading without losing typed values', () => {
  const [a, b] = reviewRows(files);
  assert.equal(a.fileIndex, 0);
  assert.equal(b.name, 'Set');
  assert.equal(a.reading, true);
  const filled = withReviewReading({ ...a, revision: 'C' }, { sheetNumber: 'A101', sheetLabel: 'A-101', revision: 'B', source: 'title-block', pageCount: 1, crop: 'data:x' });
  assert.equal(filled.sheet, 'A-101');
  assert.equal(filled.revision, 'C');
  assert.equal(filled.crop, 'data:x');
  assert.equal(filled.pageCount, 1);
  assert.equal(filled.reading, false);
  assert.equal(rowDiscipline(filled), 'Architectural');
  assert.equal(rowDiscipline({ ...filled, discipline: 'Interiors' }), 'Interiors');
});

test('one document per page, and back', () => {
  let rows = reviewRows(files).map((r) => withReviewReading(r, { pageCount: r.fileIndex === 1 ? 3 : 1 }));
  assert.equal(canSplit(rows[0]), false);
  assert.equal(canSplit(rows[1]), true);
  rows = splitRows(rows, 1);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.slice(1).map((r) => [r.page, r.name, r.reading]), [[1, 'Set - p1', true], [2, 'Set - p2', true], [3, 'Set - p3', true]]);
  assert.equal(new Set(rows.map((r) => r.key)).size, 4);
  assert.equal(canSplit(rows[2]), false);
  rows = joinRows(rows, 1);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].page, null);
  assert.equal(rows[1].name, 'Set');
});

test('bulk patch and remove touch only the picked rows', () => {
  const rows = reviewRows(files);
  const patched = patchRows(rows, [rows[1].key], { revision: 'D' });
  assert.equal(patched[0].revision, '');
  assert.equal(patched[1].revision, 'D');
  assert.deepEqual(removeRows(rows, [rows[0].key]).map((r) => r.fileIndex), [1]);
});

test('errors block, same sheet and revision warns (uploaded or twice here)', () => {
  const rows = [
    { key: 'a', fileIndex: 0, name: 'One', sheet: 'A-101', revision: 'B' },
    { key: 'b', fileIndex: 1, name: 'Two', sheet: 'a101', revision: 'c' },
    { key: 'c', fileIndex: 2, name: 'Three', sheet: 'A 101', revision: 'C' },
    { key: 'd', fileIndex: 3, name: '', sheet: 'M-1', revision: '1' },
  ];
  const problems = reviewProblems(rows, [{ sheet_number: 'A101', sheet_revision: 'B', name: 'old.pdf' }]);
  assert.deepEqual(Object.keys(problems.errors), ['d']);
  assert.match(problems.warnings.a, /already uploaded/);
  assert.equal(problems.warnings.b, undefined);
  assert.match(problems.warnings.c, /twice/);
  assert.equal(rowShown(rows[0], 'problems', problems), true);
  assert.equal(rowShown(rows[1], 'problems', problems), false);
  assert.deepEqual(showCounts(rows, problems), { all: 4, problems: 3, 'no-discipline': 0 });
  assert.equal(rowShown({ key: 'z', name: 'x', sheet: '', reading: false }, 'no-discipline', problems), true);
  assert.equal(rowShown({ key: 'z', name: 'x', sheet: '', reading: true }, 'no-discipline', problems), false);
});

test('the upload gets file, page, name and the sheet with its picked discipline', () => {
  const rows = [
    { key: 'a', fileIndex: 0, page: null, name: 'Plan', sheet: 'a 101', revision: 'B', discipline: '', reading: false },
    { key: 'b', fileIndex: 1, page: 2, name: 'Set - p2', sheet: '', revision: '', discipline: 'Civil', reading: false },
    { key: 'c', fileIndex: 1, page: 3, name: 'Set - p3', sheet: '', revision: '', discipline: '', reading: true },
  ];
  assert.deepEqual(reviewResult(rows), [
    { fileIndex: 0, page: null, fileName: 'Plan.pdf', sheet: { sheetNumber: 'A101', sheetLabel: 'A-101', revision: 'B', discipline: null } },
    { fileIndex: 1, page: 2, fileName: 'Set - p2.pdf', sheet: { sheetNumber: null, sheetLabel: null, revision: null, discipline: 'Civil' } },
    { fileIndex: 1, page: 3, fileName: 'Set - p3.pdf', sheet: null },
  ]);
});

test('the crop box sits around the sheet number, else in the bottom-right corner, inside the page', () => {
  const page = { width: 1000, height: 600 };
  assert.deepEqual(titleBlockCropBox(page), { x: 760, y: 504, w: 240, h: 96 });
  const box = titleBlockCropBox(page, { x: 900, y: 560, w: 40, h: 20 });
  assert.ok(box.x + box.w <= 1000 && box.y + box.h <= 600 && box.x >= 0 && box.y >= 0);
  assert.ok(box.x <= 900 && box.x + box.w >= 940);
  const centred = titleBlockCropBox(page, { x: 400, y: 300, w: 40, h: 20 });
  assert.equal(centred.x, 420 - 120);
  assert.equal(titleBlockCropBox({ width: 0, height: 0 }), null);
});

test('signed out, a file from the Upload picker opens on the device at once, with no sheet review (2026-11-14)', () => {
  // Dropped files and the desktop Open dialog already skipped it; the review
  // only fills in upload details, and nothing is uploaded signed out.
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /if \(uploadCheckOn\(\) && user\) \{\n\s+event\.target\.value = '';\n\s+const checked = await askUploadCheck\(\[file\]/);
});

test('corrupt and oversized PDFs get a blocking row error, while a readable blank page can upload', async () => {
  const { getDocument, VerbosityLevel } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { PDFDocument } = await import('pdf-lib');
  const { readUploadPage, UPLOAD_REVIEW_MAX_BYTES } = await import('../src/home/readUploadTitleBlock.js');
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const loadPdfjs = async () => ({ getDocument, VerbosityLevel });
  const [invalid, large, valid] = await Promise.all([
    readUploadPage({ bytes: new TextEncoder().encode('%PDF-1.4 junk'), loadPdfjs, crop: false }),
    readUploadPage({ bytes: { byteLength: UPLOAD_REVIEW_MAX_BYTES + 1 }, loadPdfjs, crop: false }),
    readUploadPage({ bytes: await pdf.save(), loadPdfjs, crop: false }),
  ]);
  const rows = reviewRows(['Corrupt.pdf', 'Large.pdf', 'Blank.pdf'].map((name) => ({ name })))
    .map((row, index) => withReviewReading(row, [invalid, large, valid][index]));
  const { errors } = reviewProblems(rows);
  assert.match(errors[rows[0].key], /can’t read that PDF/);
  assert.match(errors[rows[1].key], /over 50 MB/);
  assert.equal(errors[rows[2].key], undefined);
  assert.equal(rows[2].crop, null);
});

test('New / Import names why a file is refused, as Create project does (#2579)', async () => {
  const { getDocument, VerbosityLevel } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { readUploadPage } = await import('../src/home/readUploadTitleBlock.js');
  const { EMPTY_PDF_ERROR, NOT_PDF_ERROR, LOCKED_PDF_ERROR, unreadablePdfReason } = await import('../src/home/pdfPickCheck.js');
  const loadPdfjs = async () => ({ getDocument, VerbosityLevel });
  const locked = async () => ({ VerbosityLevel, getDocument: () => ({ promise: Promise.reject(Object.assign(new Error('No password given'), { name: 'PasswordException' })), destroy: async () => {} }) });
  const read = (bytes, load = loadPdfjs) => readUploadPage({ bytes, fileName: 'Plan.pdf', loadPdfjs: load, crop: false });
  assert.equal((await read(new Uint8Array())).error, EMPTY_PDF_ERROR);
  assert.equal((await read(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).error, NOT_PDF_ERROR);
  assert.equal((await read(new TextEncoder().encode('%PDF-1.7 locked'), locked)).error, LOCKED_PDF_ERROR);
  assert.equal(unreadablePdfReason(new TextEncoder().encode('%PDF-1.7 fine').buffer, new Error('Setting up fake worker failed: "Failed to fetch dynamically imported module".')), 'Survey couldn’t load its PDF reader. Check your connection and try again.');
  assert.equal(unreadablePdfReason(new TextEncoder().encode('%PDF-1.7 cut').buffer), 'Survey can’t read that PDF. It may be damaged. Open it in a PDF viewer, save it again, and try that copy.');
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /report\(unreadablePdfReason\(bytes, openError\)\);/);
});

test('a new version of a drawing keeps the sheet number saved on the copy with its name (#2616)', () => {
  const [blank] = reviewRows([{ name: 'P134.pdf' }]);
  const guessed = withReviewReading(blank, { sheetNumber: 'P134', sheetLabel: 'P-134', source: 'file-name', pageCount: 1 });
  const saved = [{ name: 'P134.pdf', sheet_number: 'A101' }];
  assert.equal(withEarlierSheet(guessed, saved).sheet, 'A-101');
  assert.equal(withEarlierSheet(withReviewReading(blank, { pageCount: 1 }), saved).sheet, 'A-101', 'no reading at all');
  // The page's own number, a typed one, another file and a row still reading all stay.
  const printed = withReviewReading(blank, { sheetNumber: 'A102', sheetLabel: 'A-102', source: 'title-block', pageCount: 1 });
  assert.equal(withEarlierSheet(printed, saved).sheet, 'A-102');
  assert.equal(withEarlierSheet({ ...guessed, sheet: 'E-1' }, saved).sheet, 'E-1');
  assert.equal(withEarlierSheet(withReviewReading({ ...blank, sheet: 'E-1' }, { sheetNumber: 'P134', source: 'file-name' }), saved).sheet, 'E-1');
  assert.equal(withEarlierSheet(guessed, [{ name: 'Other.pdf', sheet_number: 'A101' }]).sheet, 'P-134');
  assert.equal(withEarlierSheet(blank, saved), blank);
});

test('a PDF too big for storage is refused before it is sent, with the real limit (#2525)', async () => {
  const { checkPickedPdf, STORED_PDF_MAX_BYTES, STORED_PDF_SIZE_ERROR, tooBigToStore } = await import('../src/home/pdfPickCheck.js');
  const bucket = readFileSync(new URL('../supabase/migrations/20241220000000_baseline.sql', import.meta.url), 'utf8').match(/'documents', 'documents', false, (\d+)/);
  assert.equal(STORED_PDF_MAX_BYTES, Number(bucket[1]), 'the same number as the bucket');
  assert.match(STORED_PDF_SIZE_ERROR, /over 50 MB/);
  assert.equal(tooBigToStore({ size: STORED_PDF_MAX_BYTES }), false);
  assert.deepEqual(await checkPickedPdf({ name: 'Big.pdf', size: STORED_PDF_MAX_BYTES + 1 }, {}), { ok: false, error: STORED_PDF_SIZE_ERROR });
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.equal(dashboard.match(/if \(tooBigToStore\(file\)\) \{/g).length, 2, 'both upload paths');
  assert.match(dashboard, /if \(!page && !reading\.error && tooBigToStore\(file\)\)/);
  const [page] = splitRows([{ ...reviewRows([{ name: 'Big.pdf' }])[0], pageCount: 2, error: STORED_PDF_SIZE_ERROR }], 0);
  assert.equal(page.error, null, 'split into pages, it can still go');
});
