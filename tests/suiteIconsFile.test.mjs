// KAL-1023: one icon file for the three suite apps. src/utils/suiteIcons.js is
// drawn from src/Icons.jsx; Walkthru and Plot keep byte-for-byte copies.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSuiteIcons, SUITE_ICONS_PATH, toGlyph } from '../scripts/build-suite-icons.mjs';

test('suiteIcons.js is drawn from Icons.jsx and is up to date', async () => {
  assert.equal(readFileSync(SUITE_ICONS_PATH, 'utf8'), await buildSuiteIcons(),
    'run node scripts/build-suite-icons.mjs');
});

test('every icon is plain markup in currentColor, one export each', () => {
  const lines = readFileSync(SUITE_ICONS_PATH, 'utf8').split('\n').filter((l) => l.startsWith('export '));
  assert.ok(lines.length > 200, `${lines.length} icons`);
  for (const line of lines) {
    const [, name, , body] = /^export const (icon[A-Z]\w*) = \{ box: '([-\d. ]+)', body: '(<g[^']*<\/g>)' \};$/.exec(line) ?? [];
    assert.ok(name, line.slice(0, 80));
    assert.doesNotMatch(body.replace(/<mask\b[^]*?<\/mask>/g, ''), /(fill|stroke)="#/, `${name} keeps a colour of its own`);
    assert.match(body, /currentColor/, `${name} takes the text colour`);
  }
});

test('an asset loses its prose and its own ink, but a mask keeps its black and white', () => {
  const { box, body } = toGlyph('<?xml version="1.0"?><!-- a note --><svg width="8" viewBox="0 0 9 9" fill="none"><title>T</title><mask id="m"><path fill="#fff" d="M0 0"/></mask>\n <path stroke="#1C274C" d="M1 1"/></svg>', 'x');
  assert.equal(box, '0 0 9 9');
  assert.equal(body, '<g fill="none"><mask id="m"><path fill="#fff" d="M0 0"/></mask><path stroke="currentColor" d="M1 1"/></g>');
});

test("an icon's own turn goes with it", () => {
  const { body } = toGlyph('<svg viewBox="0 0 24 24" fill="none" style="transform:rotate(180deg) scaleX(-1)"><path d="M1 1"/></svg>', 'x');
  assert.equal(body, '<g transform="translate(12 12) rotate(180) scale(-1 1) translate(-12 -12)" fill="none"><path d="M1 1"/></g>');
  assert.throws(() => toGlyph('<svg viewBox="0 0 24 24" style="transform:skew(3deg)"><path d="M1 1"/></svg>', 'x'), /teach/);
});
