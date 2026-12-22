/**
 * KAL-863 (owner 2026-12-02: nothing pops or gets shoved). On a phone the
 * pinned tools row and the Sheets bar step aside while a bottom sheet is up.
 * They used to blink off (visibility: hidden) on the sheet's first frame and
 * blink back on once the sheet had fully gone. Now:
 *   - they fade out on the dialog exit time as the sheet starts to rise, and
 *     take no taps from that moment;
 *   - owner 2026-12-08: they come back only once the closing sheet has
 *     nearly left (a 140ms wait on the dialog time; a closing sheet is
 *     aria-hidden, useMobileSheetMotion), rising 8px as they fade in, so they
 *     never show through under the sheet on its way down;
 *   - only opacity, translate and visibility change (visibility waits for the
 *     fade), and reduced motion turns the motion off.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const code = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const rulesFor = (css, selectorPart) => {
  const out = [];
  const re = /([^{}]+)\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) if (m[1].includes(selectorPart)) out.push({ selector: m[1].trim(), body: m[2] });
  return out;
};

const dockCss = code(read('src/components/PinnedToolsDock.css'));
const barCss = code(read('src/sheets/sheetSet.css'));
// The sheet's numbers live in sheetMotionMath.js (KAL-966); read both as one.
const sheetMotion = read('src/mobile/useMobileSheetMotion.js') + read('src/mobile/sheetMotionMath.js');

test('a closing phone sheet is aria-hidden, which the fade keys on', () => {
  assert.match(sheetMotion, /'aria-hidden': closing \? 'true' : undefined/);
});

for (const [name, css, target] of [
  ['pinned tools row', dockCss, '.pinned-dock-shell.is-phone'],
  ['Sheets bar', barCss, '.sheet-set-bar.is-phone'],
]) {
  test(`the phone ${name} fades out under a rising sheet instead of blinking off`, () => {
    // The bar also steps aside for a picked mark's own quick bar (KAL-971);
    // that rule has no sheet in it and tests/sheetSet.test.mjs pins it.
    const hidden = rulesFor(css, target).filter((r) => /visibility:\s*hidden/.test(r.body)
      && !r.selector.startsWith("body:has(.selection-quick-bar[data-phone='true']"));
    assert.ok(hidden.length >= 1, `${name}: a hidden rule`);
    for (const rule of hidden) {
      assert.match(rule.selector, /\.mobile-pdf-sheet:not\(\.is-collapsed\):not\(\[aria-hidden="true"\]\)/, `${name}: a closing sheet no longer hides it`);
      assert.match(rule.selector, /:not\(\[aria-hidden="true"\]\):not\(\[data-sheet-parked\]\)/, `${name}: a parked sheet (not yet sliding) does not hide it yet`);
      assert.match(rule.body, /opacity:\s*0/);
      assert.match(rule.body, /pointer-events:\s*none/);
      // PR 2441 iPhone check: the sheet covers the row in a frame or two,
      // so the fade is short and front-loaded (most of it shows first).
      assert.match(rule.body, /transition:\s*opacity var\(--motion-menu-exit\) var\(--ease-out\),\s*translate var\(--motion-menu-exit\) var\(--ease-out\),\s*visibility 0s linear var\(--motion-menu-exit\)/);
      assert.match(rule.body, /translate:\s*0 8px/);
      assert.doesNotMatch(rule.body, /\b(top|bottom|left|right|width|height|all)\b\s*[:]/);
    }
  });

  test(`the phone ${name} fades back in on the dialog time once the sheet has nearly left`, () => {
    const base = rulesFor(css, target).find((r) => r.selector === target);
    assert.ok(base, `${name}: base rule`);
    assert.match(base.body, /transition:\s*opacity var\(--motion-dialog\) var\(--ease-out\) 140ms,\s*translate var\(--motion-dialog\) var\(--ease-out\) 140ms,\s*visibility 0s linear 140ms/);
  });

  test(`reduced motion turns the phone ${name}'s step aside off`, () => {
    const blocks = css.split('@media').filter((b) => /^\s*\(prefers-reduced-motion: reduce\)/.test(b));
    assert.ok(blocks.some((b) => b.includes(target) && /translate:\s*none;\s*transition:\s*none/.test(b)), `${name}: reduced motion rule`);
  });
}

// iOS check on PR 2441: the sheet was mostly up on its first frame. The slide
// starts one frame after the parked frame paints, from a read start value.
test('the sheet slide starts after the parked frame is on screen', () => {
  const hook = readFileSync(new URL('../src/mobile/useMobileSheetMotion.js', import.meta.url), 'utf8');
  assert.match(hook, /let raf = window\.requestAnimationFrame\(\(\) => \{\s*raf = window\.requestAnimationFrame\(settle\);\s*\}\);/);
  assert.match(hook, /void sheet\.getBoundingClientRect\(\);\s*sheet\.style\.transition = `transform \$\{SHEET_OPEN_MS\}ms/);
});

// PR 2441 iPhone check: closing the Survey sheet with no template leaves
// Survey after the sheet has gone, so the row came back with Survey's pins and
// then swapped. While Survey's set shows, the row waits out the close and the
// exit; the set swap inside a hidden or returning row adds no second fade.
test('the phone row waits longer to return while it wears Survey\'s pins', () => {
  const rule = rulesFor(dockCss, '.pinned-dock-shell.is-phone.is-survey-set').find((r) => r.selector === '.pinned-dock-shell.is-phone.is-survey-set');
  assert.ok(rule, 'survey-set rule');
  const wait = Number(rule.body.match(/opacity var\(--motion-dialog\) var\(--ease-out\) (\d+)ms/)?.[1]);
  const close = Number(sheetMotion.match(/export const SHEET_CLOSE_MS = (\d+);/)?.[1]);
  assert.ok(wait >= close + 60, `waits ${wait}ms, past the ${close}ms close and the exit`);
  const dock = read('src/components/PinnedToolsDock.jsx');
  assert.match(dock, /phone && state\.pinSet === 'survey' \? ' is-survey-set' : ''/);
  assert.match(dock, /if \(shown <= 0\.01\) \{ setHeldSet\(null\); return; \}/);
});

// #2553: `body:has(… [style*="translateY(100%)"] …)` made the browser check the
// whole page again on every inline style write: each frame of a zoom, a drag or
// a drawn stroke restyled about 100 elements instead of about 10.
test('no :has() rule looks inside a style attribute', () => {
  assert.match(sheetMotion, /'data-sheet-parked': enterPhase === 'parked' && !closing \? '' : undefined/);
  const root = new URL('../src/', import.meta.url);
  const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('.css'));
  assert.ok(files.length > 20);
  // What a selector's :has(…) brackets hold, nested brackets and all.
  const insideHas = (selector) => selector.split(':has(').slice(1).map((rest) => {
    let depth = 1;
    let end = 0;
    while (end < rest.length && depth > 0) { depth += { '(': 1, ')': -1 }[rest[end]] || 0; end += 1; }
    return rest.slice(0, end);
  }).join(' ');
  for (const file of files) {
    for (const [, selector] of code(read(`src/${file}`)).matchAll(/([^{}]+)\{/g)) {
      if (selector.includes(':has(')) assert.doesNotMatch(insideHas(selector), /\[style/, `${file}: ${selector.trim().slice(0, 120)}`);
    }
  }
});
