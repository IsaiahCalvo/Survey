import test from 'node:test';
import assert from 'node:assert/strict';
import { fileIsThere, lateFileOf, mayReloadForLateFile } from '../src/utils/lateFile.js';

const PAGE = 'https://survey.test/?docId=1';

test('the late file is read from what each browser says', () => {
  const js = 'https://survey.test/assets/PDFViewer-Ab_12.js';
  assert.equal(lateFileOf(new Error(`Failed to fetch dynamically imported module: ${js}`), PAGE), js);
  assert.equal(lateFileOf(new Error(`error loading dynamically imported module: ${js}`), PAGE), js);
  assert.equal(lateFileOf(new Error('Unable to preload CSS for /assets/PDFViewer-B1.css'), PAGE), 'https://survey.test/assets/PDFViewer-B1.css');
  assert.equal(lateFileOf(new Error('Importing a module script failed.'), PAGE), '');
  assert.equal(lateFileOf(new Error('Failed to fetch https://other.test/a.js'), PAGE), '');
  assert.equal(lateFileOf(undefined, PAGE), '');
});

test('the page in place of a file, an error and no answer are not the file', async () => {
  const answer = (ok, type) => async () => ({ ok, headers: { get: () => type } });
  assert.equal(await fileIsThere('/a.js', answer(true, 'text/javascript')), true);
  assert.equal(await fileIsThere('/a.js', answer(true, 'text/html; charset=utf-8')), false);
  assert.equal(await fileIsThere('/a.js', answer(false, 'text/javascript')), false);
  assert.equal(await fileIsThere('/a.js', async () => { throw new TypeError('Failed to fetch'); }), false);
});

test('it reloads by itself six times in ten minutes, never more', () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const start = 1_000_000_000;
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => mayReloadForLateFile(storage, start + i * 3000)), [true, true, true, true, true, true, false, false]);
  assert.equal(mayReloadForLateFile(storage, start + 600_000), true);
  assert.equal(mayReloadForLateFile({ getItem() { throw new Error('no storage'); } }, start), false);
});
