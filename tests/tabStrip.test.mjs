// Desktop tab strip rules (Drawboard shell audit, Chunk C, 2026-10-13):
// close actions, the tab that takes over, the unsaved-work confirm, and the
// saved open tabs that come back after a reload.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  canRenameTab,
  closeConfirmFor,
  createTabSessionController,
  libraryHasLoaded,
  persistableDocumentId,
  pickActiveTabAfterClose,
  planTabRestore,
  readTabSession,
  savedPlace,
  serializeTabSession,
  stripInSavedOrder,
  tabIdsForCloseAction,
  tabSessionStorageKey,
  tabsWithUnsavedWork,
  tabIdsToDiscardOnClose,
  DISCARD_LOCAL_DRAFT_EVENT,
  writeTabSession,
} from '../src/tabs/tabStrip.js';

const HOME = 'home-tab';
const home = { id: HOME, name: 'Home', file: null, isHome: true };
const cloud = (n, extra = {}) => ({ id: `t${n}`, name: `Doc ${n}.pdf`, file: { id: `doc-${n}`, name: `Doc ${n}.pdf` }, ...extra });
const local = (n, extra = {}) => ({ id: `t${n}`, name: `Local ${n}.pdf`, file: { name: `Local ${n}.pdf` }, ...extra });

const memoryStorage = () => {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    map,
  };
};

test('close actions pick the right tabs and never Home', () => {
  const tabs = [home, cloud(1), cloud(2), cloud(3)];
  assert.deepEqual(tabIdsForCloseAction(tabs, 'close', 't2'), ['t2']);
  assert.deepEqual(tabIdsForCloseAction(tabs, 'close', HOME), []);
  assert.deepEqual(tabIdsForCloseAction(tabs, 'closeOthers', 't2'), ['t1', 't3']);
  assert.deepEqual(tabIdsForCloseAction(tabs, 'closeAll', 't2'), ['t1', 't2', 't3']);
  assert.deepEqual(tabIdsForCloseAction(tabs, 'rename', 't2'), []);
});

test('the tab to the right takes over, else the left, else Home', () => {
  const tabs = [home, cloud(1), cloud(2), cloud(3)];
  // The old single close: closing the active middle tab shows its right neighbour.
  assert.equal(pickActiveTabAfterClose(tabs, ['t2'], 't2', HOME), 't3');
  assert.equal(pickActiveTabAfterClose(tabs, ['t3'], 't3', HOME), 't2');
  assert.equal(pickActiveTabAfterClose(tabs, ['t1'], 't3', HOME), 't3', 'a surviving active tab stays');
  assert.equal(pickActiveTabAfterClose(tabs, ['t1', 't3'], 't2', HOME), 't2', 'close others keeps the tab');
  assert.equal(pickActiveTabAfterClose(tabs, ['t1', 't2', 't3'], 't2', HOME), HOME);
  assert.equal(pickActiveTabAfterClose(tabs, ['t2', 't3'], 't2', HOME), 't1');
  assert.equal(pickActiveTabAfterClose(tabs, ['t1'], HOME, HOME), HOME);
});

test('only a local file with unsaved changes counts as work a close would lose', () => {
  const tabs = [home, cloud(1, { hasUnsavedAnnotations: true }), local(2, { hasUnsavedAnnotations: true }), local(3)];
  assert.deepEqual(tabsWithUnsavedWork(tabs, ['t1', 't2', 't3']).map((t) => t.id), ['t2']);
});

