import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  CONTENT_TYPE_COLORS,
  getContentTypeIconColor,
} from '../src/utils/contentTypeColors.js';

// DELIBERATE ASSERTION CHANGE (KAL-1053): the hues were fixed for dark mode and
// too pale on white. They are names now, with a value for each mode.
test('documents, projects, and templates keep their own colour in dark and light', () => {
  assert.deepEqual(CONTENT_TYPE_COLORS, {
    document: 'var(--content-doc)',
    project: 'var(--accent)',
    template: 'var(--content-template)',
  });
  assert.equal(getContentTypeIconColor('document'), 'var(--content-doc)');
  assert.equal(getContentTypeIconColor('other', 'currentColor'), 'currentColor');
  const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
  for (const [name, dark, light] of [['doc', '#7ab7e6', '#2f6aa3'], ['template', '#c293e6', '#7d4fa8']]) {
    const values = [...css.matchAll(new RegExp(`--content-${name}:\\s*(#[0-9a-f]{6})`, 'g'))].map((m) => m[1]);
    assert.deepEqual(values, [dark, light]);
  }
});
