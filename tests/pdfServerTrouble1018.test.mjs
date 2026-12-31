// A PDF that could not be fetched never reads as a broken file, and a phone
// with a signal is never told it is offline (KAL-1018).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CANT_REACH_SERVER, SERVER_TROUBLE, pdfServerTrouble } from '../src/utils/pdfServerTrouble.js';
import { failureReason } from '../src/utils/failureWords.js';

test('what went wrong with the fetch, in the shared words', () => {
  for (const message of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.',
    'The document took too long to load — the connection may have dropped (e.g. after sleep). Try again.']) {
    assert.equal(pdfServerTrouble(message), CANT_REACH_SERVER, message);
  }
  assert.equal(pdfServerTrouble('Unexpected server response (503) while retrieving PDF "https://x".'), SERVER_TROUBLE);
  assert.equal(pdfServerTrouble('Bad Gateway'), SERVER_TROUBLE);
  assert.equal(pdfServerTrouble('Invalid PDF structure.'), '');
  assert.equal(pdfServerTrouble(undefined), '');
  assert.equal(failureReason(new Error('Failed to fetch'), { isOnline: true }), CANT_REACH_SERVER);
  assert.equal(failureReason({ status: 500 }), SERVER_TROUBLE);
});

test('the card says offline only when the device is', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /const pdfLoadFailedOffline = [^\n]*&& !deviceOnline;/);
  assert.match(viewer, /pdfServerTrouble\(pdfLoadError\.message\) \|\| UNREADABLE_PDF_ERROR/);
});

test('a sign-in that ran out is not called a damaged file', () => {
  for (const said of ['Bucket not found', 'JWT expired', '"exp" claim timestamp check failed']) {
    assert.equal(pdfServerTrouble(said), 'Your sign-in has ended. Sign in again, then try once more.', said);
  }
});