test('the close confirm: none for clean closes, one for unsaved work, always for Close all', () => {
  const clean = [home, cloud(1), cloud(2)];
  assert.equal(closeConfirmFor({ tabs: clean, closingIds: ['t1'], action: 'close' }), null);
  assert.equal(closeConfirmFor({ tabs: clean, closingIds: ['t2'], action: 'closeOthers' }), null);
  assert.equal(closeConfirmFor({ tabs: [home, cloud(1)], closingIds: ['t1'], action: 'closeAll' }), null,
    'Close all of a single tab is just a close');

  const all = closeConfirmFor({ tabs: clean, closingIds: ['t1', 't2'], action: 'closeAll' });
  assert.equal(all.title, 'Close all open documents (2)?');
  assert.equal(all.danger, false);
  assert.equal(all.confirmLabel, 'Close all');

  const dirty = [home, local(1, { hasUnsavedAnnotations: true }), cloud(2), local(3, { hasUnsavedAnnotations: true })];
  const one = closeConfirmFor({ tabs: dirty, closingIds: ['t1'], action: 'close' });
  assert.equal(one.title, 'Close without saving?');
  assert.match(one.message, /"Local 1\.pdf" has changes that are not saved/);
  assert.equal(one.danger, true);
  assert.equal(one.confirmLabel, 'Close without saving');

  const others = closeConfirmFor({ tabs: dirty, closingIds: ['t1', 't3'], action: 'closeOthers' });
  assert.equal(others.title, 'Close 2 documents?');
  assert.match(others.message, /^2 documents have changes/);

  const allDirty = closeConfirmFor({ tabs: dirty, closingIds: ['t1', 't2', 't3'], action: 'closeAll' });
  assert.equal(allDirty.title, 'Close all open documents (3)?');
  assert.equal(allDirty.danger, true);
});

test('only cloud documents are saved; in-flight uploads and local files are not', () => {
  assert.equal(persistableDocumentId(home), null);
  assert.equal(persistableDocumentId(local(1)), null);
  assert.equal(persistableDocumentId({ id: 'x', file: { id: 'temp-123' } }), null);
  assert.equal(persistableDocumentId(cloud(4)), 'doc-4');
  assert.equal(canRenameTab(cloud(4), true), true);
  assert.equal(canRenameTab(cloud(4), false), false);
  assert.equal(canRenameTab(local(1), true), false);
  // Someone else's document, or a locked one: Home greys Rename, so does its tab.
  assert.equal(canRenameTab(cloud(4), true, new Set(['doc-4'])), false);
  assert.equal(canRenameTab(cloud(4), true, new Set(['doc-5'])), true);
  // A file kept on this device has no account to ask (KAL-975).
  assert.equal(canRenameTab({ id: 'd', file: { id: 'device-1' } }, false), true);
});

test('serialize keeps order, the active document, and drops duplicates and local files', () => {
  const tabs = [home, cloud(2), local(9), cloud(1), { ...cloud(2), id: 'dupe' }];
  assert.deepEqual(serializeTabSession(tabs, 't1'), {
    v: 1,
    tabs: [{ id: 'doc-2', name: 'Doc 2.pdf' }, { id: 'doc-1', name: 'Doc 1.pdf' }],
    active: 'doc-1',
  });
  assert.equal(serializeTabSession(tabs, HOME).active, null, 'Home in front is saved as no active document');
  assert.equal(serializeTabSession(tabs, 't9').active, null);
});

test('saved per user; bad records and broken storage read as nothing', () => {
  const storage = memoryStorage();
  const session = serializeTabSession([home, cloud(1), cloud(2)], 't2');
  assert.equal(writeTabSession(storage, 'user-a', session), true);
  assert.deepEqual(readTabSession(storage, 'user-a'), session);
  assert.equal(readTabSession(storage, 'user-b'), null, 'another user sees nothing');
  assert.equal(tabSessionStorageKey(null), null);
  assert.equal(writeTabSession(storage, null, session), false, 'signed out: nothing written');

  storage.setItem(tabSessionStorageKey('user-c'), '{not json');
  assert.equal(readTabSession(storage, 'user-c'), null);
  storage.setItem(tabSessionStorageKey('user-c'), JSON.stringify({ v: 99, tabs: [] }));
  assert.equal(readTabSession(storage, 'user-c'), null);

  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
  assert.equal(readTabSession(throwing, 'user-a'), null);
  assert.equal(writeTabSession(throwing, 'user-a', session), false);
  assert.equal(readTabSession(null, 'user-a'), null);
});

