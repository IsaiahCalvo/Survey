// A teammate's new file or name showed only after a reload: Home's lists read
// again when the window comes back into view, at most once a minute.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RETURN_READ_MS, readLibraryOnReturn } from '../src/hooks/libraryChangeBus.js';

test('the lists read again on return, at most once a minute, and only when they are on screen', () => {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const show = (state) => { doc.visibilityState = state; doc.dispatchEvent(new Event('visibilitychange')); };
  let clock = 0; let shown = true; let signal = true; let reads = 0;
  const stop = readLibraryOnReturn({ doc, now: () => clock, onScreen: () => shown, online: () => signal, read: () => { reads += 1; } });
  clock = RETURN_READ_MS - 1; show('visible');
  assert.equal(reads, 0, 'a quick switch asks nothing');
  clock = RETURN_READ_MS; show('hidden');
  assert.equal(reads, 0);
  signal = false; show('visible');
  assert.equal(reads, 0, 'no signal, no read');
  signal = true; shown = false; show('visible');
  assert.equal(reads, 0, 'a document is on top');
  shown = true; show('visible');
  assert.equal(reads, 1);
  show('visible');
  assert.equal(reads, 1);
  clock += RETURN_READ_MS; show('visible');
  assert.equal(reads, 2);
  stop(); clock += RETURN_READ_MS; show('visible');
  assert.equal(reads, 2);
});
