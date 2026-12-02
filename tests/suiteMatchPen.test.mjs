// Nightly 'suite-match' (owner 2026-11-29): the pen-type pill holds
// "Calligraphy" whole, and the pen menu is Walkthru's size with no word cut.
// Flag off: the pill and the menu are exactly as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURE_FLAGS, isFeatureOn } from '../src/featureFlags.js';
import { SUITE_PEN_SLOT_WIDTH, slotDefinition } from '../src/utils/responsiveToolbar.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const STYLES = read('src/styles.css');
const PICKER = read('src/components/PenTypePicker.jsx');
const PICKER_CSS = read('src/components/PenTypePicker.css');
const DROPDOWN = read('src/components/AnnotationDropdown.jsx');

const token = (name) => {
  const match = STYLES.match(new RegExp(`${name}:\\s*([0-9.]+)px`));
  assert.ok(match, `${name} is declared`);
  return Number(match[1]);
};

// Measured at 11px / 600 with the pill's -0.01em letter-spacing (PIL, the
// fonts' own metrics): Geist (the suite look) 58.7px, Inter (a stand-in for
// the system UI font) 59.2px. A real browser measured "See-through" 64px
// where Inter reads 67px, so these are on the safe side.
const CALLIGRAPHY_PX = 59.2;
// "100%" with tabular figures, 11px / 600: Geist 29.2px, Inter 32px.
const HUNDRED_PERCENT_PX = 32;

function pillFixedWidth(previewPx) {
  // .chrome-pill: pad-l | preview | gap | label | gap | 9px chevron | pad-x
  return token('--chrome-field-pad-l') + previewPx + token('--chrome-gap')
    + token('--chrome-gap') + 9 + token('--chrome-field-pad-x');
}

test('the flag is a stable (rollout) flag and is off unless turned on', () => {
  assert.equal(FEATURE_FLAGS['suite-match']?.stage, 'rollout');
  assert.equal(isFeatureOn('suite-match', { storage: null, env: {} }), false);
  const store = (value) => ({ getItem: (key) => (key === 'survey.flag.suite-match' ? value : null) });
  assert.equal(isFeatureOn('suite-match', { storage: store('1'), env: { DEV: true } }), true);
  assert.equal(isFeatureOn('suite-match', { storage: store('0'), env: { VITE_RELEASE_CHANNEL: 'nightly' } }), false);
});

test('the pen pill token fits "Calligraphy" beside the sample and the chevron', () => {
  const sample = Number(PICKER_CSS.match(/\.pen-types__pill-sample\s*\{[^}]*width:\s*([0-9.]+)px/)[1]);
  assert.equal(sample, 22);
  assert.match(DROPDOWN, /<Icon name="chevronDown" size=\{9\}/);
  const room = token('--chrome-field-w-pen') - pillFixedWidth(sample);
  assert.ok(room >= CALLIGRAPHY_PX, `"Calligraphy" needs ${CALLIGRAPHY_PX}px, the pill leaves ${room}px`);
  // The old 90px (shared with the arrowhead pills) left it 33px: the bug.
  assert.ok(token('--chrome-field-w-arrowhead') - pillFixedWidth(sample) < CALLIGRAPHY_PX);
  assert.equal(token('--chrome-field-w-arrowhead'), 90, 'the shared arrowhead width is unchanged');
  assert.equal(SUITE_PEN_SLOT_WIDTH, token('--chrome-field-w-pen'), 'the tool bar plans with the same width');
});

test('the opacity pill token fits "100%" (and "Mixed") beside its 12px mark', () => {
  const room = token('--chrome-field-w-opacity') - pillFixedWidth(12);
  assert.ok(room >= HUNDRED_PERCENT_PX, `"100%" needs ${HUNDRED_PERCENT_PX}px, the pill leaves ${room}px`);
});