test('restore plan: saved order, deleted or unshared documents skipped, open ones not doubled', () => {
  const session = {
    v: 1,
    tabs: [{ id: 'doc-3', name: '3' }, { id: 'gone', name: 'x' }, { id: 'doc-1', name: '1' }, { id: 'doc-2', name: '2' }],
    active: 'doc-1',
  };
  const library = [{ id: 'doc-1', name: 'Doc 1.pdf' }, { id: 'doc-2', name: 'Doc 2.pdf' }, { id: 'doc-3', name: 'Doc 3.pdf' }];
  const plan = planTabRestore(session, library, [home, cloud(2)]);
  assert.deepEqual(plan.rows.map((row) => row.id), ['doc-3', 'doc-1']);
  assert.deepEqual(plan.skipped, ['gone']);
  assert.equal(plan.activeDocumentId, 'doc-1');

  const activeGone = planTabRestore({ ...session, active: 'gone' }, library, [home]);
  assert.equal(activeGone.activeDocumentId, null, 'a vanished active document leaves Home in front');

  assert.deepEqual(planTabRestore(null, library, [home]), { rows: [], activeDocumentId: null, skipped: [] });
});

test('a document opened by a link takes its saved place in the strip, a new one goes last', () => {
  const order = ['doc-2', 'doc-1', 'doc-3'];
  const ids = (tabs) => stripInSavedOrder(tabs, order).map((tab) => tab.id);
  assert.deepEqual(ids([home, cloud(1), cloud(2), cloud(3)]), [HOME, 't2', 't1', 't3'], 'doc 1 came by link, before the others');
  assert.deepEqual(ids([home, cloud(9), cloud(2), cloud(1), cloud(3)]), [HOME, 't2', 't1', 't3', 't9'], 'doc 9 was not in the strip');
  assert.deepEqual(ids([home, local(5), cloud(2)]), [HOME, 't2', 't5'], 'a file with no id keeps going');
  assert.deepEqual(stripInSavedOrder([home, cloud(1)]), [home, cloud(1)]);
});

test('a document comes back on its page, at its zoom', () => {
  const zoomed = { ...cloud(1), viewState: { pageNum: 21, zoomMode: 'manual', scale: 1.38, place: { page: 22, x: 306, y: 785 } } };
  const fitted = { ...cloud(2), viewState: { pageNum: 7, zoomMode: 'fitWidth', scale: 1.01, place: { page: 7, x: 306, y: 410 } } };
  // Not brought to the front since the last start: it keeps the place it had.
  const waiting = { ...cloud(3), viewState: null, startAt: { page: 4, mode: 'fitPage' } };
  const untouched = { ...cloud(4), viewState: { pageNum: 1, zoomMode: 'fitPage', scale: 0.96 } };
  const storage = memoryStorage();
  writeTabSession(storage, 'user-a', serializeTabSession([home, zoomed, fitted, waiting, untouched], 't1'));
  const plan = planTabRestore(readTabSession(storage, 'user-a'), [1, 2, 3, 4].map((n) => ({ id: `doc-${n}` })));
  assert.deepEqual(plan.places, {
    'doc-1': { page: 22, mode: 'manual', scale: 1.38, x: 306, y: 785 },
    'doc-2': { page: 7, mode: 'fitWidth', x: 306, y: 410 },
    'doc-3': { page: 4, mode: 'fitPage' },
  });
  // A fitted sheet keeps the zoom it had, for a window of the same size.
  const fit = { scale: 0.7631, w: 1440, h: 868 };
  assert.deepEqual(savedPlace({ pageNum: 3, zoomMode: 'fitPage', scale: 0.76, place: { page: 3, x: 1, y: 2, fit } }), { page: 3, mode: 'fitPage', x: 1, y: 2, fit });
  assert.deepEqual(savedPlace({ page: 3, mode: 'fitPage', x: 1, y: 2, fit }), { page: 3, mode: 'fitPage', x: 1, y: 2, fit });
  assert.deepEqual(savedPlace({ page: 3, mode: 'fitPage', fit: { scale: 0, w: 1440, h: 868 } }), { page: 3, mode: 'fitPage' });
  // A set of mixed sheets keeps their sizes; a broken list is left out.
  const sizes = [[612, 792, 2], [1224, 792, 1]];
  assert.deepEqual(savedPlace({ page: 3, mode: 'fitPage', sizes }), { page: 3, mode: 'fitPage', sizes });
  for (const bad of [[[612, 792, 2]], [[612, 792, 2], [0, 792, 1]], [[612, 792, 2], [612, 792, 1.5]], 'x']) assert.deepEqual(savedPlace({ page: 3, mode: 'fitPage', sizes: bad }), { page: 3, mode: 'fitPage' });
  // A broken record opens at the start.
  for (const bad of [null, {}, { page: 0 }, { page: 'x', mode: 'manual', scale: 2 }, { page: 1, mode: 'manual', scale: 0 }]) assert.equal(savedPlace(bad), null);
});

