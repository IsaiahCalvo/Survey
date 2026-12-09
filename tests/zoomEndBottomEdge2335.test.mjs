// #2335 (Codex, Dec 8): zooming out at the bottom of the last page with a
// desktop pinch or Ctrl-wheel dropped the page 21-46 px in the frame the zoom
// committed. The live preview shows the page rubber-banded past the bottom
// edge (rubberClamp), the commit puts it at the edge, and nothing eased the
// difference away unless the scale itself had passed a zoom limit. Now that
// difference goes into the same leftover a zoom-limit pinch uses and springs
// home. Checked in Chromium (order-pages.pdf, 1280x800): the commit frame
// holds still, then the page springs to the edge.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rubberClamp } from '../src/utils/elasticEdges.js';

const src = fs.readFileSync(new URL('../src/components/PdfjsViewerContainer.jsx', import.meta.url), 'utf8');
const commit = src.slice(src.indexOf('const commitGesture = useCallback('));
const commitBody = commit.slice(0, commit.indexOf('}, [releaseElastic, resolveGesturePreview'));

test('a desktop pinch whose shown spot differs from the committed one makes a leftover', () => {
  assert.match(commitBody, /const shownDrift = Boolean\(g\.elasticZoom\) && \(/);
  assert.match(commitBody, /Math\.abs\(preview\.shownX - \(preview\.committedAnchorX - preview\.left\)\) > 0\.5/);
  assert.match(commitBody, /Math\.abs\(preview\.shownY - \(preview\.committedAnchorY - preview\.top\)\) > 0\.5/);
  assert.match(commitBody, /if \(g\.elastic \|\| easingUnder \|\| shownDrift \|\| \(g\.elasticZoom &&/);
});

test('past the bottom edge the shown and committed spots differ; inside the range they match', () => {
  const H = 800;
  const maxTop = 3451;
  // Zooming out at the bottom: the point under the pointer asks for a scroll
  // past the new, shorter range.
  const free = maxTop + 60;
  const committedTop = Math.min(Math.max(0, free), maxTop);
  const shownTop = rubberClamp(free, 0, maxTop, H);
  const drift = shownTop - committedTop;
  assert.ok(drift > 0.5, `rubber band shows ${drift.toFixed(2)} px past the edge`);
  assert.ok(drift < 60, 'the rubber band resists, it never shows the whole overshoot');
  // An ordinary pinch inside the scroll range: no leftover, nothing changes.
  const inside = 1200;
  assert.ok(Math.abs(rubberClamp(inside, 0, maxTop, H) - inside) <= 0.5);
});
