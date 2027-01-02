// Settings > Annotations (KAL-652 batch 35, KAL-1088): three short cards, each
// named for what is in it, and hints in whole sentences.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const jsx = readFileSync(new URL('../src/components/SettingsPages.jsx', import.meta.url), 'utf8');
const page = jsx.slice(jsx.indexOf('export function AnnotationsPage'), jsx.indexOf('export function MediaPage'));

test('the Annotations page is Snapping, Pen and touch, and Text', () => {
  assert.deepEqual([...page.matchAll(/<Part title="([^"]+)"/g)].map((m) => m[1]), ['Snapping', 'Pen and touch', 'Text']);
});

test('the Snapping hint is whole sentences, and names no keys on a phone', () => {
  const line = page.match(/id="snapping"[^>]*line=\{`([^`]*(?:`[^`]*)*?)`\} onChange/)?.[1] || page.match(/id="snapping"[^]*?onChange/)[0];
  assert.match(line, /Lines marks up with the ones beside them\./);
  assert.match(line, /phone \? '' : ' Shift\+S does the same\. Hold Alt to skip it once\.'/);
  assert.doesNotMatch(page, /Also the magnet button/);
});
