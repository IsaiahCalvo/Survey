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
  // Codex recheck4 (390 wide): a timer alone cut the slide at 183 ms of 200.
  // The panel goes when its own slide finishes; the timer is a backstop.
  assert.match(rail, /const RAIL_PANEL_SLIDE_BACKSTOP_MS = 300;/);
  assert.match(rail, /const slide = railPanelElRef\.current\?\.getAnimations\?\.\(\)\s*\.find\(\(animation\) => animation\.animationName === 'surveyRailCollapse'\);/);
  assert.match(rail, /slide\?\.finished\?\.then\(end, \(\) => \{\}\);/);
  assert.match(rail, /timer = window\.setTimeout\(end, RAIL_PANEL_SLIDE_MS \+ \(slide \? RAIL_PANEL_SLIDE_BACKSTOP_MS : 2 \* \(1000 \/ 60\)\)\);/);
  assert.match(rail, /const end = \(\) => \{ if \(live\) setRailPanelLeaving\(false\); \};/);
  assert.match(rail, /return \(\) => \{ live = false; window\.cancelAnimationFrame\(frame\); window\.clearTimeout\(timer\); \};/);
  assert.match(rail, /railPanelElRef\.current = el;/);
  assert.match(rail, /railPanelLeaving \? `surveyRailCollapse 0\.2s \$\{PANEL_EASE\} forwards`/);
  assert.match(rail, /const PANEL_EASE = 'cubic-bezier\(0\.33, 1, 0\.68, 1\)';/);
  // Reduce motion: no slide, so the panel goes at once instead of after the timer.
  assert.match(rail, /if \(prefersReducedMotion\(\)\) \{\s*setRailPanelLeaving\(false\);\s*return undefined;\s*\}\s*setRailPanelLeaving\(true\);/);
});
