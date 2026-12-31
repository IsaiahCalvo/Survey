import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('the shortcuts sheet mounts at the screen root with an opaque theme fill', () => {
  const overlay = source('components/KeyboardShortcutsOverlay.jsx');
  assert.match(overlay, /return createPortal\([\s\S]*role="dialog"[\s\S]*background: COLORS.background.tertiary,[\s\S]*document.body/);
  const fill = source('styles/tokens.css').match(/--surface-2:\s*([^;]+);/g);
  assert.ok(fill.length > 0);
  for (const declaration of fill) assert.match(declaration, /#[a-f\d]{6};$/i);
});

test('both mobile zoom readouts and their step limits use the applied viewer scale', () => {
  assert.match(source('PDFViewer.jsx'), /zoomScale: scale,/);
  const header = source('mobile/MobilePdfViewerChrome.jsx');
  assert.match(header, /Math.round\(bottomToolbarApi\?\.zoomScale \* 100\)/);
  for (const [comparison, limit] of [['<=', 'MIN'], ['>=', 'MAX']]) {
    assert.equal(header.split(`disabled={zoomPercent ${comparison} MOBILE_ZOOM_${limit}_PERCENT}`).length - 1, 1);
  }
  // The other readout is the View drawer's slider and field (KAL-1064).
  assert.match(header, /<ViewSheet[\s\S]{0,400}percent=\{zoomPercent\}/);
});

test('desktop Add bookmark prefills the current page and keeps an edited page draft', () => {
  const bookmarks = source('sidebar/BookmarksPanel.jsx');
  const addButton = bookmarks.slice(bookmarks.indexOf('label="Add bookmark"'));
  assert.match(addButton.slice(0, addButton.indexOf('/>')), /onClick=\{toggleCreateMenu\}/);
  const toggle = bookmarks.slice(bookmarks.indexOf('const toggleCreateMenu ='));
  assert.match(toggle.slice(0, toggle.indexOf('setShowCreateMenu(')), /!showCreateMenu && !hasPageDraft && pageNum > 0[\s\S]*setNewBookmarkPages\(autoPage\)/);
});

test('the project file menu only supplies Duplicate, Move and Copy to editors and owners', () => {
  const project = source('home/ProjectsFolderTree.jsx');
  assert.match(project, /const canTransferOpenFiles = projectRoleFor\(open\) !== 'viewer';/);
  const menu = project.slice(project.indexOf('{fileMenu &&'));
  const actions = [...menu.matchAll(/\.\.\.\(canTransferOpenFiles \? \[([\s\S]*?)\] : \[\]\)/g)].map((m) => m[1]).join('\n');
  for (const label of ['Duplicate', 'Move to project…', 'Copy to project…', 'Copy']) {
    assert.ok(actions.includes(`label: '${label}'`), label);
  }
});

test('the guest sample opens locally before the sign-in check, even with no device storage', () => {
  const dashboard = source('Dashboard.jsx');
  const drop = dashboard.slice(dashboard.indexOf('const handleDroppedFiles ='));
  assert.match(drop, /if \(!user && sample\) \{\s*onDocumentSelect\(asPdfFile\(pdfs\[0\]\)\);[\s\S]*?return \{ added: 0,[\s\S]*?if \(!user\) \{[\s\S]*?onShowAuthModal\(\);/);
  assert.match(source('home/useSampleDrawing.js'), /onDropFiles\(\[file\], \{ projectId: null, open: true, sample: true \}\)/);
});
