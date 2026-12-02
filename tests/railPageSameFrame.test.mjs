// KAL-863 (Codex recheck, finding 6): with Fit page on desktop, the page's
// glide started three frames after the left panel's slide, a beat behind.
// A side panel's occluder flip is measured at once (no frame wait), the side
// room lands in the same task, and the band re-fit starts right away.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/PdfjsViewerContainer.jsx', import.meta.url), 'utf8');

test('the occluder observer measures at once, not next frame', () => {
  assert.match(src, /const measureNow = \(\) => \{\s*if \(raf\) cancelAnimationFrame\(raf\);\s*measure\(true\);\s*\};/);
  assert.match(src, /new MutationObserver\(measureNow\)/);
});

test('a measure taken at once applies the side room and re-fits in the same task', () => {
  assert.match(src, /if \(now\) \{[\s\S]{0,600}?flushSync\(\(\) => syncSideRoom\(\)\);\s*refitForBand\(\);\s*requestCentre\(\);\s*\} else \{\s*syncSideRoom\(\);\s*requestAnimationFrame\(\(\) => \{ refitForBand\(\); requestCentre\(\); \}\);/);
});
