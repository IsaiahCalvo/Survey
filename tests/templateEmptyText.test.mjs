import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { templateEmptyState } from '../src/home/templateEmptyText.js';

test('no modules: the button adds a module, not a category', () => {
  assert.equal(templateEmptyState(0).line, 'No modules yet');
  assert.equal(templateEmptyState(0).actionLabel, 'Add a module');
});
test('a module with no categories: the button adds a category', () => {
  assert.equal(templateEmptyState(2).line, 'No Categories yet');
  assert.equal(templateEmptyState(2).actionLabel, 'Add a category');
});
test('Add category waits for a module: before one it did nothing', () => {
  const src = fs.readFileSync(new URL('../src/home/TemplatesEditor.jsx', import.meta.url), 'utf8');
  assert.match(src, /\{orderedMods\.length > 0 && <div className="hub-section-head"/);
});
