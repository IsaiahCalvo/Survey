// Survey #2446: where a device is (Building, Wing, Floor, Location) goes out with
// Export data, the annotations export (XFDF) and the annotated PDF, and an exported
// workbook still comes back in without the new columns reading as checklist lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { formatSurveyMarkerContents } from '../src/utils/pdfAnnotationsPdfLib.js';
import { blankPlaceHeaders, placeColumnsFor, readColumnMap, readSheetMap, writeSheetMap } from '../src/services/excelSheetMap.js';
import { buildSheetLayout } from '../src/services/exportFormats/sheetLayout.js';
import { DEFAULT_EXPORT_KIT_ID, getExportKit } from '../src/services/exportFormats/registry.js';

test('the marker text in an XFDF and an annotated PDF says where the device is', () => {
  assert.equal(
    formatSurveyMarkerContents({ name: 'CAM-A1', entityName: 'GC', building: 'Main', wing: 'East', floor: '1', location: 'Lobby A', note: { text: 'Above the desk' } }),
    'CAM-A1 · Entity: GC · Building: Main · Wing: East · Floor: 1 · Location: Lobby A · Note: Above the desk',
  );
  assert.equal(formatSurveyMarkerContents({ name: 'CAM-A1', building: null, wing: '', floor: ' ', location: undefined }), 'CAM-A1');
});

test('a sheet gets a column only for a place one of its markers has', () => {
  assert.deepEqual(placeColumnsFor([{ name: 'A' }, { building: '', wing: null }], ['Item']), []);
  assert.deepEqual(placeColumnsFor([{ location: 'Lobby A' }, { floor: '2' }], ['Item', 'Notes']), [
    { field: 'floor', header: 'Floor' }, { field: 'location', header: 'Location' },
  ]);
  // A checklist line of the same name keeps its own column.
  assert.deepEqual(placeColumnsFor([{ location: 'Lobby A' }], ['Item', 'location']), [{ field: 'location', header: 'Location (device)' }]);
});

async function saved(headers, entry) {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Cameras - Main').addRow(headers);
  writeSheetMap(book.addWorksheet('_SurveyMetadata'), [entry]);
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(await book.xlsx.writeBuffer());
  return loaded;
}

test('an exported workbook comes back with only its own columns to read', async () => {
  const checklist = [{ id: 'c1', text: 'Works' }];
  const { headerRow } = buildSheetLayout(getExportKit(DEFAULT_EXPORT_KIT_ID), checklist);
  const placeColumns = placeColumnsFor([{ floor: '1', location: 'Lobby A' }], headerRow);
  const headers = [...headerRow, ...placeColumns.map((c) => c.header), 'Mounting height'];
  const workbook = await saved(headers, { sheetName: 'Cameras - Main', moduleId: 'm', categoryId: 'k', checklistHeaders: [{ itemId: 'c1', header: 'Works' }], placeColumns });
  const read = blankPlaceHeaders([...headers], { sheetName: 'Cameras - Main', workbook });
  assert.deepEqual(read, [...headerRow, '', '', 'Mounting height']);
  // The older lists read as before.
  assert.deepEqual(readSheetMap(workbook).get('Cameras - Main'), { moduleId: 'm', categoryId: 'k' });
  assert.deepEqual([...readColumnMap(workbook).get('Cameras - Main')], [['Works', 'c1']]);
});

test('a Location column someone adds in Excel is still a new checklist line', async () => {
  const headers = ['Row ID', 'Item', 'Notes', 'Location'];
  const workbook = await saved(headers, { sheetName: 'Cameras - Main', moduleId: 'm', categoryId: 'k', checklistHeaders: [], placeColumns: [] });
  assert.deepEqual(blankPlaceHeaders([...headers], { sheetName: 'Cameras - Main', workbook }), headers);
  assert.deepEqual(blankPlaceHeaders([...headers], { sheetName: 'Cameras - Main', workbook: new ExcelJS.Workbook() }), headers);
});

test('Export data writes the columns and both imports skip them', () => {
  const viewer = fs.readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /headerRow\.push\(\.\.\.placeColumns\.map\(\(col\) => col\.header\)\)/);
  assert.match(viewer, /\.\.\.placeColumns\.map\(\(col\) => actualSurveyMarker\?\.\[col\.field\] \|\| ''\)/);
  assert.equal(viewer.match(/blankPlaceHeaders\(headerRow, \{ sheetName: sheetMatch\.exportedSheetName \|\| sheetName, workbook \}\)/g).length, 2);
});
