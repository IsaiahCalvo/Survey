/**
 * Owner 2026-12-02: "nothing should get pushed or shoved abruptly ... we need
 * proper, smooth animations throughout the app."
 *
 * Intended:
 *   - the properties panel's floating card (Expand menu) slides 8px in from
 *     the right as it fades in, over --motion-panel, and leaves the same way a
 *     little faster; the leaving copy is found by nothing;
 *   - pinned, it docks over the viewer's right edge as a side panel (the
 *     viewer keeps its size and glides the page into the band) and slides out
 *     from under the right rail, instead of a 260px flex column that shrank
 *     the viewer in one frame;
 *   - the phone zoom menu, sheet dim and phone controls run on the suite
 *     motion tokens; a press lands at once.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MOTION_MS, exitMs } from '../src/utils/motion.js';
import { computeSideOverlayInsets } from '../src/utils/viewerSideOverlay.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const code = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const block = (css, selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `${selector} not found`);
  return css.slice(at, css.indexOf('}', at) + 1);
};

const panelJsx = read('src/components/SelectionPropertiesPanel.jsx');
const panelCss = code(read('src/components/SelectionPropertiesPanel.css'));

test('a panel leaves a little faster than it comes, and at once under reduced motion', () => {
  assert.equal(MOTION_MS.panelExit, 150);
  assert.ok(MOTION_MS.panelExit < MOTION_MS.panel);
  assert.equal(exitMs('panel', { matchMedia: () => ({ matches: false }) }), 150);
  assert.equal(exitMs('panel', { matchMedia: () => ({ matches: true }) }), 0);
  // CSS writes the same exit from the panel token, so reduced motion (0ms)
  // makes it 0 too.
  assert.equal(200 * 0.75, MOTION_MS.panelExit);
  assert.match(panelCss, /props-panel-out calc\(var\(--motion-panel\) \* 0\.75\) var\(--ease-in\) forwards/);
});

test('the floating card and the docked panel each have a presence, so one can leave while the other comes', () => {
  assert.match(panelJsx, /<MotionPresence open=\{Boolean\(aside && docked\)\} kind="panel" closingProps=\{LEAVING_PROPS\}>/);
  assert.match(panelJsx, /<MotionPresence open=\{Boolean\(aside && !docked\)\} kind="panel" closingProps=\{LEAVING_PROPS\}>/);
  assert.match(panelJsx, /return presences\(null\);/);
  // The copy that leaves carries none of the hooks the panel is found by.
  assert.match(panelJsx, /'data-properties-panel': undefined,\s*'data-properties-panel-docked': undefined,/);
  const presence = read('src/components/MotionPresence.jsx');
  assert.match(presence, /\.\.\.closingProps,\s*'data-motion-state': 'closing',/);
});

test('the card slides 8px and fades; the dock slides from under the rail; transform and opacity only', () => {
  const frames = [...panelCss.matchAll(/@keyframes (props-[\w-]+) \{([^\n]*)\}/g)];
  assert.deepEqual(frames.map((f) => f[1]).sort(), ['props-dock-aside', 'props-dock-home', 'props-dock-in', 'props-dock-out', 'props-panel-in', 'props-panel-out']);
  for (const [, name, body] of frames) {
    const props = [...body.matchAll(/([a-z-]+):/g)].map((m) => m[1]);
    for (const prop of props) assert.ok(['opacity', 'translate', 'transform'].includes(prop), `${name} animates ${prop}`);
  }
  assert.match(panelCss, /@keyframes props-panel-in \{ from \{ opacity: 0; translate: 8px 0; \} \}/);
  assert.match(panelCss, /@keyframes props-dock-in \{ from \{ translate: 100% 0; \} \}/);
  assert.match(block(panelCss, '.props-panel--glides'), /animation: props-panel-in var\(--motion-panel\) var\(--ease-out\);/);
  assert.match(panelCss, /@media \(prefers-reduced-motion: reduce\) \{\s*\.props-panel--glides,\s*\.props-panel--glides\[data-motion-state="closing"\] \{\s*animation: none;/);
  // The Signature and Stamp cards stand in the same place and move the same way, out as well as in.
  for (const file of ['src/components/SignatureCard.jsx', 'src/components/StampPickerCard.jsx']) {
    assert.match(read(file), /props-panel props-panel--glides/, file);
    assert.match(read(file), /<MotionPresence open=\{shown\} kind="panel" closingProps=\{LEAVING_PROPS\}>/, file);
    assert.match(read(file), /watchRightCardFrame\((phone|false), setFrame\)/, `${file}: beside the Survey panel, not over it`);
  }
  assert.match(read('src/components/SelectionPropertiesPanel.jsx'), /watchRightCardFrame\(false, setFrame\)/);
  assert.match(panelCss, /body:has\(\.pinned-dock-shell\.is-right:not\(\.is-phone\)\) \.props-panel:not\(\.props-panel--docked\) \{\s*--card-pins: -52px;/, 'and beside the pinned tools');
  // Beside the Survey panel by a transform, so it glides with it both ways.
  assert.match(panelCss, /transform: translateX\(calc\(var\(--card-slide, 0px\) \+ var\(--card-pins, 0px\)\)\);/);
  assert.match(read('src/SurveySpacesRail.jsx'), /publishChromeInset\('rightLanding', mobileMode \? '0px' : `\$\{isSurveyPanelCollapsed \? 48 : 48 \+ 320\}px`\);/);
});

test('the dock lies over the viewer as a side panel instead of taking 260px from it', () => {
  const host = read('src/components/PropertiesPanelDockHost.jsx');
  const dock = block(panelCss, '.props-panel-dock');
  assert.match(dock, /position: absolute;/);
  assert.match(dock, /right: 48px;/);
  assert.match(dock, /width: 260px;/);
  assert.match(dock, /overflow: hidden;/);
  assert.doesNotMatch(dock, /flex: 0 0 260px|min-width: 260px/);
  assert.match(host, /data-viewer-occluder=\{shown \? 'side' : undefined\}/);
  assert.match(host, /const occluderRef = useViewerSideOccluderRef\(\);/);
  assert.match(host, /const drawn = useStaysForExit\(shown, exitMs\('panel'\)\);/);
  assert.match(host, /holdViewersForLayoutMotion\(\);/);
});

test('the viewer counts the docked panel as covering its right 260px, so the band re-fit glides the page', () => {
  // 1440 wide window: left rail 48, right rail 48, the viewer between.
  const scroller = { left: 48, right: 1392, top: 90, bottom: 900 };
  const dock = { left: 1132, right: 1392, top: 54, bottom: 900 };
  assert.deepEqual(computeSideOverlayInsets(scroller, [dock]), { left: 0, right: 260 });
});

const phone = read('src/mobile/mobilePdfViewer.css');
const phoneSurvey = read('src/mobile/mobileSurveyPanel.css');

test('phone zoom menu: --motion-menu in, --motion-menu-exit out', () => {
  const open = block(phone, '.mobile-pdf-header__zoom-menu.is-open');
  assert.match(open, /clip-path var\(--motion-menu\) var\(--ease-out\)/);
  assert.match(block(phone, '.mobile-pdf-header__zoom-menu.is-open > *'), /transform var\(--motion-menu\) var\(--ease-out\)/);
  assert.match(block(phone, '.mobile-pdf-header__zoom-menu > *'), /transform var\(--motion-menu-exit\) var\(--ease-in\)/);
});

test('phone sheet dim fades in on --motion-dialog', () => {
  assert.match(phone, /\.mobile-pdf-sheet-backdrop \{\s*position: fixed;[^}]*animation: mobilePdfBackdropIn var\(--motion-dialog\) var\(--ease-out\);/);
});

test('phone controls: no hard-coded transition times or token fallbacks; presses land at once', () => {
  for (const [file, css] of [['mobilePdfViewer.css', phone], ['mobileSurveyPanel.css', phoneSurvey]]) {
    const rules = code(css);
    assert.doesNotMatch(rules, /var\(--(motion|state)-[\w-]+, [^)]*\)/, `${file}: a token with a fallback`);
    const timed = [...rules.matchAll(/(?:transition|animation)(?:-duration)?:[^;]*?\b(\d+(?:\.\d+)?)(ms|s)\b[^;]*;/g)]
      .filter((m) => Number(m[1]) > 0)
      // The sheet's panel-to-panel fade stays on useMobileSheetMotion's SHEET_SWAP_MS.
      .filter((m) => !/mobileSheetSwapIn[AB] 200ms/.test(m[0]));
    assert.deepEqual(timed.map((m) => m[0]), [], `${file}: raw times`);
  }
  const press = phone.slice(phone.indexOf('.mobile-pdf-tools__button:not([data-glyph-only]):not(:disabled):active,'));
  assert.match(press.slice(0, press.indexOf('}') + 1), /background: var\(--pressed\);\s*transition-duration: 0s;/);
  assert.match(block(phone, '.mobile-pdf-hub-tabs .mobile-pdf-hub-tab:not(:disabled):active > :is(svg, span[aria-hidden="true"])'), /transition-duration: 0s;/);
  // The last :active rule (an earlier one groups it with the button's layout).
  assert.match(phoneSurvey, /\.mobile-survey-check-btn:active \{\s*transform: scale\(0\.88\);\s*transition-duration: 0s;\s*\}/);
  assert.match(block(phoneSurvey, '.mobile-survey-sheet .mobile-survey-marker-toggle > svg'), /transition: transform var\(--motion-collapse\) var\(--ease-out\);/);
});
