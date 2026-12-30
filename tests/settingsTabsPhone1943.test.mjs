// #1943: on a phone the Settings tab strip hid Crash reports and Privacy past
// the right edge with no sign they were there, and cut "Subscription" mid-word.
// The strip now scrolls with faded edges (as Survey's other phone tab strips)
// and brings the chosen tab into view.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tabStripScrollLeft, scrollTabIntoStrip, TAB_STRIP_FADE_PX } from '../src/components/settingsTabStrip.js';

const css = readFileSync(new URL('../src/components/AccountSettings.css', import.meta.url), 'utf8');
const jsx = readFileSync(new URL('../src/components/AccountSettings.jsx', import.meta.url), 'utf8');

const phoneBlock = () => {
  const at = css.indexOf('@media (max-width: 640px)');
  assert.notEqual(at, -1, 'a max-width: 640px block exists');
  return css.slice(at, css.indexOf('/* Crash reports (crash hunt', at));
};

test('the phone strip scrolls with tabs sized to their labels, never clipped', () => {
  const block = phoneBlock();
  assert.match(block, /\.account-settings-sidebar \{[^}]*overflow-x:\s*auto/);
  assert.match(block, /\.account-settings-sidebar \{[^}]*justify-content:\s*flex-start/);
  const btn = block.slice(block.indexOf('.account-sidebar-btn {'));
  assert.match(btn, /flex:\s*0 0 auto/);
  assert.match(btn, /white-space:\s*nowrap/);
  assert.match(btn, /text-overflow:\s*clip/, 'no ellipsis cuts a label');
  assert.equal(css.includes('@media (max-width: 400px)'), false, 'the old 400px-only rule is gone');
});

test('the strip edges fade so hidden tabs show there is more', () => {
  const block = phoneBlock();
  assert.match(block, /mask-image:\s*linear-gradient\(to right, #000 calc\(100% - 36px\), transparent 100%\)/);
  assert.match(block, /-webkit-mask-image:/);
  const live = block.slice(block.indexOf('@supports (animation-timeline: scroll())'));
  assert.match(live, /var\(--account-tabs-fade-start\)/);
  assert.match(live, /var\(--account-tabs-fade-end\)/);
  assert.match(live, /animation-timeline:\s*scroll\(self inline\)/);
  assert.match(css, /@keyframes account-tabs-fade/);
  assert.match(css, /@property --account-tabs-fade-start/);
  assert.match(css, /@property --account-tabs-fade-end/);
  // The fade would fade the strip's bottom line too, so it moves to the content.
  assert.match(block, /\.account-settings-sidebar \{[^}]*border-bottom:\s*none/);
  assert.match(block, /\.account-settings-content \{[^}]*box-shadow:\s*inset 0 1px var\(--border\)/);
});

test('the stale five-tab comment is gone', () => {
  assert.equal(/Five tabs since Annotations/.test(css), false);
  assert.equal(/five equal fifths/.test(css), false);
  assert.match(css, /Up to seven tabs/);
});

test('Settings brings the chosen tab into the strip', () => {
  assert.match(jsx, /import \{ scrollTabIntoStrip \} from '\.\/settingsTabStrip\.js';/);
  assert.match(jsx, /className="account-settings-sidebar" ref=\{tabStripRef\}/);
  assert.match(jsx, /scrollTabIntoStrip\(strip, chosen, undefined, \{ glide \}\);\s*\}, \[activeTab\]\);/);
});

test('the strip leaves the whole edge fade clear of the chosen tab', () => {
  assert.match(css, new RegExp(`--account-tabs-fade-start: 0px; --account-tabs-fade-end: ${TAB_STRIP_FADE_PX}px;`));
});

test('a phone is told of no Shift or Alt key', () => {
  assert.match(jsx, /\{phone \? null : viewStripOn\s*\? ' Shift\+S also/);
  assert.match(jsx, /\{phone \? null : \(\s*<div className="account-pref-row" data-pref-row="snap-angle">/);
});

const strip = { scrollLeft: 0, clientWidth: 390, scrollWidth: 665 };

test('a tab already clear of the fades does not move the strip', () => {
  assert.equal(tabStripScrollLeft(strip, { offsetLeft: 70, offsetWidth: 90 }), null);
});

test('a tab past the right edge scrolls in, clear of the fade', () => {
  // A tab at 480..586 in a 390px strip.
  assert.equal(tabStripScrollLeft(strip, { offsetLeft: 480, offsetWidth: 106 }), 586 + TAB_STRIP_FADE_PX - 390);
});

test('the last tab scrolls to the end, never past it', () => {
  assert.equal(tabStripScrollLeft(strip, { offsetLeft: 596, offsetWidth: 69 }), 275);
});

test('a tab past the left edge scrolls back, and the first tab goes to 0', () => {
  const scrolled = { ...strip, scrollLeft: 275 };
  assert.equal(tabStripScrollLeft(scrolled, { offsetLeft: 310, offsetWidth: 100 }), 310 - TAB_STRIP_FADE_PX);
  assert.equal(tabStripScrollLeft(scrolled, { offsetLeft: 0, offsetWidth: 71 }), 0);
});

test('scrollTabIntoStrip measures from the boxes and sets scrollLeft', () => {
  const el = {
    scrollLeft: 0, clientWidth: 390, scrollWidth: 665,
    getBoundingClientRect: () => ({ left: 0, right: 390, width: 390 }),
  };
  const tab = { getBoundingClientRect: () => ({ left: 596, right: 665, width: 69 }) };
  assert.equal(scrollTabIntoStrip(el, tab), 275);
  assert.equal(el.scrollLeft, 275);
  assert.equal(scrollTabIntoStrip(el, { getBoundingClientRect: () => ({ left: 321, width: 69 }) }), null);
});
