// Owner 2026-10-27: a browser <select> "looks nothing like any of our other
// dropdowns" and draws a white border. Off the phone, a pick-one list is the
// app's own drop-down: ValueSelect (src/components/ValueSelect.jsx), which is
// the toolbar's AnnotationDropdown. Phones keep the browser's own wheel
// (owner decision 3, 2026-07-12), so a phone-only branch may still render one.
//
// This is a ratchet: no file may gain a native <select>, and a file not
// listed here may have none. When you move one over, lower its count here in
// the same change; when a file reaches 0, drop it from the list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

const ALLOWED = {
  // Old edit modal inside the high-risk per-page layer.
  'src/PageAnnotationLayer.jsx': 2,
  // The phone layout's rows (the browser's wheel).
  'src/home/TemplatesEditor.jsx': 3,
  // Beta answer editors (nightly 'custom-answers'): all four are phone
  // branches (the browser's wheel); desktop uses ValueSelect.
  'src/home/AnswerSetEditor.jsx': 4,
  'src/components/TypedAnswerInput.jsx': 2,
  // Every pick list in Settings: the phone branch (the browser's wheel);
  // desktop uses ValueSelect.
  'src/components/settingsRows.jsx': 1,
  // Phone panel (the browser's wheel).
  'src/components/PageGridSettings.jsx': 1,
  // Item status / assignee pickers (nightly 'marker-tracking'): the phone
  // branch keeps the wheel; desktop uses ValueSelect.
  'src/components/SurveyMarkerTracking.jsx': 1,
  // Use your own spreadsheet (beta 'own-excel-layouts'): the phone branch
  // keeps the browser's wheel for each column; desktop uses ValueSelect.
  'src/home/OwnExcelLayoutDialog.jsx': 1,
  // Review status / owner (beta 'document-review'): the phone branch keeps
  // the browser's wheel; desktop uses ValueSelect.
  'src/home/DocumentReviewBits.jsx': 1,
  // Sheet register Edit details (beta 'sheet-register'): the phone branch
  // keeps the browser's wheel for Discipline.
  'src/home/SheetRegisterBits.jsx': 1,
  // Upload review discipline pickers (beta 'upload-review'): the phone
  // branch keeps the browser's wheel.
  'src/components/UploadReviewModal.jsx': 1,
  // Admin-only page.
  'src/home/KitsAdminPage.jsx': 1,
  // New / Import page size: the phone branch keeps the browser's wheel;
  // desktop uses ValueSelect.
  'src/home/SuiteImportModal.jsx': 1,
  // Save to library card (beta 'mark-library'): the phone branch keeps the
  // browser's wheel; desktop uses ValueSelect.
  'src/markLibrary/MarkLibrarySaveDialog.jsx': 1,
  // Projects Issues and Tasks fields (beta 'project-issues'): the phone
  // branch keeps the browser's wheel; desktop uses ValueSelect.
  'src/projectItems/ProjectItemsPanel.jsx': 1,
  // Other templates page size (beta 'home-templates'): the phone branch
  // keeps the browser's wheel; desktop uses ValueSelect.
  'src/home/PaperTemplatesDialog.jsx': 1,
  // Photos filter Uploaded within (beta 'project-photos'): the phone branch
  // keeps the browser's wheel; desktop uses ValueSelect.
  'src/projectPhotos/ProjectPhotosPanel.jsx': 1,
};

// A JSX <select> element at the start of a line (comments that mention
// "<select>" in prose do not count).
const NATIVE_SELECT = /^\s*(?:return \(?\s*)?<select(?:\s|>|$)/gm;

function jsxFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!['__tests__', 'prototype', 'mobile'].includes(name)) jsxFiles(path, out);
    } else if (name.endsWith('.jsx')) out.push(path);
  }
  return out;
}

test('no native <select> outside the phone layouts and the listed files, and no file gains one', () => {
  const over = [];
  for (const path of jsxFiles(join(root, 'src'))) {
    const file = relative(root, path).split('\\').join('/');
    const count = (readFileSync(path, 'utf8').match(NATIVE_SELECT) || []).length;
    const max = ALLOWED[file] ?? 0;
    if (count > max) over.push(`${file}: ${count} native <select> (max ${max}); use ValueSelect`);
  }
  assert.deepEqual(over, []);
});

test('ValueSelect is the shared drop-down, and its list is the topmost popover while open', () => {
  const source = readFileSync(join(root, 'src/components/ValueSelect.jsx'), 'utf8');
  assert.match(source, /import AnnotationDropdown from '\.\/AnnotationDropdown\.jsx';/);
  assert.match(source, /watchLightPopover\(/);
  const css = readFileSync(join(root, 'src/components/ValueSelect.css'), 'utf8');
  // Over every dialog (theme Z_INDEX.modalOverlay is 10000).
  assert.match(css, /\.annotation-dropdown__popover\.value-select__menu \{\s*z-index: 10000;/);
  // The trigger stays the borderless setting pill: no border anywhere.
  assert.doesNotMatch(css, /border:\s*1px/);
});

test('a phone pick list wears the app\'s own arrow, not the browser\'s', () => {
  const css = readFileSync(join(root, 'src/components/ValueSelect.css'), 'utf8');
  const dressed = [...css.matchAll(/select(?:\.|:is\()([^{:]*?)\)? \{\s*-webkit-appearance: none;/g)]
    .flatMap((m) => m[1].match(/[a-z]+(?:-[a-z]+)+/g));
  assert.ok(dressed.includes('phone-pick'));
  // The old edit modal and the admin page are not phone screens; the grid's
  // unit is a bare word by design (PageGridSettings.css). New / Import's list
  // is clear, over a box that draws the same arrow (newImport.css). Settings'
  // list wears it in the suite's own file.
  assert.match(readFileSync(join(root, 'src/home/settingsWindow.css'), 'utf8'), /\.kvset \.kvset-pick \{[^}]*var\(--select-arrow[^}]*appearance: none/);
  const left = new Set(['src/PageAnnotationLayer.jsx', 'src/home/KitsAdminPage.jsx', 'src/components/PageGridSettings.jsx', 'src/home/SuiteImportModal.jsx', 'src/components/settingsRows.jsx']);
  const bare = [];
  for (const file of Object.keys(ALLOWED)) {
    if (left.has(file)) continue;
    const text = readFileSync(join(root, file), 'utf8');
    if (!dressed.some((name) => text.includes(name))) bare.push(file);
  }
  assert.deepEqual(bare, []);
});
