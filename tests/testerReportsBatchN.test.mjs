// Tester reports, batch N (Nov 30).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('#1886: a page added in Walkthru does not count as page 1000003 in the preview', async () => {
  const { summarizeWalkPreview } = await import('../src/suite/walkthruHandoff.js');
  const floorId = '11111111-1111-4111-8111-111111111111';
  const assetId = '22222222-2222-4222-8222-222222222222';
  const preview = summarizeWalkPreview({
    floors: [{
      id: floorId,
      page_count: 2,
      asset: { storage_path: 'a.pdf', format: 'pdf' },
      nodes: [{ id: 'n1', page_index: 1_000_002, node_type_id: null }],
      pageLocations: [{ page_index: 1_000_002, building: 'Numbat Hall' }],
    }],
    pageOrder: [
      { floorId, assetId, pageIndex: 0 },
      { floorId, assetId, pageIndex: 1 },
      { floorId, assetId, pageIndex: 1_000_002, blank: true },
    ],
  });
  assert.equal(preview.pages, 3);
});

test('#1887: the sheet bar says its count is sheets in the project, not pages', () => {
  const src = read('src/sheets/SheetSetBar.jsx');
  assert.match(src, /tip\(`Sheet \$\{index \+ 1\} of \$\{count\} in this project`, 'above'\)/);
});

test('#1890: long names in a drop-down end in an ellipsis and wrap to two lines in the list', () => {
  const jsx = read('src/components/ValueSelect.jsx');
  assert.match(jsx, /: \(option\) => <span className="value-select__option-label">\{option\.label\}<\/span>\}/);
  const css = read('src/components/ValueSelect.css');
  assert.match(css, /\.value-select \.chrome-pill__label \{[^}]*text-overflow: ellipsis;/);
  assert.match(css, /-webkit-line-clamp: 2;/);
});

test('the preview names a page with no PDF drawing before Add walk (#2186)', async () => {
  const { summarizeWalkPreview } = await import('../src/suite/walkthruHandoff.js');
  const floor = (name, asset) => ({ id: name, name, asset, nodes: [{ id: `${name}-n`, node_type_id: 't', page_index: 0 }] });
  const preview = summarizeWalkPreview({
    floors: [
      floor('First floor', null),
      floor('Roof', { storage_path: 'a/roof.pdf', format: 'pdf' }),
      floor('', { storage_path: 'a/photo.heic', format: 'heic' }),
    ],
  });
  assert.equal(preview.drawings, 1);
  assert.deepEqual(preview.skippedNames, ['First floor', 'Unnamed']);
  assert.deepEqual(summarizeWalkPreview(null).skippedNames, []);
});
