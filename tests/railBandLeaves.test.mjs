// KAL-863 (Gemini recheck, finding 8): the left rail's close must not jump.
// (a) the one-row band leaves with the panel: an empty copy covers the
//     panel's foot and shrinks back to the rail's edge on the slide;
// (b) the band-centre glide keeps the page's scroll bars hidden to its end;
// (c) the round History button's plate shows the hover and press fills.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('closing keeps an empty band copy over the leaving panel, taking no room', () => {
  const src = read('../src/PDFSidebar.jsx');
  assert.match(src, /showFooter && isCollapsed && !mobileMode && panelLeaving && \(\s*<div data-presence-footer="leaving" aria-hidden="true" inert style=\{\{\s*display: 'none',/);
  // The live band is still only drawn open.
  assert.match(src, /showFooter && !isCollapsed && \(\s*<div data-chrome-rail="true" data-presence-footer="expanded"/);
});

test('RailFootFlip measures the band and pulls its copy back to the rail edge', () => {
  const flip = read('../src/sidebar/RailFootFlip.jsx');
  assert.match(flip, /boxes\.bandRect = band\.getBoundingClientRect\(\)/);
  assert.match(flip, /this\.leavingBand = this\.props\.watch && before\.bandRect \? before\.bandRect : null;/);
  // The copy mounts one commit later (panelLeaving is set in a layout
  // effect): the next update with no snapshot draws it.
  assert.match(flip, /if \(!before && this\.leavingBand\) \{\s*if \(this\.props\.watch\) this\.drawLeavingBand\(this\.props\.rootRef\?\.current\);\s*else this\.leavingBand = null;/);
  assert.match(flip, /root\?\.querySelector\?\.\('\[data-presence-footer="leaving"\]'\)/);
  // No room taken: as tall as the band, pulled up over the panel's foot.
  assert.match(flip, /height: `\$\{h\}px`,\s*marginTop: `\$\{-h\}px`/);
  // Only the panel's part is covered, and it shrinks to the rail edge.
  assert.match(flip, /\{ clipPath: `inset\(0px 0px 0px \$\{railW\}px\)` \},\s*\{ clipPath: `inset\(0px \$\{Math\.round\(w - railW\)\}px 0px \$\{railW\}px\)` \}/);
  assert.match(flip, /fill: 'forwards'/);
});


test('the band-centre glide holds the scroll bars for its whole length', () => {
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  assert.match(src, /cancelCentreGlide\(\);\s*(?:\/\/[^\n]*\n\s*)*holdViewersForLayoutMotion\(PAGE_GLIDE_MS \+ 50\);\s*let glide = null;/);
  assert.match(src, /import \{ PAGE_GLIDE_MS, startPageGlide \} from '\.\.\/utils\/pageScrollGlide\.js';/);
});

test('the round History plate takes the hover and press fills under one-look', () => {
  assert.match(read('../src/PDFSidebar.jsx'), /<span className="history-round-plate" style=\{\{/);
  const css = read('../src/styles/states.css');
  assert.match(css, /\.chrome-icon-btn:not\(:disabled\):hover:not\(:active\) > \.history-round-plate \{\s*background-color: var\(--hover\) !important;/);
  assert.match(css, /\.chrome-icon-btn:not\(:disabled\):active > \.history-round-plate \{\s*background-color: var\(--pressed\) !important;\s*transition-duration: 0s !important;/);
  assert.match(css, /\.chrome-icon-btn > \.history-round-plate \{\s*transition: var\(--state-all\) !important;/);
});

// Codex browser run (Dec 2): the copy covered the strip, but the leaving
// panel's own box still grew 41px on the first close frame (690 -> 731 at
// 1280 wide). It keeps its pre-close height for the slide (mounted check:
// tests/railPanelKeepsHeight.test.mjs).
test('RailFootFlip holds the leaving panel at its pre-close height', () => {
  const flip = read('../src/sidebar/RailFootFlip.jsx');
  assert.match(flip, /const PANEL_SELECTOR = '\.left-rail__panel';/);
  assert.match(flip, /const panel = this\.props\.watch \? root\?\.querySelector\?\.\(PANEL_SELECTOR\) : null;\s*if \(panel\) boxes\.panelHeight = panel\.getBoundingClientRect\(\)\.height;/);
  assert.match(flip, /if \(prevProps\.watch !== this\.props\.watch\) this\.leavingPanelHeight = this\.props\.watch \? before\?\.panelHeight : 0;\s*this\.holdPanelHeight\(\);/);
  assert.match(flip, /panel\.style\.height = `\$\{height\}px`;/);
  assert.match(flip, /this\.heldPanel\.style\.height = '';/);
});

test('scrollbar reveals wait for the active band glide even if the timed hold expired', () => {
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  assert.match(src, /bandCentreGlideRef\.current \|\| elasticRef\.current\?\.stallSafe/);
  assert.match(src, /if \(isBandMotionActive\(\)\) return;\s*if \(!isLayoutMotionQuiet\(\)\) showThenFade\(\);/);
  assert.match(src, /if \(resized && maxScroll > 0 && !isLayoutMotionQuiet\(\) && !isBandMotionActive\(\)\) showThenFade\(\);/);
  assert.match(src, /isBandMotionActive=\{isBandMotionActive\}/);
});

test('the foot buttons keep their spot when a panel opens: one hold, never two', () => {
  const src = readFileSync(new URL('../src/PDFSidebar.jsx', import.meta.url), 'utf8');
  // Two holds together (this spacer and --rail-foot-hold) lifted the buttons
  // 80px as a panel opened (QA 2026-12-27). railFootPictureStill checks the one left.
  assert.doesNotMatch(src, /data-rail-foot-room/);
  assert.match(src, /var\(--rail-foot-hold, /);
});
