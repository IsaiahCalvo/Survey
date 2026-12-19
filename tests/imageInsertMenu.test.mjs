// Owner 2026-12-08: Image and Camera are one button. Image opens Upload image
// and Take photo (components/ImageInsertMenu.jsx); with the camera flag off
// it goes straight to the file picker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FIVE_GROUP_INSERT_IDS } from '../src/utils/toolbarRows.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the Insert row has Image and no Camera', () => {
  assert.ok(FIVE_GROUP_INSERT_IDS.includes('image'));
  assert.ok(!FIVE_GROUP_INSERT_IDS.includes('camera'));
});

test('the menu offers Upload image, then Take photo, in the shared action menu', () => {
  const menu = read('src/components/ImageInsertMenu.jsx');
  assert.match(menu, /\{ id: 'upload', label: 'Upload image', icon: 'upload' \}[\s\S]*\{ id: 'camera', label: 'Take photo', icon: 'camera' \}/);
  assert.match(menu, /className="hub-menu"/);
  assert.match(menu, /className="hub-menu__item"/);
  // It fades out like every menu, and closes on Escape or a press outside.
  assert.match(menu, /'data-motion-kind': 'menu'/);
  assert.match(menu, /event\.key !== 'Escape'/);
  assert.match(menu, /document\.addEventListener\('pointerdown', onPointerDown, true\)/);
  // Camera off: no menu, the file picker at once.
  assert.match(menu, /if \(!camera\) \{\n\s*pickImageToInsert\(\);\n\s*return;/);
  // Take photo opens the same camera Camera did.
  assert.match(menu, /if \(id === 'camera'\) \{\n\s*win\?\.dispatchEvent\(new CustomEvent\(IMAGE_CAMERA_OPEN_EVENT\)\);/);
  assert.doesNotMatch(menu, /\btitle=/);
});
