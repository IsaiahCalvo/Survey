import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
  backLayerCount, closeTopBackLayer, nativeBackAction, pushBackLayer, resetBackNavigationForTests,
} from '../src/utils/backNavigation.js';

test('native back: history first, then minimise (flag on) or quit (flag off)', () => {
  assert.equal(nativeBackAction({ canGoBack: true, enabled: true }), 'back');
  assert.equal(nativeBackAction({ canGoBack: true, enabled: false }), 'back');
  assert.equal(nativeBackAction({ canGoBack: false, enabled: true }), 'minimize');
  assert.equal(nativeBackAction({ canGoBack: false, enabled: false }), 'exit');
});

test('back closes the newest layer first, and a removed layer is skipped', () => {
  resetBackNavigationForTests();
  const closed = [];
  pushBackLayer(() => closed.push('a'));
  const removeB = pushBackLayer(() => closed.push('b'));
  pushBackLayer(() => closed.push('c'));
  removeB();
  assert.equal(backLayerCount(), 2);
  assert.equal(closeTopBackLayer(null), true);
  assert.deepEqual(closed, ['c']);
  resetBackNavigationForTests();
  assert.equal(closeTopBackLayer(null), false);
});

test('back closes a menu opened from a sheet before the sheet, and a sheet over a menu first', async () => {
  const { registerLightPopover } = await import('../src/components/dismissRules.js');
  resetBackNavigationForTests();
  const closed = [];
  const removeSheet = pushBackLayer(() => closed.push('sheet'));
  let removeMenu = registerLightPopover({ close: () => { closed.push('menu'); removeMenu(); } });
  assert.equal(closeTopBackLayer(null), true);
  assert.deepEqual(closed, ['menu']);
  assert.equal(closeTopBackLayer(null), true);
  assert.deepEqual(closed, ['menu', 'sheet']);
  removeSheet();
  removeMenu = registerLightPopover({ close: () => closed.push('menu') });
  pushBackLayer(() => closed.push('sheet'));
  assert.equal(closeTopBackLayer(null), true);
  assert.deepEqual(closed, ['menu', 'sheet', 'sheet']);
  removeMenu();
  resetBackNavigationForTests();
});

test('back ends the typing first, so a field that saves when you leave it keeps its words', () => {
  resetBackNavigationForTests();
  const order = [];
  const field = {
    nodeType: 1, tagName: 'INPUT', getAttribute: () => 'text', blur: () => order.push('saved'),
  };
  pushBackLayer(() => order.push('closed'));
  assert.equal(closeTopBackLayer({ activeElement: field }), true);
  assert.deepEqual(order, ['saved', 'closed']);
  // A button that has the focus is not typing: it is left alone.
  assert.equal(closeTopBackLayer({ activeElement: { ...field, tagName: 'BUTTON' } }), true);
  assert.deepEqual(order, ['saved', 'closed', 'closed']);
  resetBackNavigationForTests();
});

// A window whose history.back() lands later, like a browser's.
function fakeWindow() {
  const entries = [{ state: null }];
  let index = 0;
  let pending = 0;
  const listeners = [];
  const win = {
    history: {
      get state() { return entries[index].state; },
      pushState(state) { entries.splice(index + 1); entries.push({ state }); index += 1; pending = index; },
      replaceState(state) { entries[index] = { state }; },
      // Backs queue like a browser's: each one steps from where the last one
      // will land, so two quick backs from one entry deep leave the site.
      back() {
        pending -= 1;
        const target = pending;
        setTimeout(() => {
          if (target < 0) { win.left = true; return; }
          index = target;
          let stopped = false;
          const event = { stopImmediatePropagation() { stopped = true; } };
          for (const l of [...listeners.filter((x) => x.capture), ...listeners.filter((x) => !x.capture)]) {
            if (stopped) break;
            l.fn(event);
          }
        }, 0);
      },
    },
    addEventListener(type, fn, capture) { if (type === 'popstate') listeners.push({ fn, capture: !!capture }); },
    removeEventListener(type, fn) { const i = listeners.findIndex((x) => x.fn === fn); if (i !== -1) listeners.splice(i, 1); },
    get depth() { return index; },
    left: false,
  };
  return win;
}
const settle = () => new Promise((r) => setTimeout(r, 5));

test('home: a dialog closing as a document opens backs once, not twice (R3-X bug 1)', async () => {
  resetBackNavigationForTests();
  const { installHomeBack, installViewerBack } = await import('../src/utils/backNavigation.js');
  const win = fakeWindow();
  const removeHome = installHomeBack(win);
  const removeDialog = pushBackLayer(() => {});
  assert.equal(win.depth, 1, 'the dialog owns an entry');
  removeDialog(); // Create: the dialog closes...
  removeHome(); // ...and the viewer opens in the same tick.
  const removeViewer = installViewerBack(win, () => {});
  await settle();
  assert.equal(win.left, false, 'still in Survey');
  assert.equal(win.depth, 1, 'the viewer owns its entry');
  removeViewer();
  await settle();
  resetBackNavigationForTests();
});

