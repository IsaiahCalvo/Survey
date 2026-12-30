// #2365: Home's New menu, a document row's More and right-click menu and a
// project row's More menu vanished in one frame on Escape, a click outside or
// a picked row; the Manage team dialog vanished with no exit. Menus take the
// 80 ms menu exit, the dialog the 120 ms dialog exit (SUITE-RULES "Motion").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playMenuExit } from '../src/hooks/useMenuExit.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function fakeNode() {
  const attrs = new Map();
  const listeners = new Map();
  const node = {
    isConnected: false,
    style: {},
    removed: false,
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
    getAttribute: (k) => attrs.get(k) ?? null,
    querySelectorAll: () => [],
    addEventListener: (type, fn) => listeners.set(type, fn),
    remove() { node.removed = true; node.isConnected = false; },
    fire: (type, target = node) => listeners.get(type)?.({ target }),
    attrs,
  };
  return node;
}

test('an unmounted menu is laid back lifeless, marked closing, and removed once its exit ends', () => {
  const node = fakeNode();
  node.setAttribute('id', 'menu-1');
  const parent = { isConnected: true, appendChild: (n) => { n.isConnected = true; parent.child = n; } };
  assert.equal(playMenuExit(node, parent), node);
  assert.equal(parent.child, node);
  assert.equal(node.getAttribute('data-motion-state'), 'closing');
  assert.equal(node.getAttribute('data-motion-kind'), 'menu');
  assert.equal(node.getAttribute('aria-hidden'), 'true');
  assert.equal(node.getAttribute('inert'), '');
  assert.equal(node.getAttribute('id'), null);
  assert.equal(node.style.pointerEvents, 'none');
  // A row's own animation ending does not drop it; the menu's does.
  node.fire('animationend', {});
  assert.equal(node.removed, false);
  node.fire('animationend');
  assert.equal(node.removed, true);
});

test('nothing is laid back when it is still in the page or its parent is gone', () => {
  const live = fakeNode();
  live.isConnected = true;
  assert.equal(playMenuExit(live, { isConnected: true, appendChild() { throw new Error('no'); } }), null);
  assert.equal(playMenuExit(fakeNode(), { isConnected: false }), null);
});

