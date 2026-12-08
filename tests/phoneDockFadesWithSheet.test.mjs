/**
 * KAL-863 (owner 2026-12-02: nothing pops or gets shoved). On a phone the
 * pinned tools row and the Sheets bar step aside while a bottom sheet is up.
 * They used to blink off (visibility: hidden) on the sheet's first frame and
 * blink back on once the sheet had fully gone. Now:
 *   - they fade out on the dialog exit time as the sheet starts to rise, and
 *     take no taps from that moment;
 *   - they fade back in on the dialog time as soon as the sheet starts to
 *     slide away (a closing sheet is aria-hidden, useMobileSheetMotion);
 *   - only opacity and visibility change (visibility waits for the fade), so
 *     reduced motion (0ms tokens) makes it instant.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
const sheetMotion = read('src/mobile/useMobileSheetMotion.js');

test('a closing phone sheet is aria-hidden, which the fade keys on', () => {
  assert.match(sheetMotion, /'aria-hidden': closing \? 'true' : undefined/);
});

for (const [name, css, target] of [
  ['pinned tools row', dockCss, '.pinned-dock-shell.is-phone'],
  ['Sheets bar', barCss, '.sheet-set-bar.is-phone'],
]) {
  test(`the phone ${name} fades out under a rising sheet instead of blinking off`, () => {
    const hidden = rulesFor(css, target).filter((r) => /visibility:\s*hidden/.test(r.body));
    assert.ok(hidden.length >= 1, `${name}: a hidden rule`);
    for (const rule of hidden) {
      assert.match(rule.selector, /\.mobile-pdf-sheet:not\(\.is-collapsed\):not\(\[aria-hidden="true"\]\)/, `${name}: a closing sheet no longer hides it`);
      assert.match(rule.body, /opacity:\s*0/);
      assert.match(rule.body, /pointer-events:\s*none/);
      assert.match(rule.body, /transition:\s*opacity var\(--motion-dialog-exit\) var\(--ease-in\),\s*visibility 0s linear var\(--motion-dialog-exit\)/);
      assert.doesNotMatch(rule.body, /\b(top|bottom|left|right|width|height|all)\b\s*[:]/);
    }
  });

  test(`the phone ${name} fades back in on the dialog time`, () => {
    const base = rulesFor(css, target).find((r) => r.selector === target);
    assert.ok(base, `${name}: base rule`);
    assert.match(base.body, /transition:\s*opacity var\(--motion-dialog\) var\(--ease-out\),\s*visibility 0s/);
  });
}