test('flag off: the pen pill keeps the arrowhead width and the old menu class', () => {
  assert.match(PICKER, /const \[suiteMatch\] = useState\(\(\) => isFeatureOn\('suite-match'\)\)/);
  assert.match(PICKER, /PEN_PILL_WIDTH = 'var\(--chrome-field-w-arrowhead\)'/);
  assert.match(PICKER, /SUITE_PEN_PILL_WIDTH = 'var\(--chrome-field-w-pen\)'/);
  assert.match(PICKER, /width=\{suiteMatch \? SUITE_PEN_PILL_WIDTH : PEN_PILL_WIDTH\}/);
  assert.match(PICKER, /contentClassName=\{suiteMatch \? 'pen-types-popover pen-types-popover--suite' : 'pen-types-popover'\}/);
  // The plain word stays the trigger with the flag off.
  assert.match(PICKER, /triggerContent=\{suiteMatch \? <span className="pen-types__pill-label">\{label\}<\/span> : label\}/);
  // The old menu rule is untouched.
  assert.match(PICKER_CSS, /\.annotation-dropdown__popover\.pen-types-popover \{ padding: 10px; min-width: 300px; max-width: min\(360px, calc\(100vw - 24px\)\); \}/);
});

test('the tool bar plans the pen slot at its new width only with the flag', () => {
  assert.equal(slotDefinition('pen').fullWidth, 90);
  assert.equal(slotDefinition('pen', { suiteMatch: false }).fullWidth, 90);
  assert.equal(slotDefinition('pen', { suiteMatch: true }).fullWidth, 118);
  assert.equal(slotDefinition('width', { suiteMatch: true }).fullWidth, 72, 'other slots are as they were');
  assert.equal(slotDefinition('nope', { suiteMatch: true }), null);
});

test('the pill word ends in "..." if it ever runs short (never a hard cut)', () => {
  const rule = PICKER_CSS.match(/\.pen-types__pill-label \{([^}]*)\}/)[1];
  for (const decl of [/display:\s*block/, /min-width:\s*0/, /overflow:\s*hidden/, /white-space:\s*nowrap/, /text-overflow:\s*ellipsis/]) {
    assert.match(rule, decl);
  }
});

function suiteRule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = PICKER_CSS.match(new RegExp(`${escaped} \\{([^}]*)\\}`));
  assert.ok(match, `${selector} has a rule`);
  return match[1];
}
const px = (rule, prop) => {
  const match = rule.match(new RegExp(`(?:^|;|\\s)${prop}:\\s*([0-9.]+)px`));
  return match ? Number(match[1]) : null;
};

test("the suite pen menu is Walkthru's size and every word fits its tile", () => {
  const card = suiteRule('.annotation-dropdown__popover.pen-types-popover.pen-types-popover--suite');
  assert.equal(px(card, 'width'), 280);
  assert.match(card, /padding: var\(--chrome-menu-pad, 5px\)/);
  const grid = suiteRule('.pen-types-popover--suite .pen-types');
  const tile = suiteRule('.pen-types-popover--suite .pen-types__tile');
  const name = suiteRule('.pen-types-popover--suite .pen-types__name');
  const sub = suiteRule('.pen-types-popover--suite .pen-types__sub');
  assert.equal(px(name, 'font-size'), 12);
  assert.equal(px(sub, 'font-size'), 11);
  // 280 - 1px edge each side - 5px inset each side - 6px grid padding each side.
  const gridWidth = 280 - 2 - 2 * 5 - 2 * px(grid, 'padding');
  const column = (gridWidth - 2 * px(grid, 'gap')) / 3;
  const tilePadX = Number(tile.match(/padding:\s*[0-9.]+px\s+([0-9.]+)px/)[1]);
  const words = column - 2 * tilePadX;
  // "Calligraphy" at 12px / 600: Geist 65.3px, Inter 65.9px.
  assert.ok(words >= 66, `a tile gives its name ${words}px`);
  // "Dynamic width" at 11px / 400: Geist 74.4px, Inter 77.1px. It may not fit
  // one line in every font, so it wraps (centred) rather than being cut.
  assert.match(sub, /white-space:\s*normal/);
  assert.match(sub, /text-align:\s*center/);
  assert.match(tile, /min-width:\s*0/);
  assert.ok(words >= 74, `a tile gives its sub-label ${words}px (one line in Geist)`);
});
