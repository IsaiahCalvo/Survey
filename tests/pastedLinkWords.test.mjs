// A pasted link that is no link must say so. The app hides any sentence with
// "https://" in it as a server's own words, so these must not carry one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { failureWords } from '../src/utils/failureWords.js';

for (const file of ['sheetSync', 'driveFiles']) {
  test(`${file}: the words for a bad pasted link reach the person`, () => {
    const source = readFileSync(new URL(`../supabase/functions/_shared/${file}/service.js`, import.meta.url), 'utf8');
    const words = [...source.matchAll(/Error\('(Paste [^']+)', 400, 'bad_(?:file_|folder_)?link'\)/g)].map((m) => m[1]);
    assert.ok(words.length > 0);
    for (const sentence of words) assert.ok(failureWords('Could not finish that', sentence).includes(sentence), sentence);
  });
}
