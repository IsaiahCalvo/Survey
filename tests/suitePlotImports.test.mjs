import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { downloadPlotJob, listPlotImports, plotImportLabel } from '../src/suite/plotImports.js';
import { readPlotJobDrawing } from '../src/suite/plotJobPdfs.js';

const projects = [{ id: 'north', name: 'North' }, { id: 'south', name: 'South' }];
const job = (id, project_id, rest = {}) => ({ id, name: id, project_id, sheets: 3, file_name: 'design.plt', ...rest });
const transfer = (id, project_id, sourceId, rest = {}) => ({
  id, title: id, project_id, source_app: 'plot', target_app: 'survey', metadata: { sourceId }, ...rest,
});

function catalog(jobs, transfers) {
  const ranges = [];
  const requested = [];
  return {
    ranges, requested,
    rpc(name, params) {
      requested.push([name, params]);
      if (name === 'suite_list_project_transfers') return Promise.resolve(transfers[params.p_project_id]);
      assert.equal(name, 'plot_list_jobs');
      let filter;
      return {
        eq(field, value) { assert.equal(field, 'project_id'); filter = value; return this; },
        order(field) { assert.equal(field, 'id'); return this; },
        range(from, to) {
          ranges.push([from, to, filter]);
          if (jobs instanceof Error) return { error: jobs };
          return { data: jobs.filter((row) => !filter || filter === row.project_id).slice(from, to + 1) };
        },
      };
    },
  };
}

test('catalog paginates real jobs across projects and prefers the latest matched transfer', async () => {
  const padding = Array.from({ length: 500 }, (_, i) => job(`pad-${i}`, 'elsewhere'));
  const client = catalog([...padding, job('design', 'north', { file_key: 'jobs/design/r1.plt' }), job('draft', 'south'), job('online', 'south', { file_key: 'jobs/online/r1.plt' })], {
    north: { data: [transfer('latest', 'north', 'DESIGN'), transfer('older', 'north', 'design'), transfer('standalone', 'north'), transfer('walk', 'north', 'draft', { source_app: 'walkthru' })] },
    south: { data: [transfer('copied', 'south', 'design'), transfer('for-walk', 'south', 'draft', { target_app: 'walkthru' })] },
  });
  const { rows, error } = await listPlotImports(client, projects);
  assert.equal(error, false);
  assert.deepEqual(client.ranges, [[0, 499, undefined], [500, 999, undefined]]);
  assert.deepEqual(rows.map((row) => [row.name, row.projectName, row.transferId, plotImportLabel(row)]), [
    ['copied', 'South', 'copied', 'Import job'],
    ['design', 'North', 'latest', 'Import job'],
    ['draft', 'South', undefined, null],
    ['online', 'South', undefined, 'Import source PDFs'],
    ['standalone', 'North', 'standalone', 'Import job'],
  ]);
});

test('a project shows jobs when its inbox is down and transfers when the catalog is down', async () => {
  const north = [projects[0]];
  const brokenInbox = catalog([job('kept', 'north'), job('other', 'south')], { north: { error: Error() } });
  const first = await listPlotImports(brokenInbox, north, 'north');
  assert.deepEqual(first.rows.map((row) => row.name), ['kept']);
  assert.equal(first.error, true);
  assert.deepEqual(brokenInbox.ranges, [[0, 499, 'north']]);
  const second = await listPlotImports(catalog(Error(), { north: { data: [transfer('sent', 'north')] } }), north, 'north');
  assert.equal(second.rows[0].transferId, 'sent');
  assert.equal(second.error, true);
});

