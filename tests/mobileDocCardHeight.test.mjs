import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HUB_CSS = readFileSync(new URL('../src/home/hub.css', import.meta.url), 'utf8');

test('Issue #1904: mobile Documents list rows grow with extra lines instead of pinning to a fixed height', () => {
  const match = HUB_CSS.match(/\.survey-hub \.documents-mobile-list \.mobile-doc-card \{([^}]*)\}/);
  assert.ok(match, 'expected .survey-hub .documents-mobile-list .mobile-doc-card rule in hub.css');
  const body = match[1];
  assert.match(body, /\bheight:\s*auto\s*;/, 'mobile document rows must allow height: auto so sheet + marks lines do not overflow onto the next title');
  assert.doesNotMatch(body, /\bheight:\s*var\(--mobile-list-card-h\)/, 'mobile document rows must not override height back to a fixed height');
});
