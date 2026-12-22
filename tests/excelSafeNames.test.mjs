// Export data: names the user typed never stop the workbook or break it.
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { excelNameList, excelText, sheetNamer } from '../src/services/excelSafeNames.js';

test('every tab gets a name Excel takes', () => {
  const name = sheetNamer(['_SurveyMetadata']);
  const wb = new ExcelJS.Workbook();
  const add = (category, module) => { const n = name(category, module); wb.addWorksheet(n); return n; };
  assert.equal(add('Door', 'Final'), 'Door - Final');
  // Excel takes "door" and "Door" for the same name.
  assert.equal(add('door', 'Final'), 'door - Final (2)');
  // It refuses a ' at either end.
  assert.equal(add("'Old' door", "Owners'"), "Old' door - Owners");
  assert.equal(add('Door 1/2 [A]: east?', 'Rough-in'), 'Door 12 A east - Rough-in');
  const long = add('Access Control Door With Electrified Hardware', 'Final');
  assert.equal(long.length, 31);
  assert.equal(add('Access Control Door With Electrified Hardware type 2', 'Final'), `${long.slice(0, 27)} (2)`);
});

test('a " in an entity name is written twice, and a comma means no list', () => {
  assert.equal(excelText('12" pipe'), '"12"" pipe"');
  assert.equal(excelNameList(['GC', '12" pipe']), '"GC,12"" pipe"');
  assert.equal(excelNameList(['GC', 'Smith, Jones & Co']), null);
  assert.equal(excelNameList([]), null);
  assert.equal(excelNameList(['x'.repeat(300)]), null);
});
