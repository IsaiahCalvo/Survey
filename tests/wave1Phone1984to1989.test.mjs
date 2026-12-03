// Wave 1 phone fixes (#1984 phone half, #1985, #1986, #1989) and #1988.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { phoneActiveGroup, phoneFiveGroups, phoneMeasureKinds, toolToGroup } from '../src/mobile/mobileFiveGroups.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const chrome = read('src/mobile/MobilePdfViewerChrome.jsx');

test('#1984: phone Share sits at the top bar right end, in its own group; More drops the exports', () => {
  const at = chrome.indexOf('<div className="mobile-pdf-header__share">');
  assert.ok(at > chrome.indexOf('className="mobile-pdf-header__history"'), 'after undo and redo');
  assert.match(chrome.slice(at, at + 400), /<ExportMenu\s+triggerIcon="share"/);
  assert.match(chrome, /data-share-right=\{shareExportOne \? 'true' : undefined\}/);
  const css = read('src/mobile/mobilePdfViewer.css');
  assert.match(css, /\.mobile-pdf-header__share \{\s*position: absolute;\s*right: 7px;/);
  assert.match(css, /\.mobile-pdf-header\[data-share-right='true'\] \.mobile-pdf-header__history \{\s*right: calc\(7px \+ var\(--mobile-control-h\) \+ 4px\);/);
  assert.match(chrome, /const \[exportsInShare\] = useState\(\(\) => isFeatureOn\('share-export-one'\)\);/);
  const more = chrome.slice(chrome.indexOf('aria-label="More document options">'));
  assert.ok(more.indexOf('{!exportsInShare && (') < more.indexOf('Export annotated PDF'));
});

test('#1985: the phone page pill chevron opens the View card from the same body as the desktop', () => {
  assert.match(chrome, /\{viewCard \? \(\s*<ViewStripMenu\s+phone/);
  const shell = read('src/AppShell.jsx');
  assert.match(shell, /const buildRailFooterParts = \(api\) => \{/);
  assert.match(shell, /viewCard=\{viewStripEnabled && bottomToolbarApi \? \(\) => buildRailFooterParts\(bottomToolbarApi\)\.viewCardBody\(\{ withSnapping: true \}\) : null\}/);
  assert.match(shell, /\{labelled && !withSnapping \? null : snapContentEnabled \? \(/);
  const menu = read('src/components/ViewStripMenu.jsx');
  assert.match(menu, /\{phone && drawer \? createPortal\(drawer, document\.body\) : drawer\}/);
  const css = read('src/components/ViewStripMenu.css');
  assert.match(css, /\.view-drawer\[data-phone='true'\] \{\s*position: fixed;/);
  assert.match(css, /\.view-drawer\[data-phone='true'\]\[data-phase='open'\] \{\s*animation: sv-menu-in var\(--motion-menu\) var\(--ease-out\);/);
  // A card a view button opens stays on screen when there is no room left of the card.
  assert.match(read('src/components/RailFlyout.jsx'), /if \(railRect\.left - gap - width < 8\) \{/);
});

const GROUPS = {
  draw: { label: 'Draw', tools: [{ id: 'pen' }, { id: 'highlighter' }, { id: 'eraser' }, { id: 'ruler', toggle: true }] },
  shape: { label: 'Shapes', tools: ['rect', 'ellipse', 'polygon', 'cloud', 'polyline', 'line', 'arrow', 'counter', 'measure'].map((id) => ({ id })) },
  review: { label: 'Text', tools: ['text', 'callout', 'stamp', 'image', 'camera', 'hyperlink', 'area-redact', 'pin', 'snapshot', 'signature', 'sticky-note', 'equation', 'audio-note', 'mystery'].map((id) => ({ id })) },
};

test('#1986: the phone rail gets the desktop five groups, every tool kept', () => {
  const five = phoneFiveGroups(GROUPS);
  assert.deepEqual(Object.keys(five), ['draw', 'shape', 'review', 'measure', 'insert']);
  assert.deepEqual(five.shape.tools.map((t) => t.id), ['rect', 'ellipse', 'polygon', 'cloud', 'polyline', 'line', 'arrow']);
  assert.deepEqual(five.review.tools.map((t) => t.id), ['text', 'callout', 'area-redact', 'mystery']);
  assert.deepEqual(five.insert.tools.map((t) => t.id), ['sticky-note', 'pin', 'camera', 'image', 'hyperlink', 'audio-note', 'equation', 'snapshot', 'signature', 'stamp']);
  assert.deepEqual(five.measure.tools.map((t) => t.id), ['measure-scale', 'measure-length', 'measure-perimeter', 'measure-area', 'counter']);
  assert.equal(five.measure.armsGroup, true);
  assert.deepEqual(phoneMeasureKinds({ depth: true, angle: true }).map((k) => k.measureKind), ['scale', 'length', 'polylength', 'perimeter', 'area', 'wallArea', 'volume', 'angle']);
  const map = toolToGroup(five);
  assert.equal(phoneActiveGroup('line', { fiveGroups: true, measureMode: 'length', map }), 'measure');
  assert.equal(phoneActiveGroup('counter', { fiveGroups: true, map }), 'measure');
  assert.equal(phoneActiveGroup('sticky-note', { fiveGroups: true, map }), 'insert');
  assert.equal(phoneActiveGroup('line', { fiveGroups: true, map }), 'shape');
  assert.equal(phoneActiveGroup('counter', { fiveGroups: false, map: toolToGroup(GROUPS) }), 'shape');
  // The rail wires it behind the flag, the Ruler going to Measure.
  assert.match(chrome, /const \[toolGroupsFiveOn\] = useState\(\(\) => isFeatureOn\('tool-groups-five'\)\);/);
  assert.match(chrome, /\{Object\.entries\(railGroupsBase\)\.map\(\(\[groupId, group\]\) => \(/);
  assert.match(chrome, /if \(group\?\.armsGroup\) \{ armFiveGroup\(groupId\); return; \}/);
  assert.match(chrome, /bottomToolbarApi\?\.armToolGroup\?\.\(groupId\);/);
});

test('#1989: the phone shows the marker tap card with an answered count and Expand', () => {
  const bar = read('src/components/SelectionQuickBar.jsx');
  assert.match(bar, /const markerLineMax = phone \? 0 : MARKER_CARD_LINE_MAX;/);
  assert.match(bar, /const markerCard = markerTapCardOn && items\.length === 1 && markerIds\.length === 1/);
  assert.doesNotMatch(bar, /markerTapCardOn && !phone/);
  assert.match(bar, /\{phone \? `\$\{markerCard\.answered\}\/\$\{markerCard\.lines\.length\}` :/);
});

test('#1988: a press outside an open pin card closes it; pins, cards and menus are left alone', () => {
  const host = read('src/components/pins/PagePinsHost.jsx');
  assert.match(host, /document\.addEventListener\('pointerdown', onPointerDown, true\);/);
  assert.match(host, /if \(!getPagePinsState\(\)\.openId\) return;/);
  assert.match(host, /closest\?\.\('\[data-pin-card\], \[data-page-pin-anchor\], \[role="menu"\], \[role="listbox"\]'\)/);
  assert.match(host, /setPagePinsState\(\{ openId: null \}\);/);
});
