// Codex recheck of PR 1957 (Survey Nightly), Dec 2: three taps that missed.
// #1955 (reopened) on a phone the fading Comments backdrop took the next tap.
// #1968 the phone Page comment prompt toast took the tap meant for the page.
// #1969 the desktop marks-hidden notice covered the sheet picker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createToastStore } from '../src/utils/toastQueue.js';
import { marksHiddenChipBottom, MARKS_HIDDEN_BOTTOM_CHROME } from '../src/utils/marksHiddenPlacement.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('#1955: a closing sheet backdrop takes no taps, with or without motion', () => {
  const src = read('../src/mobile/useMobileSheetMotion.js');
  const block = src.slice(src.indexOf('let backdropStyle = null;'), src.indexOf("} else if (enterPhase === 'parked' && registry.awaitingHandover)"));
  assert.match(block, /prefersReducedMotion\(\)\s*\? \{ pointerEvents: 'none' \}/);
  assert.match(block, /opacity: 0,\s*pointerEvents: 'none',/);
});

test('#1968: the Page comment prompt lets taps through to the page', () => {
  assert.match(read('../src/sidebar/CommentsPanel.jsx'), /showToast\('Click the page where the comment goes\.', 'info', \{ passThrough: true \}\);/);
  assert.match(read('../src/utils/toast.js'), /if \(opts\.passThrough === true\) detail\.passThrough = true;/);
  const host = read('../src/components/ToastHost.jsx');
  assert.match(host, /style=\{t\.passThrough \? \{ pointerEvents: 'none' \} : undefined\}/);
});

test('#1968: the store keeps passThrough, but never on a toast with a button', () => {
  const store = createToastStore({ setT: () => 0, clearT: () => {} });
  store.add({ message: 'Click the page where the comment goes.', type: 'info', passThrough: true });
  store.add({ message: 'Deleted', type: 'info', passThrough: true, action: { label: 'Undo', onClick: () => {} } });
  store.add({ message: 'Saved', type: 'info' });
  const [prompt, undo, plain] = store.getToasts();
  assert.equal(prompt.passThrough, true);
  assert.equal(undo.passThrough, undefined, 'a toast with Undo must stay tappable');
  assert.equal(plain.passThrough, undefined);
  store.dispose?.();
});

test('#1969: on desktop the notice stands 8px above the sheet bar or bottom dock', () => {
  // Codex's 1280x800 case: the bar spans y 738 to 774.
  assert.equal(marksHiddenChipBottom([{ top: 738, bottom: 774, width: 300, height: 36 }], 800), 70);
  // No bar: the CSS default (24px).
  assert.equal(marksHiddenChipBottom([], 800), null);
  // A bar hidden or off the bottom half does not count.
  assert.equal(marksHiddenChipBottom([{ top: 100, bottom: 136, width: 300, height: 36 }], 800), null);
  assert.equal(marksHiddenChipBottom([{ top: 738, bottom: 774, width: 0, height: 0 }], 800), null);
  // The bar over a bottom pinned dock: clear the higher one.
  assert.equal(marksHiddenChipBottom([{ top: 690, bottom: 726, width: 300, height: 36 }, { top: 740, bottom: 784, width: 600, height: 44 }], 800), 118);
  assert.deepEqual(MARKS_HIDDEN_BOTTOM_CHROME, ['.sheet-set-bar:not(.is-phone)', '.pinned-dock-shell.is-bottom']);
  const shell = read('../src/AppShell.jsx');
  assert.match(shell, /<MarksHiddenChip \/>/);
});
