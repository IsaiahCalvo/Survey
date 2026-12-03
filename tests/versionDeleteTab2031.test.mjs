/* #2031 (Claude wave 3 tester): deleting the open version opened the copy
   that took its place in a new tab, so the strip showed two tabs with one
   file name. The stand-in now takes the deleted copy's tab, and if it is
   already open elsewhere the deleted copy's tab closes. Undo does the same
   in reverse. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('#2031: a deleted open version hands its tab to the stand-in, and Undo hands it back', () => {
  const hook = read('src/components/DocumentVersionsButton.jsx');
  const del = hook.slice(hook.indexOf('const deleteVersion = useCallback('), hook.indexOf('const compareWith = useCallback('));
  assert.match(del, /if \(wasOpen && standIn\) await openVersion\(\{ id: standIn \}, \{ replaceOpen: true \}\);/);
  assert.match(del, /await openVersion\(\{ id: receipt\.documentId \}, \{ replaceOpen: true \}\);/);
  const open = hook.slice(hook.indexOf('const openVersion = useCallback('), hook.indexOf('const deleteVersion = useCallback('));
  assert.match(open, /row\.file_path, replaceOpen \? \{ replaceOpen: true \} : undefined\);/);
  // An ordinary pick in the Versions list still opens as before.
  assert.match(open, /async \(version, \{ replaceOpen = false \} = \{\}\) =>/);
});

test('#2031: the shell replaces the open tab, or closes it when the stand-in is open elsewhere', () => {
  const shell = read('src/AppShell.jsx');
  const fn = shell.slice(shell.indexOf('const handleDocumentSelect = ('), shell.indexOf('// Clear the opening flag after a short delay'));
  assert.match(fn, /const replaceOpenTabId = options\?\.replaceOpen && activeTabIdRef\.current !== HOME_TAB_ID/);
  assert.match(fn, /if \(existingTab && replaceOpenTabId && existingTab\.id !== replaceOpenTabId\) \{\s+setTimeout\(\(\) => closeTabsNowRef\.current\?\.\(\[replaceOpenTabId\]\), 0\);/);
  assert.match(fn, /const replaceTabId = options\?\.replaceTabId \|\| replaceOpenTabId;/);
});

test('#2031 recheck: Undo reads the tabs open now, not the ones its toast saw', () => {
  const shell = read('src/AppShell.jsx');
  const fn = shell.slice(shell.indexOf('const handleDocumentSelect = ('), shell.indexOf('// Clear the opening flag after a short delay'));
  assert.match(fn, /const openTabs = options\?\.replaceOpen \? \(tabsRef\.current \|\| tabs\) : tabs;/);
  assert.match(fn, /const existingTab = openTabs\.find\(tab => isSameDocumentTab\(tab, file, filePath\)\);/);
  // The ref is the live tab list.
  assert.match(shell, /const tabsRef = useRef\(tabs\);\n\s+tabsRef\.current = tabs;/);
});