test('home: a sheet handing over to a dialog keeps a back entry (R3-X bug 5)', async () => {
  resetBackNavigationForTests();
  const { installHomeBack } = await import('../src/utils/backNavigation.js');
  const win = fakeWindow();
  const removeHome = installHomeBack(win);
  const removeSheet = pushBackLayer(() => {});
  assert.equal(win.depth, 1);
  removeSheet(); // New sheet closes...
  let closed = false;
  const removeDialog = pushBackLayer(() => { closed = true; removeDialog(); }); // ...Blank document form opens.
  await settle();
  assert.equal(win.depth, 1, 'the form got its own entry back');
  win.history.back(); // the user presses Back
  await settle();
  assert.equal(closed, true, 'Back closed the form');
  assert.equal(win.left, false, 'and stayed in Survey');
  removeHome();
  await settle();
  resetBackNavigationForTests();
});

test('home: Back while a busy dialog ignores it puts the entry back (R3-Z B2)', async () => {
  resetBackNavigationForTests();
  const { installHomeBack } = await import('../src/utils/backNavigation.js');
  const win = fakeWindow();
  win.setTimeout = (fn, ms) => setTimeout(fn, ms);
  const removeHome = installHomeBack(win);
  const removeDialog = pushBackLayer(() => {}); // busy: Back does not close it
  assert.equal(win.depth, 1);
  win.history.back();
  await new Promise((r) => setTimeout(r, 320));
  assert.equal(win.depth, 1, 'the still-open dialog owns an entry again');
  win.history.back(); // a second Back while still busy
  await new Promise((r) => setTimeout(r, 320));
  assert.equal(win.left, false, 'still in Survey');
  removeDialog();
  removeHome();
  await settle();
  resetBackNavigationForTests();
});

test('home: Back right after Create stays in Survey (R4-B B2)', async () => {
  resetBackNavigationForTests();
  const { installHomeBack, installViewerBack } = await import('../src/utils/backNavigation.js');
  const win = fakeWindow();
  const removeHome = installHomeBack(win);
  const removeDialog = pushBackLayer(() => {});
  removeDialog(); // Create: the dialog closes...
  removeHome(); // ...and the document opens in the same tick.
  let left = 0;
  const removeViewer = installViewerBack(win, () => { left += 1; });
  win.history.back(); // the user presses Back at once
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(win.left, false, 'still in Survey');
  assert.equal(left, 1, 'Back closed the document');
  removeViewer();
  await settle();
  resetBackNavigationForTests();
});

test('home: Back while the dialog closes and before the document shows stays in Survey', async () => {
  resetBackNavigationForTests();
  const { installHomeBack, installViewerBack } = await import('../src/utils/backNavigation.js');
  const win = fakeWindow();
  const removeHome = installHomeBack(win);
  const removeDialog = pushBackLayer(() => {});
  removeDialog(); // the dialog closes a render before the document shows
  win.history.back(); // Back in between
  await settle();
  removeHome();
  const removeViewer = installViewerBack(win, () => {});
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(win.left, false, 'still in Survey');
  assert.equal(win.depth, 1, 'the document owns its entry');
  removeViewer();
  await settle();
  resetBackNavigationForTests();
});

test('home: a closed sheet with no document opening takes its entry off', async () => {
  resetBackNavigationForTests();
  const { installHomeBack } = await import('../src/utils/backNavigation.js');
  const win = fakeWindow();
  const removeHome = installHomeBack(win);
  const removeSheet = pushBackLayer(() => {});
  assert.equal(win.depth, 1);
  removeSheet();
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(win.depth, 0, 'back on the first entry');
  removeHome();
  resetBackNavigationForTests();
});

test('#2261: the account menu is a back layer, on Home and in a document', () => {
  const hub = readFileSync(new URL('../src/home/HubShell.jsx', import.meta.url), 'utf8');
  const menu = hub.slice(hub.indexOf('export const ProfileMenu'), hub.indexOf('const closing = !open'));
  assert.match(menu, /useBackLayer\(open, \(\) => \{ setOpen\(false\); setConfirmSignOut\(false\); \}\);/);
});

test('document: back closes an open menu first, then leaves', async () => {
  resetBackNavigationForTests();
  const { installViewerBack } = await import('../src/utils/backNavigation.js');
  const { registerLightPopover } = await import('../src/components/dismissRules.js');
  const win = fakeWindow();
  const did = [];
  let removeMenu = null;
  removeMenu = registerLightPopover({ close: () => { did.push('menu'); removeMenu(); }, contains: () => false });
  const removeViewer = installViewerBack(win, () => did.push('left'));
  win.history.back();
  await settle();
  assert.deepEqual(did, ['menu']);
  assert.equal(win.depth, 1, 'the document has its entry again');
  win.history.back();
  await settle();
  assert.deepEqual(did, ['menu', 'left']);
  removeViewer();
});

