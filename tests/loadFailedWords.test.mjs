import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFailedWords } from '../src/utils/loadFailedWords.js';

test('a picture that did not load blames the connection only when there is none', (t) => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => (saved ? Object.defineProperty(globalThis, 'navigator', saved) : delete globalThis.navigator));
  const set = (onLine) => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine } });
  set(true);
  assert.equal(loadFailedWords('Couldn’t open this photo'), 'Couldn’t open this photo. Try again.');
  set(false);
  assert.equal(loadFailedWords('Couldn’t open this photo'), 'Couldn’t open this photo. You’re offline. Connect and try again.');
});
