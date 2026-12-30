// A small phone: the tool group opened on the rail scrolls into view whole.
// Measured halfway through its glide, the last tools stayed cut off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the rail waits for the opened group to finish its glide before it scrolls', () => {
  const src = readFileSync(new URL('../src/mobile/MobilePdfViewerChrome.jsx', import.meta.url), 'utf8');
  const start = src.indexOf('if (!railGroupKey || !main || !wrap) return undefined;');
  const effect = src.slice(start, src.indexOf('[railGroupKey, railMainEl, groupToolsEl]', start));
  assert.match(effect, /Promise\.allSettled\(gliding\.map\(\(glide\) => glide\.finished\)\)\.then\(reveal\)/);
  assert.match(effect, /w\.bottom \+ 8 - m\.bottom/);
  assert.match(effect, /gone = true;/);
});