test('back closes a dialog that opened over a card before the card', async () => {
  resetBackNavigationForTests();
  const { openModalStack } = await import('../src/hooks/modalStack.js');
  const did = [];
  const doc = { activeElement: null, documentElement: null, body: { dispatchEvent: () => did.push('dialog') } };
  const had = globalThis.KeyboardEvent;
  globalThis.KeyboardEvent = class {};
  try {
    const removeCard = pushBackLayer(() => did.push('card'));
    openModalStack.push({});
    closeTopBackLayer(doc);
    const removeMenu = pushBackLayer(() => did.push('menu in the dialog'));
    closeTopBackLayer(doc);
    removeMenu();
    openModalStack.pop();
    closeTopBackLayer(doc);
    removeCard();
  } finally { globalThis.KeyboardEvent = had; openModalStack.length = 0; }
  assert.deepEqual(did, ['dialog', 'menu in the dialog', 'card']);
});

test('home on a phone: Back closes an open menu, then the open project, and stays in Survey (KAL-1018)', async () => {
  resetBackNavigationForTests();
  const { installHomeBack } = await import('../src/utils/backNavigation.js');
  const { registerLightPopover } = await import('../src/components/dismissRules.js');
  const { PHONE_LAYOUT_MEDIA } = await import('../src/utils/layoutMode.js');
  const hadWindow = globalThis.window;
  const phone = (on) => { globalThis.window = { matchMedia: (query) => ({ matches: on && query === PHONE_LAYOUT_MEDIA }) }; };
  phone(true);
  const win = fakeWindow();
  win.setTimeout = (fn, ms) => setTimeout(fn, ms);
  const wait = () => new Promise((r) => setTimeout(r, 320));
  const removeHome = installHomeBack(win);
  try {
    const closed = [];
    const removeProject = pushBackLayer(() => { closed.push('project'); removeProject(); }, { page: true });
    const removeMenu = registerLightPopover({ close: () => { closed.push('menu'); removeMenu(); } });
    assert.equal(win.depth, 1);
    win.history.back();
    await wait();
    assert.deepEqual(closed, ['menu']);
    assert.equal(win.depth, 1, 'the project still owns an entry');
    win.history.back();
    await wait();
    assert.deepEqual(closed, ['menu', 'project']);
    assert.equal(win.depth, 0);

    // A menu on the plain list: Back closes it too.
    const removeRow = registerLightPopover({ close: () => { closed.push('row'); removeRow(); } });
    assert.equal(win.depth, 1);
    win.history.back();
    await wait();
    assert.equal(closed.at(-1), 'row');
    assert.equal(win.left, false);

    // A field you type in is no menu, and a computer keeps its own Back.
    const removeField = registerLightPopover({ kind: 'typing', close() {} });
    assert.equal(win.depth, 0);
    removeField();
    phone(false);
    const removeDesk = registerLightPopover({ close() {} });
    assert.equal(win.depth, 0);
    removeDesk();
  } finally {
    removeHome();
    await settle();
    if (hadWindow === undefined) delete globalThis.window; else globalThis.window = hadWindow;
    resetBackNavigationForTests();
  }
});

test('a document opened from a project: Back leaves the document, not the project under it (KAL-1018)', async () => {
  resetBackNavigationForTests();
  const { installViewerBack } = await import('../src/utils/backNavigation.js');
  const win = fakeWindow();
  const closed = [];
  pushBackLayer(() => closed.push('project'), { page: true });
  const removeViewer = installViewerBack(win, () => { closed.push('document'); removeViewer(); });
  win.history.back();
  await settle();
  assert.deepEqual(closed, ['document']);
  resetBackNavigationForTests();
});

test('a page inside a phone drawer goes back one step, not out of the drawer', () => {
  const read = (file) => readFileSync(new URL(`../src/mobile/${file}`, import.meta.url), 'utf8');
  for (const file of readdirSync(new URL('../src/mobile/', import.meta.url)).filter((f) => f.endsWith('.jsx'))) {
    const uses = read(file).match(/<SheetTakeover\b[^\n]*/g) || [];
    for (const use of uses) assert.match(use, /<SheetTakeover open=\{\w+\} onBack=\{/, `${file}: ${use}`);
  }
  assert.match(read('SheetForm.jsx'), /useBackLayer\(open, onBack\)/);
  // The tool settings hold the color picker and the counts themselves.
  assert.match(read('ToolDrawer.jsx'), /useBackLayer\(away, \(\) => \{ setColorPicker\(null\); setCountsOpen\(false\); \}\)/);
});
