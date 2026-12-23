// The desktop app opens from its own files. A stylesheet or script tag in
// index.html that points at another host holds the first paint until that host
// answers: on a Wi-Fi with no internet the window stayed blank for 45 s.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('nothing index.html waits for comes from another host', () => {
  const tags = html.match(/<(?:link|script)\b[^>]*>/g) || [];
  const blocking = tags.filter((tag) => /\b(?:href|src)="(?:https?:)?\/\//.test(tag)
    && (tag.startsWith('<script') || /rel="stylesheet"/.test(tag)));
  assert.deepEqual(blocking, []);
});