test('75 projects are asked a few at a time, rows come as they arrive, and a second open asks none again (#2480)', async () => {
  const many = Array.from({ length: 75 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
  const client = catalog(many.map((p) => job(`job-${p.id}`, p.id)), Object.fromEntries(many.map((p) => [p.id, { data: [transfer(`t-${p.id}`, p.id, `job-${p.id}`)] }])));
  const { rpc } = client;
  let out = 0;
  let most = 0;
  client.rpc = (name, params) => {
    if (name !== 'suite_list_project_transfers') return rpc(name, params);
    out += 1;
    most = Math.max(most, out);
    return new Promise((done) => { setTimeout(() => { out -= 1; done(rpc(name, params)); }, 1); });
  };
  const inboxes = new Map();
  const steps = [];
  const first = await listPlotImports(client, many, undefined, { inboxes, onRows: (rows) => steps.push(rows) });
  assert.equal(first.rows.length, 75);
  assert.ok(most <= 6, `${most} calls at once`);
  assert.ok(steps[0].length < 10, 'the first rows waited for every project');
  // A row shown early already does what it does at the end.
  for (const row of steps.flat()) assert.equal(plotImportLabel(row), 'Import job');
  const calls = () => client.requested.filter(([name]) => name === 'suite_list_project_transfers').length;
  assert.equal(calls(), 75);
  assert.deepEqual((await listPlotImports(client, many, undefined, { inboxes })).rows, first.rows);
  assert.equal(calls(), 75);
  for (const inbox of inboxes.values()) inbox.at -= 60_000;
  await listPlotImports(client, many, undefined, { inboxes });
  assert.equal(calls(), 150);
});

test('real Plot jobs download through the signed file endpoint with length and host checks', async () => {
  const url = 'https://test.r2.cloudflarestorage.com/jobs/job/revision.plt?signature=value';
  const payload = new Uint8Array([71, 72, 73]);
  const stub = (answer) => ({ functions: { async invoke(name, options) {
    assert.equal(name, 'plot-job-file');
    assert.deepEqual(options.body, { op: 'download', jobId: 'job' });
    return answer;
  } } });
  assert.deepEqual(await downloadPlotJob(stub({ data: { stored: true, bytes: 3, url } }), 'job', async (href, options) => {
    assert.equal(href, url);
    assert.equal(options.redirect, 'error');
    return new Response(payload);
  }), payload);
  await assert.rejects(downloadPlotJob(stub({ data: { stored: true, bytes: 2, url } }), 'job', async () => new Response(payload)), /incomplete/);
  await assert.rejects(downloadPlotJob(stub({ data: { stored: true, bytes: 3, url: 'https://example.com/' } }), 'job', () => assert.fail('untrusted request')), /untrusted storage URL/);
  await assert.rejects(downloadPlotJob(stub({ error: { context: Response.json({ error: 'no_file' }) } }), 'job'), /Open it in Plot/);
});

test('reads a standalone PDF, preserves job archives, and copies the referenced source pages from Plot v1 and v2', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([100, 300]);
  doc.addPage([200, 300]);
  doc.addPage([300, 300]);
  const pdf = await doc.save();
  const encoded = Buffer.from(pdf).toString('base64');
  const plain = await readPlotJobDrawing(pdf, 'source.pdf');
  assert.equal(plain.files[0].name, 'source.pdf');
  assert.equal(plain.files[0].size, pdf.byteLength);
  const zip = Uint8Array.of(80, 75, 3, 4, 0);
  assert.equal((await readPlotJobDrawing(zip, 'sent.kvjob')).packageBytes, zip);
  for (const version of [1, 2]) {
    const bytesBase64 = version === 1 ? encoded : 'plot-file:f1';
    const sheets = [3, 1, 3].map((page) => ({ viewport: { underlay: { source: { kind: 'pdf', page, fileName: 'Architect.pdf', bytesBase64 } } } }));
    const files = { f1: encoded };
    const { files: source } = await readPlotJobDrawing(Buffer.from(JSON.stringify({ kind: 'plot.plt', version, sheets, files })), 'Design.plt');
    assert.equal(source.length, 1);
    const copied = await PDFDocument.load(await source[0].arrayBuffer());
    assert.deepEqual(copied.getPages().map((page) => page.getWidth()), [100, 300]);
  }
  await assert.rejects(readPlotJobDrawing(Buffer.from(JSON.stringify({ kind: 'plot.plt', version: 2, sheets: [] })), 'Draft.plt'), /no stored source PDFs/);
});
