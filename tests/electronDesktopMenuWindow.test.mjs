// #2351 Ctrl/Cmd+W closes the document, not the app, and the window's close
// button saves through the quit path. #2352 View's zoom items zoom the PDF,
// like the keys beside them. #2354 the window has a minimum size.
// Drives the real src/electron-main.js with a stub electron (Linux rules).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  assert.deepEqual(r['close:first'], { prevented: true, hidden: 0, quits: 1 });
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

test('macOS puts Quit in the application menu and keeps the app running on window close', () => {
  const mac = spawnSync(process.execPath, [path.join(repo, 'tests', 'helpers', 'electronMenuWindowHarness.cjs'), repo, base, 'darwin'], { encoding: 'utf8', env, timeout: 60_000 });
  assert.equal(mac.status, 0, mac.stderr);
  const data = Object.fromEntries(mac.stdout.split('\n').filter(line => line.startsWith('{')).map(line => {
    const { name, value } = JSON.parse(line);
    return [name, value];
  }));
  assert.deepEqual(data.quitMenus, [0]);
  assert.deepEqual(data.file.at(-1), { label: 'Close Document', accelerator: 'CmdOrCtrl+W' });
  assert.deepEqual(data['closeDocument:sent'], ['menu:close-document']);
  assert.deepEqual(data['close:first'], { prevented: false, hidden: 0, quits: 0 });
  // A key press goes to what is typed in, the Save window's name box included.
  assert.deepEqual(data['edit:inTextBox'], { edits: ['paste', 'undo:'], keys: 0 });
});

test('Edit menu rows reach the drawing first, then the text box', () => {
  assert.deepEqual(r.edit.map((i) => i.label), ['Undo', 'Redo', 'Cut', 'Copy', 'Paste', 'Select All']);
  assert.ok(r.edit.every((i) => i.registerAccelerator === false && !i.role));
  assert.deepEqual(r['edit:onDrawing'].keys.map((k) => [k.key, k.ctrlKey]), [['z', true], ['c', true]]);
  assert.deepEqual(r['edit:onDrawing'].edits, [], 'the drawing took the key');
  assert.deepEqual(r['edit:inTextBox'], { edits: ['paste', 'undo'], keys: 0 }, 'a key press is never sent to the page twice');
});

test('a second copy hands over to the open window; the Mac Dock icon opens a closed one', () => {
  assert.deepEqual(r.secondCopy, { windows: 1 });
  const source = readFileSync(path.join(repo, 'src', 'electron-main.js'), 'utf8');
  assert.match(source, /if \(!isFirstCopy\) app\.exit\(0\);/);
  const mac = spawnSync(process.execPath, [path.join(repo, 'tests', 'helpers', 'electronMenuWindowHarness.cjs'), repo, base, 'darwin'], { encoding: 'utf8', env, timeout: 60_000 });
  assert.match(mac.stdout, /\{"name":"dockIcon","value":\{"windows":2\}\}/);
});

test('Open PDF opens for whoever is signed in now, not for the first draw', () => {
  const home = readFileSync(path.join(repo, 'src', 'Dashboard.jsx'), 'utf8');
  const wired = home.slice(home.indexOf('electronAPI.onOpenPdfMenu(() => {')).slice(0, 500);
  assert.match(wired, /handleUploadClickRef\.current\?\.\(\);/);
});

test('a sign-in page that cannot be reached brings the app back and says why', () => {
  const source = readFileSync(path.join(repo, 'src', 'electron-main.js'), 'utf8');
  const handler = source.slice(source.indexOf("win.webContents.on('did-fail-load'")).slice(0, 1200);
  assert.match(handler, /!isMainFrame \|\| errorCode === -3 \|\| !\/\^https:\/\.test\(validatedURL/);
  assert.match(handler, /win\.loadFile\(distPath\)\.then\(\(\) => dialog\.showMessageBox\(win/);
});
