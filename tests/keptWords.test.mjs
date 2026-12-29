import test from 'node:test';
import assert from 'node:assert/strict';

const box = new Map();
globalThis.localStorage = {
  getItem: (key) => (box.has(key) ? box.get(key) : null),
  setItem: (key, value) => { box.set(key, String(value)); },
  removeItem: (key) => { box.delete(key); },
};
const { dropKeptWords, keepWords, keptWordsKey, readKeptWords } = await import('../src/utils/keptWords.js');

test('words typed and not sent come back in the same box, for the same person', () => {
  const key = keptWordsKey('ann', 'doc-1', 'new');
  keepWords(key, { text: 'half typed', kind: 'comment', pageNumber: 2, x: 0.5, y: 0.5 });
  const kept = readKeptWords(key);
  assert.equal(kept.text, 'half typed');
  assert.equal(kept.pageNumber, 2);
  assert.equal(readKeptWords(keptWordsKey('bo', 'doc-1', 'new')), null);
  assert.equal(readKeptWords(keptWordsKey('ann', 'doc-1', 'reply-9')), null);
  dropKeptWords(key);
  assert.equal(readKeptWords(key), null);
});

test('blank words, old words and a broken entry leave nothing', () => {
  const key = keptWordsKey('ann', 'doc-1', 'new');
  keepWords(key, { text: 'a' });
  keepWords(key, { text: '  ' });
  assert.equal(box.size, 0);
  keepWords(key, { text: 'old' }, 0);
  assert.equal(readKeptWords(key), null);
  box.set(key, '{');
  assert.equal(readKeptWords(key), null);
  assert.equal(keptWordsKey('ann', null, 'new'), null);
});
