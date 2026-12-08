// #2351 Ctrl/Cmd+W closes the document, not the app, and the window's close
// button saves through the quit path. #2352 View's zoom items zoom the PDF,
// like the keys beside them. #2354 the window has a minimum size. #2351
// quitting with unsaved local files asks Save / Don't Save / Cancel.
// Drives the real src/electron-main.js with a stub electron (Linux rules).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unsavedLocalTabs } from '../src/tabs/tabStrip.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = mkdtempSync(path.join(tmpdir(), 'desk-menu-'));
test.after(() => rmSync(base, { recursive: true, force: true }));
const env = { ...process.env };
delete env.NODE_ENV;
const run = spawnSync(process.execPath, [path.join(repo, 'tests', 'helpers', 'electronMenuWindowHarness.cjs'), repo, base], { encoding: 'utf8', env, timeout: 60_000 });
const r = Object.fromEntries(run.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => { const { name, value } = JSON.parse(l); return [name, value]; }));

test('the harness loaded electron-main', () => {
  assert.equal(run.status, 0, run.stderr);
});

test('#2354 the window stops at 800 x 700', () => {
  assert.deepEqual(r.minSize, [800, 700]);
});

test('#2351 Ctrl+W is File > Close Document and asks the page to close the tab', () => {
  assert.deepEqual(r.file, [
    { label: 'Close Document', accelerator: 'CmdOrCtrl+W' },
    { role: 'quit' },
  ]);
  assert.ok(!r.window.some((i) => i.role === 'close' || i.accelerator === 'CmdOrCtrl+W'), 'Window menu no longer owns Ctrl+W');
  assert.deepEqual(r['closeDocument:sent'], ['menu:close-document']);
});

test('#2351 the window close button goes through app.quit so open documents save first', () => {
  assert.deepEqual(r['close:first'], { prevented: true, quits: 1 });
});

test('#2352 View zoom items zoom the PDF and leave the keys to the PDF handler', () => {
  assert.deepEqual(r.view, [
    { label: 'Fit Page', accelerator: 'CmdOrCtrl+0', registerAccelerator: false },
    { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', registerAccelerator: false },
    { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', registerAccelerator: false },
    { role: 'togglefullscreen' },
  ]);
  assert.deepEqual(r['zoom:js'].map((js) => js.match(/direction: '(\w+)'/)?.[1]), ['in', 'out', 'reset']);
  assert.ok(r['zoom:js'].every((js) => js.includes("new CustomEvent('pdf-zoom'")));
});

test('#2351 the page closes the front document tab on Close Document (source pins)', () => {
  const preload = readFileSync(path.join(repo, 'src', 'preload.js'), 'utf8');
  assert.match(preload, /onCloseDocumentMenu: \(callback\) => \{[\s\S]*?ipcRenderer\.on\('menu:close-document', subscription\)/);
  const shell = readFileSync(path.join(repo, 'src', 'AppShell.jsx'), 'utf8');
  assert.match(shell, /window\.electronAPI\.onCloseDocumentMenu\(\(\) => \{\s*const tabId = activeTabIdRef\.current;\s*if \(tabId && tabId !== HOME_TAB_ID\) requestCloseTabsRef\.current\(\[tabId\], 'close'\);/);
});

test('#2351 quitting with an unsaved local file asks Save / Don\'t Save / Cancel; Cancel keeps the app open', () => {
  assert.equal(r['quit:cancel:prevented'], true);
  assert.deepEqual(r['quit:cancel:prompt'], {
    type: 'warning',
    buttons: ['Save', "Don't Save", 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
    message: 'Save changes to "plan.pdf" before quitting?',
    detail: "If you don't save, your changes are lost.",
  });
  // Cancel: no quit, the window stays, nothing is saved or dropped.
  assert.deepEqual(r['quit:cancel'], { quits: 1, hidden: 0, shown: 0, beforeQuitSent: 0, decisions: 0 });
});

test('#2351 Save writes the files first, then the quit goes on through the usual save step', () => {
  assert.equal(r['quit:save:decision'], 'save');
  assert.equal(r['quit:save:promptMessage'], 'Save changes to 2 documents before quitting?');
  assert.deepEqual(r['quit:save'], { quits: 2, hidden: 1, shown: 0, beforeQuitSent: 0 });
  // The second before-quit (from app.quit) is the old save-the-app-copy step.
  assert.deepEqual(r['quit:save:second'], { prevented: true, quits: 2, hidden: 1, shown: 0, beforeQuitSent: 1 });
});

test('#2351 only local files with unsaved marks are listed for the quit prompt', () => {
  const tabs = [
    { id: 'home', isHome: true },
    { id: 'a', name: 'plan.pdf', file: { name: 'plan.pdf' }, hasUnsavedAnnotations: true },
    { id: 'b', name: 'clean.pdf', file: { name: 'clean.pdf' }, hasUnsavedAnnotations: false },
    { id: 'c', name: 'cloud.pdf', file: { id: 'doc-1', name: 'cloud.pdf' }, hasUnsavedAnnotations: true },
  ];
  assert.deepEqual(unsavedLocalTabs(tabs).map((t) => t.id), ['a']);
  assert.deepEqual(unsavedLocalTabs(null), []);
});

test('#2351 the page answers the quit check and saves or drops each file (source pins)', () => {
  const preload = readFileSync(path.join(repo, 'src', 'preload.js'), 'utf8');
  assert.match(preload, /ipcRenderer\.on\('app:quitListUnsaved'/);
  assert.match(preload, /ipcRenderer\.on\('app:quitDecision'/);
  assert.match(preload, /replyQuit: \(payload\) => ipcRenderer\.send\('app:quitReply', payload\)/);
  const shell = readFileSync(path.join(repo, 'src', 'AppShell.jsx'), 'utf8');
  assert.match(shell, /api\.onQuitListUnsaved\(/);
  assert.match(shell, /new CustomEvent\(DISCARD_LOCAL_DRAFT_EVENT, \{ detail: \{ tabId \} \}\)/);
  assert.match(shell, /new CustomEvent\(SAVE_LOCAL_BEFORE_QUIT_EVENT, \{ detail \}\)/);
  assert.match(shell, /results\.length === tabIds\.length && results\.every\(\(saved\) => saved === true\)/);
  const viewer = readFileSync(path.join(repo, 'src', 'PDFViewer.jsx'), 'utf8');
  assert.match(viewer, /window\.addEventListener\(SAVE_LOCAL_BEFORE_QUIT_EVENT, onSaveBeforeQuit\)/);
  assert.match(viewer, /onBeforeQuit\(\(payload\) => \{[\s\S]{0,200}?if \(localDraftDiscardedRef\.current\) \{\s*window\.electronAPI\?\.notifySaveComplete\?\.\(\{ saved: true, quitAttemptId: payload\?\.quitAttemptId \}\);[\s\S]{0,80}?return handleBeforeQuit\(payload\);/);
  assert.match(viewer, /await handleSaveDocument\(true\);\s*return \(await saveToLinkedFileRef\.current\?\.\(\)\) === true;/);
});
