// KAL-1033: a walk's PDF form came into Survey empty. What people typed into
// its boxes in Walkthru now comes in with the drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { openWalkSheets } from '../src/suite/walkSheets.js';
import { readFormAnswers, walkFormFiller } from '../src/suite/walkFormAnswers.js';

const FORM = readFileSync(new URL('../debug/fixtures/kal441-form-fields.pdf', import.meta.url));

/** The boxes as Survey's viewer reads them: name -> value. */
async function boxes(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const out = [];
  for (let n = 1; n <= pdf.numPages; n += 1) out.push(...(await (await pdf.getPage(n)).getAnnotations()).filter((a) => a.fieldType));
  return out;
}

/** Walkthru's table: 1,000 rows a read. */
const table = (rows, error = null) => ({
  storage: { from: () => ({ download: async () => ({ data: new Blob([FORM]), error: null }) }) },
  schema: () => ({ from: (name) => {
    let range = [0, 0];
    const query = {
      select: () => query, eq: () => query, order: () => query, in: () => query, is: () => query, limit: () => query,
      range: (from, to) => { range = [from, to]; return query; },
      then: (done) => done(name === 'pdf_form_values' ? { data: error ? null : rows.slice(range[0], range[1] + 1), error } : { data: [], error: null }),
    };
    return query;
  } }),
});

async function arrive({ rows, pageOrder = [] }) {
  const supabase = table(rows);
  const files = [];
  await sendWalkToProject({
    supabase,
    walk: { walk: { id: 'w1', name: 'Walk' }, nodeTypes: [], pageOrder, floors: [{ id: 'f1', name: 'Form', asset: { id: 'a1', format: 'pdf', storage_path: 'form.pdf' }, nodes: [] }] },
    template: { modules: [] }, categoryFor: {}, fillForm: walkFormFiller(await readFormAnswers(supabase, 'w1')),
    addPdfToProject: async (file) => { files.push(file); return { id: 'doc' }; },
    openDoc: async () => ({ getSurveyMarkers: () => ({}), applySurveyMarkers() {} }), pageSizes: async () => () => null, newId: () => 'n',
  });
  return Buffer.from(await files[0].arrayBuffer());
}

const named = async (name) => (await boxes(FORM)).find((box) => box.fieldName === name && box.fieldType === 'Tx');
const answer = (box, value, file = 'a1') => ({ asset_id: file, field_id: box.id, field_name: box.fieldName, field_type: box.fieldType, value });

test('answers typed in Walkthru come in with the drawing, still in their boxes', async () => {
  const name = await named('surveyor.name');
  const sent = await arrive({ rows: [answer(name, 'A. Tester')] });
  assert.equal((await PDFDocument.load(sent)).getForm().getTextField('surveyor.name').getText(), 'A. Tester');
});

test('they also come in when the walk turned a page', async () => {
  const name = await named('surveyor.name');
  const sent = await arrive({ rows: [answer(name, 'A. Tester')], pageOrder: [{ floorId: 'f1', pageIndex: 0, rotation: 90 }] });
  const after = await boxes(sent);
  assert.equal(after.length, (await boxes(FORM)).length);
  assert.equal(after.find((box) => box.fieldName === 'surveyor.name').fieldValue, 'A. Tester');
});

test('with nothing typed in this file the drawing is left byte for byte', async () => {
  const name = await named('surveyor.name');
  assert.ok((await arrive({ rows: [] })).equals(FORM));
  assert.ok((await arrive({ rows: [answer(name, 'Other file', 'a2')] })).equals(FORM));
});

test('all answers are read past 1,000; a database with no such table has none; any other failure is said', async () => {
  const many = Array.from({ length: 1500 }, (_, i) => ({ asset_id: 'a1', field_id: `${i}R`, value: String(i) }));
  assert.equal((await readFormAnswers(table(many), 'w1')).get('a1').length, 1500);
  assert.equal((await readFormAnswers(table([], { code: 'PGRST205' }), 'w1')).size, 0);
  await assert.rejects(readFormAnswers(table([], { code: '500', message: 'down' }), 'w1'), /typed into the walk's forms/);
});

test('another answer later makes a new version of the same file, not a second file', async () => {
  const name = await named('surveyor.name');
  const first = await arrive({ rows: [answer(name, 'A. Tester')] });
  const later = await arrive({ rows: [answer(name, 'B. Tester')] });
  const file = { id: 'd1', name: 'Walk - Form.pdf', file_path: 'one', markers: {}, plotJob: null };
  const place = openWalkSheets({ files: [file], readFile: async () => new Blob([first]) });
  const land = (bytes) => place({ floor: { id: 'f1' }, name: file.name, blob: new Blob([bytes]), nodes: [], pageLocations: [] });
  const [same] = await land(first);
  assert.equal(same.document, file);
  assert.equal(same.same, true);
  const [changed] = await land(later);
  assert.equal(changed.document, file);
  assert.ok(!changed.same);
});