test('the library counts as loaded only with a real document in it', () => {
  assert.equal(libraryHasLoaded([]), false);
  assert.equal(libraryHasLoaded([{ id: 'temp-1' }]), false);
  assert.equal(libraryHasLoaded([{ id: 'temp-1' }, { id: 'doc-1' }]), true);
});

test('the tab strip wiring: one guarded close path, no page-drop stub, restore wired', () => {
  const appShell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  const tabBar = readFileSync(new URL('../src/TabBar.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(appShell, /being implemented/);
  assert.doesNotMatch(tabBar, /application\/pdf-page/);
  assert.match(appShell, /<MemoTabBar[\s\S]{0,300}onTabClose=\{stableTabCloseRequest\}/);
  assert.match(appShell, /<MemoTabBar[\s\S]{0,400}onTabMenuAction=\{stableTabMenuAction\}/);
  assert.match(appShell, /onCloseAfterFailure=\{stableTabClose\}/, 'a failed load still closes without asking');
  assert.match(appShell, /useTabSession\(\{[\s\S]{0,450}enabled: true/, 'tab session persists at phone width too (#1723)');
  assert.match(tabBar, /onAuxClick=/);
  assert.match(tabBar, /onContextMenu=/);
});

test('the tab-strip dialog host stays out of the page flow (phone viewer not pushed off screen)', () => {
  // Found 2026-10-13: in-flow, the phone frame rule (#root.survey-hub-native-root
  // > div { height: 100% }) made this empty host a full screen tall and pushed
  // the whole phone viewer below the screen in the Expo shell.
  const src = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  const host = /<div data-tab-strip-dialogs="" style=\{\{([^}]*)\}\}>/.exec(src);
  assert.ok(host, 'tab-strip dialog host found');
  assert.match(host[1], /position: 'absolute'/);
  assert.match(host[1], /width: 0/);
});

// Codex on #817: account A's session expires and B signs in without a reload.
// The strip still holds A's tabs and `documents` still holds A's library until
// B's arrives.
test('account switch without a reload: restore waits for the new library and never saves the other account’s tabs', () => {
  const storage = memoryStorage();
  writeTabSession(storage, 'user-a', serializeTabSession([home, cloud(1)], 't1'));
  writeTabSession(storage, 'user-b', serializeTabSession([home, cloud(7)], 't7'));
  const libraryA = [{ id: 'doc-1', name: 'Doc 1.pdf' }];
  const libraryB = [{ id: 'doc-7', name: 'Doc 7.pdf' }];
  const session = createTabSessionController(() => storage);
  const restores = [];
  const onRestore = (plan) => restores.push(plan.rows.map((row) => row.id));

  // A signs in; A's library lands; A's tab comes back.
  let tabs = [home];
  // (Before A's load finishes the library carries no owner stamp.)
  session.restore({ userId: 'user-a', documents: [], documentsUserId: null, tabs, onRestore });
  assert.equal(session.save({ userId: 'user-a', tabs, activeTabId: HOME }), false, 'nothing written before the restore');
  session.restore({ userId: 'user-a', documents: libraryA, documentsUserId: 'user-a', tabs, onRestore });
  assert.deepEqual(restores, [['doc-1']]);
  assert.equal(session.save({ userId: 'user-a', tabs, activeTabId: HOME }), false, 'the restoring commit is skipped');
  tabs = [home, cloud(1), cloud(2)];
  assert.equal(session.save({ userId: 'user-a', tabs, activeTabId: 't2' }), true);

  // A's session expires: signed out, A's tabs stay in the strip.
  session.restore({ userId: null, documents: [], documentsUserId: null, tabs, onRestore });
  assert.equal(session.save({ userId: null, tabs, activeTabId: 't2' }), false);

  // B signs in while A's library is still the one in memory.
  session.restore({ userId: 'user-b', documents: libraryA, documentsUserId: 'user-a', tabs, onRestore });
  assert.equal(restores.length, 1, 'no restore against the other account’s library');
  assert.equal(session.save({ userId: 'user-b', tabs, activeTabId: 't2' }), false, 'nothing written for B yet');
  assert.deepEqual(readTabSession(storage, 'user-b').tabs.map((t) => t.id), ['doc-7'], 'B’s saved tabs untouched');

  // B's own library lands: B's tabs come back; A's ids are never written under B.
  session.restore({ userId: 'user-b', documents: libraryB, documentsUserId: 'user-b', tabs, onRestore });
  assert.deepEqual(restores[1], ['doc-7']);
  session.save({ userId: 'user-b', tabs, activeTabId: 't2' });
  tabs = [...tabs, cloud(7)];
  assert.equal(session.save({ userId: 'user-b', tabs, activeTabId: 't7' }), true);
  assert.deepEqual(readTabSession(storage, 'user-b'), { v: 1, tabs: [{ id: 'doc-7', name: 'Doc 7.pdf' }], active: 'doc-7' });
  assert.deepEqual(readTabSession(storage, 'user-a').tabs.map((t) => t.id), ['doc-1', 'doc-2'], 'A’s list kept as A left it');

  // Back to A: A's own open tabs count again, B's do not.
  const back = session.restore({ userId: 'user-a', documents: libraryA, documentsUserId: 'user-a', tabs, onRestore });
  assert.deepEqual(back.rows, [], 'doc-1 is already open in A’s own tab');
  assert.equal(restores.length, 2);
  session.save({ userId: 'user-a', tabs, activeTabId: 't1' });
  assert.deepEqual(readTabSession(storage, 'user-a'), {
    v: 1, tabs: [{ id: 'doc-1', name: 'Doc 1.pdf' }, { id: 'doc-2', name: 'Doc 2.pdf' }], active: 'doc-1',
  });
});

test('the library is stamped with its owner where it loads, and the restore reads that stamp', () => {
  const appShell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(appShell, /onLibraryUserChange=\{setDocumentsUserId\}/);
  assert.match(appShell, /useTabSession\(\{[\s\S]{0,200}documentsUserId,/);
  assert.match(dashboard, /onLibraryUserChange\?\.\([^;]*user\?\.id \|\| null\)\);\n\s*\}, \[supabaseDocuments\]\)/,
    'stamped only when a new list lands, never on the user change alone');
});

test('the open-tabs restore only runs against the whole library, never one project', () => {
  // Bugbot (#817): inside a project the Dashboard list holds that project's
  // documents only; restoring against it skipped other projects' saved tabs
  // and the next save overwrote the session with the shortened set.
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /onLibraryUserChange\?\.\(selectedProjectId \? null : \(user\?\.id \|\| null\)\)/);
});

test('an empty library that finished loading still restores (skipping all) and clears the stale session', () => {
  // Codex (#817): after archiving the last document the load returns zero
  // rows; restore must still complete so the old session is not replayed later.
  const storage = memoryStorage();
  writeTabSession(storage, 'user-a', serializeTabSession([home, cloud(1)], 't1'));
  const session = createTabSessionController(() => storage);
  const restores = [];
  const plan = session.restore({ userId: 'user-a', documents: [], documentsUserId: 'user-a', tabs: [home], onRestore: (p) => restores.push(p) });
  assert.ok(plan, 'restore completed');
  assert.deepEqual(plan.rows, []);
  assert.deepEqual(restores, []);
  assert.equal(session.save({ userId: 'user-a', tabs: [home], activeTabId: HOME }), true, 'save runs again');
  assert.deepEqual(readTabSession(storage, 'user-a')?.tabs ?? [], []);
  // The document coming back later does not reopen a tab.
  assert.equal(session.restore({ userId: 'user-a', documents: [{ id: 'doc-1', name: 'Doc 1.pdf' }], documentsUserId: 'user-a', tabs: [home], onRestore: (p) => restores.push(p) }), null);
  assert.deepEqual(restores, []);
});

test('Close without saving drops the local copy of exactly the unsaved local tabs (batch-6 follow-up)', () => {
  const tabs = [
    home,
    local(1, { hasUnsavedAnnotations: true }),
    local(2, { hasUnsavedAnnotations: false }),
    cloud(3, { hasUnsavedAnnotations: true }),
    local(4, { hasUnsavedAnnotations: true }),
  ];
  assert.deepEqual(tabIdsToDiscardOnClose(tabs, ['t1']), ['t1']);
  assert.deepEqual(tabIdsToDiscardOnClose(tabs, ['t2']), [], 'a saved local file keeps its copy');
  assert.deepEqual(tabIdsToDiscardOnClose(tabs, ['t3']), [], 'a cloud document never asks and keeps its synced changes');
  assert.deepEqual(tabIdsToDiscardOnClose(tabs, ['t1', 't2', 't3', 't4']), ['t1', 't4']);
  assert.deepEqual(tabIdsToDiscardOnClose(tabs, [HOME]), []);
  // The same tabs the confirm names: never drop what the person was not warned about.
  const confirm = closeConfirmFor({ tabs, closingIds: ['t1', 't4'], action: 'closeOthers' });
  assert.match(confirm.message, /^2 documents have changes that are not saved\. Closing loses them\.$/);

  const appShell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  // Only after the confirm said yes, and before the viewers unmount.
  assert.match(appShell, /if \(confirm && !\(await askTabConfirm\(confirm\)\)\) return;\s*(\/\/[^\n]*\n\s*)*for \(const tabId of tabIdsToDiscardOnClose\(tabsRef\.current, ids\)\) \{\s*window\.dispatchEvent\(new CustomEvent\(DISCARD_LOCAL_DRAFT_EVENT, \{ detail: \{ tabId \} \}\)\);\s*\}\s*closeTabsNow\(ids\);/);
  // The viewer puts the local copy back to the last Save and stops mirroring.
  assert.equal(DISCARD_LOCAL_DRAFT_EVENT, 'survey:discard-local-draft');
  assert.match(viewer, /window\.addEventListener\(DISCARD_LOCAL_DRAFT_EVENT, onDiscard\)/);
  assert.match(viewer, /const saved = savedAnnotationsByPageRef\.current \|\| \{\};\s*saveAnnotationsByPage\(pdfId, saved\);\s*saveCallouts\(pdfId, deriveCalloutsFromByPage\(saved\)\);/);
  assert.match(viewer, /if \(localDraftDiscardedRef\.current\) return;\s*saveAnnotationsByPage\(pdfId, annotationsByPage\);/);
  assert.match(viewer, /if \(!tabId \|\| !pdfId \|\| pdfFile\?\.id\) return undefined;/, 'cloud documents are left alone');
});

test('KAL-1052: closing a tab whose marks the device had no room for asks first', () => {
  const tabs = [
    { id: 'a', name: 'Plan.pdf', file: { id: 'doc-a' }, marksOnlyInOpenTab: true },
    { id: 'b', name: 'Other.pdf', file: { id: 'doc-b' } },
  ];
  const confirm = closeConfirmFor({ tabs, closingIds: ['a'], action: 'close' });
  assert.equal(confirm.message, '"Plan.pdf" has marks this device had no room to save. Closing now loses them.');
  assert.equal(confirm.danger, true);
  assert.equal(confirm.saveLabel, null);
  assert.equal(closeConfirmFor({ tabs, closingIds: ['b'], action: 'close' }), null);
});

test('KAL-1016: Home stays at the left while the documents scroll under it', () => {
  const bar = readFileSync(new URL('../src/TabBar.jsx', import.meta.url), 'utf8');
  assert.match(bar, /position: isHome \? 'sticky' : 'relative',\s*left: isHome \? 0 : undefined,/);
  // Sticky ends with the row it sits in, so the row is as wide as all its tabs.
  assert.match(bar, /minWidth: `max\(100%, \$\{[^`]*pdfTabs\.length \* PDF_TAB_MIN_WIDTH\}px\)`/);
  // The open document must not come to rest behind Home.
  assert.match(bar, /node\.offsetLeft - \(scroller\.querySelector\('\[data-home-tab\]'\)\?\.offsetWidth \|\| 0\)/);
});