test('both shared Home menus use it', () => {
  const ledger = read('../src/home/DocumentsLedger.jsx');
  const tree = read('../src/home/ProjectsFolderTree.jsx');
  for (const src of [ledger, tree]) {
    assert.match(src, /import useMenuExit from '\.\.\/hooks\/useMenuExit\.js';/);
  }
  assert.match(ledger, /function DocumentActionMenu\([^)]*\) \{\s*const ref = useRef\(null\);\s*\/\/ #2365[^\n]*\n\s*useMenuExit\(ref\);/);
  assert.match(tree, /function PopupMenu\([^)]*\) \{\s*const tip = useTooltip\(\);\s*const ref = useRef\(null\);\s*\/\/ #2365[^\n]*\n\s*useMenuExit\(ref\);/);
  const hook = read('../src/hooks/useMenuExit.js');
  assert.match(hook, /const ms = exitMs\(kind\);\s*if \(!\(ms > 0\)\) return null;/, 'Reduce motion: gone at once');
  assert.match(hook, /queueMicrotask\(\(\) => playMenuExit\(node, parent\)\)/);
});

test('Manage team plays the dialog exit through MotionPresence and is lifeless while it does', () => {
  const src = read('../src/home/ManageTeamModal.jsx');
  assert.match(src, /<MotionPresence open=\{Boolean\(props\.open\)\}>\s*\{props\.open \? <ManageTeamModalCard \{\.\.\.props\} \/> : null\}\s*<\/MotionPresence>/);
  assert.match(src, /const closing = motionState === 'closing';/);
  assert.match(src, /useFocusTrap\(mainCardRef, Boolean\(open\) && !closing,/);
  assert.match(src, /data-motion-state=\{motionState\}\s*data-motion-kind=\{motionKind\}\s*aria-hidden=\{motionHidden\}\s*inert=\{motionInert\}\s*onClick=\{closing \? undefined : onClose\}/);
  assert.match(src, /\{!closing && \(<>\s*<DismissBarrier\s*active=\{searchFocused\}/);
});

test('the closing styles exist for both', () => {
  const motion = read('../src/styles/motion.css');
  assert.match(motion, /\[data-motion-state="closing"\]\[data-motion-kind="menu"\] \{\s*animation: sv-fade-out var\(--motion-menu-exit\) var\(--ease-in\) forwards;/);
  assert.match(motion, /:is\(\[role="dialog"\], \[role="alertdialog"\]\)\[aria-modal="true"\]\[data-motion-state="closing"\] \{\s*animation: sv-dialog-out var\(--motion-dialog-exit\)/);
});

test('every other floating menu gets the same exit from one watcher at the app root', async () => {
  const { wantsMenuExit, MENU_EXIT_SELECTOR } = await import('../src/utils/menuExitWatcher.js');
  assert.equal(MENU_EXIT_SELECTOR, '[role="menu"], .hub-menu, .rail-flyout, [data-anchored-popover]');
  const el = (matches, inner = null) => ({
    nodeType: 1,
    matches: (sel) => matches.some((m) => sel.includes(m)),
    querySelector: () => inner,
  });
  assert.equal(wantsMenuExit(el(['[role="menu"]'])), true);
  assert.equal(wantsMenuExit(el(['.hub-menu'])), true);
  assert.equal(wantsMenuExit(el(['.rail-flyout'])), true, 'a card that flies out of a rail');
  assert.equal(wantsMenuExit(el(['[data-anchored-popover]'])), true, 'a color card hung under its button');
  assert.equal(wantsMenuExit(el([])), false, 'not a menu');
  assert.equal(wantsMenuExit(el(['[role="menu"]', '[data-motion-state]'])), false, 'already closing');
  assert.equal(wantsMenuExit(el(['[role="menu"]', '[data-annotation-context-menu]'])), false, 'the right-click menu on marks leaves at once');
  assert.equal(wantsMenuExit(el(['[role="menu"]'], {})), false, 'opted out inside');
  assert.equal(wantsMenuExit({ nodeType: 3 }), false);
  assert.equal(wantsMenuExit(null), false);
  const main = read('../src/main.jsx');
  assert.match(main, /import \{ installMenuExit \} from '\.\/utils\/menuExitWatcher\.js';/);
  assert.match(main, /document\.body\) installMenuExit\(\);/);
  const hook = read('../src/hooks/useMenuExit.js');
  assert.match(hook, /if \(!isFloating\(node\)\) \{\s*node\.remove\(\);\s*return null;/, 'a menu laid out in the page goes at once');
  assert.match(hook, /removeAttribute\('data-testid'\)/);
});

test('the Templates More menu uses it too', () => {
  const src = read('../src/home/TemplatesEditor.jsx');
  assert.match(src, /import useMenuExit from '\.\.\/hooks\/useMenuExit\.js';/);
  assert.match(src, /function MoreMenu\([^)]*\) \{\s*const ref = useRef\(null\);\s*\/\/ #2365[^\n]*\n\s*useMenuExit\(ref\);/);
});

test('a comment card fades in and out as every pop-up does (KAL-1018)', () => {
  const host = read('../src/components/pins/PagePinsHost.jsx');
  assert.match(host, /function useBesideAnchor\([^)]*\) \{[\s\S]*?useMenuExit\(cardRef\);[\s\S]*?return \[pos, cardRef\];/);
  const motion = read('../src/styles/motion.css');
  assert.match(motion, /\[data-pin-card\],\s*\[data-pin-composer\]\s*\) \{\s*animation: sv-menu-in var\(--motion-menu\) var\(--ease-out\);/);
});

test('windows their caller drops play the dialog exit too: scale, count delete, print, sign in, Settings', () => {
  assert.match(read('../src/components/MeasureScaleDialog.jsx'), /useDialogExit\(scrimRef\);/);
  assert.match(read('../src/components/collab/ConfirmDeleteModal.jsx'), /useDialogExit\(scrimRef, Boolean\(plan\)\);/);
  assert.match(read('../src/components/PrintPanel.jsx'), /useDialogExit\(backdropRef, open\);\s*useDialogExit\(rootRef, open\);/);
  assert.match(read('../src/components/AuthModal.jsx'), /<MotionPresence open=\{Boolean\(props\.isOpen\)\}>/);
  assert.match(read('../src/AppShell.jsx'), /<MotionPresence open=\{docSettingsOpen && /);
});
