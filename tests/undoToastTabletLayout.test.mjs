// PR #1106 follow-up: on tablets (768-1366px) and desktop the centred Undo
// toast must clear the Survey panel's 40px Export footer while the panel is
// open, and the app toast stack must stand above the lifted Undo toast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const TABLET = '@media screen and (min-device-width: 600px) and (min-device-height: 600px), screen and (not (pointer: coarse)) and (not (hover: none)) and (not ((any-pointer: coarse) and ((max-device-aspect-ratio: 5/9) or (min-device-aspect-ratio: 9/5))))';
const block = (css) => {
  const start = css.indexOf(TABLET);
  assert.ok(start > 0, 'tablet/desktop media block');
  return css.slice(start);
};
const px = (s) => Number(s.match(/bottom:\s*(\d+)px/)[1]);

test('undo toast lifts above the Survey panel footer on tablet/desktop', () => {
  const css = read('../src/components/collab/UndoToast.css');
  const rule = block(css).match(/html:has\(\.survey-rail__foot\) \.undo-toast\s*\{([^}]*)\}/);
  assert.ok(rule, 'lift rule');
  assert.ok(px(rule[1]) >= 40 + 8, 'clears the 40px footer');
  // Never leaks onto phones, whose rules live in the phone block before it.
  assert.ok(css.indexOf(TABLET) > css.indexOf('max-device-width: 599px'));
});

test('footer height the lift is based on is still 40px', () => {
  const css = read('../src/surveyRailPanel.css');
  const rule = css.match(/\.survey-rail \.survey-rail__foot\s*\{([^}]*)\}/);
  assert.match(rule[1], /height:\s*40px/);
});

test('app toast stack stays above the lifted undo toast', () => {
  const undo = px(block(read('../src/components/collab/UndoToast.css')));
  const host = block(read('../src/components/ToastHost.css'))
    .match(/html\[data-undo-toast-open\]:has\(\.survey-rail__foot\) \.app-toast-host\s*\{([^}]*)\}/);
  assert.ok(host, 'stack rule');
  // Undo toast is 44px tall (12px padding + 13px * 1.4 line), plus a gap.
  assert.ok(px(host[1]) >= undo + 44 + 8);
});

// KAL-971: the sheet bar (12px up, 36px tall) and the pinned tools along the
// bottom sit in the toast's own spot; the toast covered them.
test('undo toast stands above the sheet bar and the bottom pinned tools', () => {
  const undo = block(read('../src/components/collab/UndoToast.css'));
  const host = block(read('../src/components/ToastHost.css'));
  const either = undo.match(/html\.survey-viewer-open:has\(\.sheet-set-bar, \.pinned-dock-shell\.is-bottom\) \.undo-toast\s*\{([^}]*)\}/);
  const both = undo.match(/html\.survey-viewer-open:has\(\.sheet-set-bar\):has\(\.pinned-dock-shell\.is-bottom\) \.undo-toast\s*\{([^}]*)\}/);
  assert.ok(either && both, 'lift rules');
  assert.ok(px(either[1]) >= 12 + 36 + 8);
  assert.ok(px(both[1]) >= 60 + 36 + 8, 'the bar stands on the dock (sheetSet.css)');
  const hostEither = host.match(/:has\(\.sheet-set-bar, \.pinned-dock-shell\.is-bottom\) \.app-toast-host\[data-bottom-clear="1"\]\s*\{([^}]*)\}/);
  const hostBoth = host.match(/:has\(\.sheet-set-bar\):has\(\.pinned-dock-shell\.is-bottom\) \.app-toast-host\[data-bottom-clear="1"\]\s*\{([^}]*)\}/);
  assert.ok(px(hostEither[1]) >= px(either[1]) + 44 + 8);
  assert.ok(px(hostBoth[1]) >= px(both[1]) + 44 + 8);
});
