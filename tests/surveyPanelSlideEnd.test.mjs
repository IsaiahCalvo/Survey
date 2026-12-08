// Dec 8 tester note on PR 2281: closing the Survey panel, its slide was cut at
// 75% (a timer started before the slide's first frame took the panel away),
// so the page's re-fit riding that slide lost its clock and settled the rest
// on its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('the closing Survey panel stays drawn for its whole slide, counted from the frame it starts', () => {
  const rail = read('../src/SurveySpacesRail.jsx');
  assert.match(rail, /const RAIL_PANEL_SLIDE_MS = 200;/);
  assert.match(rail, /const frame = window\.requestAnimationFrame\(\(\) => \{\s*timer = window\.setTimeout\(\(\) => setRailPanelLeaving\(false\), RAIL_PANEL_SLIDE_MS \+ 2 \* \(1000 \/ 60\)\);\s*\}\);/);
  assert.match(rail, /return \(\) => \{ window\.cancelAnimationFrame\(frame\); window\.clearTimeout\(timer\); \};/);
  assert.match(rail, /railPanelLeaving \? 'surveyRailCollapse 0\.2s ease forwards'/);
});
