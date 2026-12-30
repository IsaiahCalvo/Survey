import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { swatchRingColour, whiteSwatchEdge } from '../src/utils/quickStylePresets.js';

// KAL-1065: in light mode the white dot of the side panel stood on a white
// panel with a white ring, so nothing showed but its check.
test('white takes an edge and a ring the light panel shows, colours keep their own', () => {
  for (const white of ['#FFFFFF', '#fff', '#f4f4f6']) {
    assert.equal(whiteSwatchEdge(white), ' has-light-edge');
    assert.equal(swatchRingColour(white), `var(--swatch-ring-for-white, ${white})`);
  }
  for (const own of ['#FFFF00', '#FF0000', '#22c55e']) {
    assert.equal(whiteSwatchEdge(own), '');
    assert.equal(swatchRingColour(own), own);
  }
  assert.equal(swatchRingColour('#000000'), 'var(--swatch-ring-for-dark, #000000)');
});

test('each theme lifts only the ring it would lose', () => {
  const css = readFileSync(new URL('../src/styles/swatches.css', import.meta.url), 'utf8');
  assert.match(css, /:root \{ --swatch-ring-for-dark: #d7dce5; \}/);
  assert.match(css, /html\[data-theme='light'\] \{ --swatch-ring-for-dark: initial; --swatch-ring-for-white: var\(--border-strong\); \}/);
});
