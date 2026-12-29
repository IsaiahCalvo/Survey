// KAL-1005: what an imported job shows in Survey's lists. A Plot sheet keeps
// what it is in Plot, and a device's photo says which device it is of.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plotSheetKind, savePlotSheetKind } from '../src/suite/jobSheets.js';

test('a Plot sheet is listed as what it is in Plot, not as the letter means elsewhere', () => {
  assert.equal(plotSheetKind('A01 Cover Page'), 'Cover');
  assert.equal(plotSheetKind('B01 First Floor Plan'), 'Floor plans');
  assert.equal(plotSheetKind('C01 Security Systems Diagram'), 'Risers');
  assert.equal(plotSheetKind('D01 Patching Schedule'), 'Schedules');
  assert.equal(plotSheetKind('N01 Camera Schedule'), 'Schedules');
  assert.equal(plotSheetKind('L01 Door Details'), 'Details');
  assert.equal(plotSheetKind('G04 Cable Schedule 1 of 2'), 'Schedules');
  assert.equal(plotSheetKind('O02 Camera Details 2 of 2'), 'Details');
  assert.equal(plotSheetKind('P01 Block Photos'), 'Other');
  assert.equal(plotSheetKind('First Floor Plan'), '');
});

const server = (saved) => {
  const calls = [];
  return {
    calls,
    from: () => ({ select: () => ({ in: async (_c, ids) => ({ data: Object.entries(saved).filter(([id]) => ids.includes(id)).map(([document_id, discipline]) => ({ document_id, discipline })) }) }) }),
    rpc: async (name, args) => { calls.push([name, args.p_document_id, args.p_discipline]); return {}; },
  };
};

test('the kind is saved once, and a discipline a person picked stays, on a new version too', async () => {
  const label = 'B01 First Floor Plan';
  const fresh = server({});
  await savePlotSheetKind(fresh, { documentId: 'new', label });
  assert.deepEqual(fresh.calls, [['set_document_discipline', 'new', 'Floor plans']]);
  const picked = server({ old: 'Electrical' });
  await savePlotSheetKind(picked, { documentId: 'old', label });
  assert.deepEqual(picked.calls, []);
  await savePlotSheetKind(picked, { documentId: 'new', replacedId: 'old', label });
  assert.deepEqual(picked.calls, [['set_document_discipline', 'new', 'Electrical']]);
});

test('a job import saves the kind of every Plot sheet, new or sent again', () => {
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const start = dashboard.indexOf('const sendJobFile = async (');
  const job = dashboard.slice(start, dashboard.indexOf('const projectWalkIds', start));
  assert.match(job, /const saveKind = [\s\S]*walk\.source === 'Plot'/);
  assert.match(job, /if \(same\) saveKind\(replaced\.id, floor\);/);
  assert.match(job, /saveKind\(doc\.id, floor, replaced\?\.id\);\s*return doc;/);
  assert.match(job, /await Promise\.all\(kinds\);\s*const result/);
  assert.match(job, /if \(kinds\.length\) window\.dispatchEvent\(new Event\(SHEET_DETAILS_SAVED_EVENT\)\)/, 'the list reads the kinds once they are saved');
  assert.doesNotMatch(dashboard.slice(0, start), /saveKind/);
});

test('the Photos tab names the device a photo is of', () => {
  const panel = readFileSync(new URL('../src/projectPhotos/ProjectPhotosPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /data-photo-tile-device>\{p\.caption\}/);
  assert.match(panel, /<dt>Device<\/dt><dd data-photo-device>\{photo\.caption\}/);
});
