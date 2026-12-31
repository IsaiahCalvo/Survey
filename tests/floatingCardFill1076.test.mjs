// KAL-1076: in dark, --border and --surface-3 are the same grey. A menu or card
// painted --surface-3 lost its edge, its lines, and the fill of its chosen row.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const files = readdirSync('src', { recursive: true }).map((name) => `src/${name}`).filter((name) => name.endsWith('.css'));

test('no floating menu or card is painted the grey of its own lines', () => {
  const found = [];
  for (const file of files) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, name, rule] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/box-shadow:\s*var\(--shadow-popover\)/.test(rule) && /border:[^;]*var\(--border\)/.test(rule) && /background(-color)?:\s*var\(--surface-3\)/.test(rule)) found.push(`${file}: ${name.trim()}`);
    }
  }
  assert.deepEqual(found, []);
});

test('the bars of a folder list that is loading are blocks, so they show', () => {
  assert.match(readFileSync('src/components/SheetSyncButton.css', 'utf8'), /\.sheet-sync-skeleton \{\s*display: block;/);
});
