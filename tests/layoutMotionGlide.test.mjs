/**
 * Owner 2026-12-02 (Nightly): "when I open up the left rail, it makes the page
 * jump to the right ... and the scroll bars show ... the annotation history
 * and sync status get shoved ... the keyboard shortcuts and the show or hide
 * toolbars just jump down ... nothing should get pushed or shoved abruptly."
 *
 * Intended:
 *   - the rail foot (sync, History, faces, Toolbars, Keyboard shortcuts,
 *     pinned tools) glides from its old place to its new one with the panel;
 *     a thing that changes shape on the way (dot to pill, column to row) also
 *     fades in;
 *   - while a panel's open/close moves the page, text layers and thumbnails
 *     wait and the page's scroll bars stay hidden;
 *   - with the pdf.js viewer in Nightly, only the viewer's own band re-fit
 *     moves the page (it glides); the older PDFViewer refit that snapped the
 *     zoom a frame earlier stays off;
 *   - that glide does not skip ahead over a slow frame.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { railFootFlipFrames, RAIL_FOOT_FLIP_MS } from '../src/sidebar/railFootFlip.js';
import {
  holdViewersForLayoutMotion,
  isLayoutMotionQuiet,
  LAYOUT_MOTION_HOLD_MS,
} from '../src/utils/viewerMotion.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('a foot button that only moves glides from its old place, no fade', () => {
  const frames = railFootFlipFrames({ left: 8, top: 747, width: 32, height: 40 }, { left: 8, top: 811, width: 32, height: 40 });
  assert.deepEqual(frames, [
    { transform: 'translate(0px, -64px)' },
    { transform: 'translate(0px, 0px)' },
  ]);
});

test('the sync dot growing into the sync pill moves centre to centre and fades in', () => {
  const frames = railFootFlipFrames({ left: 18, top: 818, width: 12, height: 12 }, { left: 115, top: 868, width: 90, height: 24 });
  assert.equal(frames.length, 2);
  assert.equal(frames[0].opacity, 0);
  assert.equal(frames[1].opacity, 1);
  assert.match(frames[0].transform, /^translate\(-136px, -56px\)$/);
});

test('nothing to do when a thing stays put', () => {
  assert.equal(railFootFlipFrames({ left: 8, top: 10, width: 30, height: 30 }, { left: 8.2, top: 10, width: 30, height: 30 }), null);
  assert.equal(railFootFlipFrames(null, { left: 0, top: 0, width: 1, height: 1 }), null);
});

test('the foot glides on the panel slide time', () => {
  assert.equal(RAIL_FOOT_FLIP_MS, 200);
  const css = read('../src/styles.css');
  assert.match(css, /\.left-rail__panel \{\s*animation: leftRailPanelIn 200ms/);
});

test('every foot control is marked for the glide, in both footers', () => {
  const src = read('../src/PDFSidebar.jsx');
  for (const name of ['toolbars', 'shortcuts', 'pins']) {
    assert.equal((src.match(new RegExp(`data-rail-flip="${name}"`, 'g')) || []).length, 1, name);
  }
  for (const name of ['history', 'presence']) {
    assert.equal((src.match(new RegExp(`data-rail-flip="${name}"`, 'g')) || []).length, 2, name);
  }
  // Owner 2026-12-08: the sync chip left the foot; its dot rides on your
  // picture (PresenceAvatars ownBadge), which glides with the faces.
  assert.equal((src.match(/data-rail-flip="sync"/g) || []).length, 0, 'sync');
  assert.equal((src.match(/ownBadge=\{/g) || []).length, 2, 'sync dot on your picture, in both footers');
  assert.match(src, /<RailFootFlip watch=\{isCollapsed\}/);
});

test('the rail buttons over the foot hold still while a panel is open', () => {
  const src = read('../src/PDFSidebar.jsx');
  assert.match(src, /showFooter && !isCollapsed \? `calc\(8px \+ var\(--rail-foot-hold, \$\{documentId \? RAIL_FOOT_KEEPS : RAIL_FOOT_KEEPS_NO_HISTORY\}px\)\)` : '8px'/);
  // Your picture sits 8px over the rail's foot in the stack, as in the band.
  assert.match(src, /padding: '10px 6px 8px'/);
});

test('the save dot on your picture leaves the face centre free for the people list', () => {
  // Dec 8 CI: a 20px dot target covered the face's centre, so a click on your
  // picture opened the save details instead of the people list (Spotlight E2E).
  const avatars = read('../src/components/PresenceAvatars.jsx');
  const num = (name) => Number(avatars.match(new RegExp(`const ${name} = (\\d+);`))[1]);
  const face = num('FACE');
  const box = num('OWN_BADGE_BOX');
  const at = face / 2 + (face / 2) / Math.SQRT2 - box / 2;
  assert.ok(at > face / 2, `badge box starts at ${at}px, past the face centre ${face / 2}px`);
  const chip = read('../src/components/SyncStatusChip.jsx');
  assert.match(chip, new RegExp(`width: '${box}px',\\s*height: '${box}px'`));
  // On touch the rail's 44px button zones would spread it over the face.
  const touch = read('../src/styles/touchTargets.css');
  for (const m of touch.matchAll(/\[data-chrome-rail\]:not\(\[data-presence-footer='expanded'\]\) :is\(button, \[role='button'\]\)([^{]*)\{/g)) {
    assert.match(m[1], /:not\(\[data-sync-badge\]\)/);
  }
});

test('on a touch screen the save dot takes no taps; the people list carries the save row', () => {
  // Dec 8 CI: Chrome moved a tablet tap meant for your face onto the nearby
  // dot, so the people list never opened (Spotlight E2E, tablet).
  const touch = read('../src/styles/touchTargets.css');
  const tier2 = touch.slice(touch.indexOf('@media screen and (min-device-width: 600px) and (min-device-height: 600px) and (pointer: coarse) {'));
  assert.match(tier2.slice(0, tier2.indexOf('\n}\n')), /\[data-presence-own-badge\] \{\s*pointer-events: none;/);
  const avatars = read('../src/components/PresenceAvatars.jsx');
  assert.match(avatars, /\{ownBadgeRow && coarsePointer && ownBadgeRow\}/);
  const sidebar = read('../src/PDFSidebar.jsx');
  assert.equal((sidebar.match(/ownBadgeRow=\{syncFooter && \(\s*<SyncStatusChip[^>]*\blistRow\b/g) || []).length, 2, 'save row in both footers');
  const chip = read('../src/components/SyncStatusChip.jsx');
  assert.match(chip, /if \(listRow\) \{/);
  assert.match(chip, /data-presence-sync-row=\{state\}/);
  assert.match(chip, /aria-label="Retry now"[\s\S]*onClick=\{\(\) => \{ void handleManualClick\(\); \}\}/);
});

test('a panel opening or closing holds the viewers for the motion', () => {
  assert.equal(isLayoutMotionQuiet(), false);
  holdViewersForLayoutMotion();
  assert.equal(isLayoutMotionQuiet(), true);
  assert.ok(LAYOUT_MOTION_HOLD_MS >= 400 && LAYOUT_MOTION_HOLD_MS <= 600);
  const sidebar = read('../src/PDFSidebar.jsx');
  assert.match(sidebar, /holdViewersForLayoutMotion\(\)/);
  const pages = read('../src/sidebar/PagesPanel.jsx');
  assert.match(pages, /await viewersMoving/);
});

test('the page scroll bars stay hidden while a panel moves the page', () => {
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  assert.match(src, /if \(!isLayoutMotionQuiet\(\)\) showThenFade\(\);/);
  assert.match(src, /resized && maxScroll > 0 && !isLayoutMotionQuiet\(\)/);
});

test('Nightly: the old left-rail refit that snapped the zoom stays off', () => {
  const src = read('../src/PDFViewer.jsx');
  assert.match(src, /const \[leftRailRefitByViewerFlag\] = useState\(\(\) => isFeatureOn\('one-look'\)\)/);
  assert.match(src, /if \(leftRailRefitByViewer\) return;/);
});

test('the band glide carries on over a slow frame instead of skipping ahead', () => {
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  assert.match(src, /stallSafe: true,/);
  // Not in Safari beside a slide: there the slide itself waits (safariFirstFrames.js).
  assert.match(src, /if \(a\.stallSafe && !\(a\.slide && isWebKit\(\)\) && Number\.isFinite\(a\.lastNow\) && now - a\.lastNow > ELASTIC_STALL_MS\)/);
});

test('phone hub tabs: the new panel fades in instead of swapping in one frame', () => {
  const src = read('../src/PDFSidebar.jsx');
  assert.match(src, /<div ref=\{hubPanelBodyRef\}/);
  assert.match(src, /body\.animate\(\[\{ opacity: 0 \}, \{ opacity: 1 \}\], \{ duration: HUB_TAB_FADE_MS/);
  assert.match(src, /HUB_STANDALONE_TABS\.has\(previous\) \|\| HUB_STANDALONE_TABS\.has\(activeTab\)/);
});

test('search panel: the status row holds its place before the first key press', () => {
  const css = read('../src/sidebar/searchTextPanel.css');
  assert.match(css, /\.search-text-panel__status\[hidden\] \{[^}]*display: flex;[^}]*visibility: hidden;/);
  const src = read('../src/sidebar/SearchTextPanel.jsx');
  assert.doesNotMatch(src, /!typedQuery && <div style=\{\{ height: '12px' \}\} \/>/);
});

test('review fixes: hold is not cut short by the glide scroll, and is bounded overall', async () => {
  const src = read('../src/utils/viewerMotion.js');
  assert.match(src, /const mark = \(\) => \{ motion\.at = Math\.max\(motion\.at, now\(\)\); \};/);
  assert.match(src, /const deadline = options\.deadline \?\? now\(\) \+ \(options\.maxMs \?\? TEXT_LAYER_STILL_WAIT_MS\);/);
  assert.match(src, /document\.dispatchEvent\(new CustomEvent\(LAYOUT_MOTION_EVENT\)\)/);
});

test('review fixes: no hold under reduced motion or in a tab behind; bars already up fade', () => {
  const sidebar = read('../src/PDFSidebar.jsx');
  assert.match(sidebar, /heldForCollapsedRef\.current !== null && tabActive !== false && !prefersReducedMotion\(\)\) holdViewersForLayoutMotion\(\)/);
  const viewer = read('../src/components/PdfjsViewerContainer.jsx');
  assert.match(viewer, /document\.addEventListener\(LAYOUT_MOTION_EVENT, onLayoutMotion\)/);
  assert.match(viewer, /document\.removeEventListener\(LAYOUT_MOTION_EVENT, onLayoutMotion\)/);
});

test('review fixes: a thumbnail cancelled while it waits never renders or lands', () => {
  const pages = read('../src/sidebar/PagesPanel.jsx');
  assert.match(pages, /if \(!isMountedRef\.current \|\| cancelled\) return;/);
  assert.match(pages, /isMountedRef\.current && !cancelled && thumbnailResult/);
  assert.match(pages, /activeTasksRef\.current\.get\(pageNumber\)\?\.cancel === cancelAuth/);
});

test('review fixes: reversing mid-glide starts from where things are drawn', () => {
  const flip = read('../src/sidebar/RailFootFlip.jsx');
  assert.match(flip, /cancelFlips\(node\);\s*const frames = railFootFlipFrames\(from, node\.getBoundingClientRect\(\)[,)]/);
  assert.match(flip, /inset\(-\$\{BAND_CLIP_REACH\}px/);
  const viewer = read('../src/components/PdfjsViewerContainer.jsx');
  assert.match(viewer, /const toWidth = flipFrom\.width \* \(s \/ \(before \* flipShownZ\)\);/);
  assert.match(viewer, /const z = \(before \* flipShownZ\) \/ s;/);
});
