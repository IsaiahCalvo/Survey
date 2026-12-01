// Tester reports, batch P (Dec 1): Grok's retest fails on #1887, #1889,
// #1641 and #1890.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { endsClickedPageHold, holdsClickedPick } from '../src/sidebar/clickedPageHold.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('#1641: the clicked page holds however late the viewer reports a new current page', () => {
  assert.equal(holdsClickedPick({ key: 'p1' }, 'p2'), true);
  assert.equal(holdsClickedPick({ key: 'p1' }, 'p1'), false);
  assert.equal(holdsClickedPick(null, 'p2'), false);
});

test('#1641: only the user moving the view ends the hold, never a lone Shift', () => {
  const inside = { id: 'thumb' };
  const panel = { contains: (node) => node === inside };
  assert.equal(endsClickedPageHold({ type: 'keydown', key: 'Shift' }, panel), false);
  assert.equal(endsClickedPageHold({ type: 'keydown', key: 'Meta' }, panel), false);
  assert.equal(endsClickedPageHold({ type: 'pointerdown', target: inside }, panel), false);
  assert.equal(endsClickedPageHold({ type: 'scroll' }, panel), false);
  assert.equal(endsClickedPageHold({ type: 'keydown', key: 'PageDown' }, panel), true);
  assert.equal(endsClickedPageHold({ type: 'wheel' }, panel), true);
  assert.equal(endsClickedPageHold({ type: 'touchmove' }, panel), true);
  assert.equal(endsClickedPageHold({ type: 'pointerdown', target: { id: 'viewer' } }, panel), true);
});

test('#1889: a rename checks against the name the user saw when they began, not a refreshed one', () => {
  const src = read('src/home/ProjectsFolderTree.jsx');
  assert.match(src, /const renameProject = useCallback\(\(id, name, expectedName\) => \{/);
  assert.match(src, /const seen = typeof expectedName === 'string' \? \{ \.\.\.project, name: expectedName \} : project;/);
  assert.match(src, /renameProject\(target\.id, next, target\.name\);/);
  assert.match(src, /renameProject\(nameDraft\.id, name, nameDraft\.baseName\);/);
  assert.match(src, /baseName: projectById\.get\(id\)\?\.name \?\? ''/);
  assert.match(src, /renameProject\(open\.id, name, e\.currentTarget\.dataset\.baseName\);/);
  // The save passes that name on as the check the database update makes.
  const dash = read('src/Dashboard.jsx');
  assert.match(dash, /\{ expectedName: project\.name \}/);
});

test('#1887: the sheet bar shows the word Sheet beside its count', () => {
  const src = read('src/sheets/SheetSetBar.jsx');
  assert.match(src, /<span className="sheet-set-bar__count-word">Sheet<\/span>\{' '\}/);
  assert.match(src, /<span className="nums" data-sheet-count>\{index \+ 1\} \/ \{count\}<\/span>/);
});

test('#1890: the closed drop-down label is a block line, so its ellipsis shows', () => {
  const css = read('src/components/ValueSelect.css');
  assert.match(css, /\.value-select \.chrome-pill__label \{\n\s*display: block;\n\s*overflow: hidden;\n\s*white-space: nowrap;\n\s*text-overflow: ellipsis;/);
});
