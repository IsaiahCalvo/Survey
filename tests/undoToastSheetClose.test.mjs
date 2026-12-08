// KAL-863 (Dec 7 tester note on PR 2281): when a phone sheet closed, the
// Undo toast held its lifted place until the sheet was removed (~0.3 s) and
// only then glided down. A closing sheet is aria-hidden from its first frame
// (useMobileSheetMotion), so the lift ends there and the toast glides down
// with the sheet, as it glides up with it on open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('a closing sheet no longer lifts the Undo toast', () => {
  const css = read('src/components/collab/UndoToast.css');
  const rule = css.match(/html\.survey-viewer-open:has\(\.mobile-pdf-sheet:not\(\.is-collapsed\)\[aria-hidden="true"\]\):not\(:has\(\.mobile-pdf-sheet:not\(\.is-collapsed\):not\(\[aria-hidden="true"\]\)\)\) \.undo-toast \{([^}]*)\}/);
  assert.ok(rule, 'closing-sheet rule');
  // Back to the place it has with no sheet up, just above the dock.
  assert.match(rule[1], /bottom: calc\(var\(--mobile-viewer-dock-height, 62px\) \+ 8px\)/);
  // It comes after the open-sheet lift, so it wins while a sheet closes.
  assert.ok(css.indexOf(rule[0]) > css.indexOf('html.survey-viewer-open:has(.mobile-pdf-sheet:not(.is-collapsed)) .undo-toast {'));
});

test('a sheet is aria-hidden from the frame it starts closing, and the toast watches that', () => {
  const motion = read('src/mobile/useMobileSheetMotion.js');
  assert.match(motion, /'aria-hidden': closing \? 'true' : undefined/);
  const toast = read('src/components/collab/UndoToast.jsx');
  assert.match(toast, /attributeFilter: \['class', 'aria-hidden'\]/);
});
