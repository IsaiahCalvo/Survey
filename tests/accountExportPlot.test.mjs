// KAL-907: Download my data holds the person's Plot work: their Plot rows
// under "plot" in data.json and their Plot job files (R2, bucket plot-files)
// under "Plot jobs/<project>/<job name>.plt".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { collectPlotFiles, plotJobsWithFiles, PLOT_FILES_BUCKET } from '../supabase/functions/_shared/accountExportPlot.js';
import { buildAccountExportZip, planExportPaths, requestAccountExport } from '../src/services/accountExport.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const MIGRATION = 'supabase/migrations/20261217053711_account_export_plot_rows.sql';

const JOB_A = '10000000-0000-4000-8000-00000000000a';
const JOB_B = '10000000-0000-4000-8000-00000000000b';
const JOB_C = '10000000-0000-4000-8000-00000000000c';
const JOB_D = '10000000-0000-4000-8000-00000000000d';
const plotJobs = () => [
  { id: JOB_A, project_id: 'p1', project_name: 'Site: North/East', name: 'Level 1', file_key: `jobs/${JOB_A}/r2.plt` },
  { id: JOB_B, project_id: 'p1', project_name: 'Site: North/East', name: 'Level 1.plt', file_key: `jobs/${JOB_B}/r1.plt` },
  { id: JOB_C, project_id: 'p2', project_name: 'Annex', name: 'Kept on a computer', file_key: null },
  { id: JOB_D, project_id: 'p2', project_name: 'Annex', name: 'Taken out', file_key: `jobs/${JOB_D}/r1.plt`, removed_at: '2026-12-01T00:00:00Z' },
];

test('only shared, uploaded jobs have a file to export', () => {
  assert.deepEqual(plotJobsWithFiles(plotJobs()).map((j) => j.id), [JOB_A, JOB_B]);
  assert.deepEqual(plotJobsWithFiles([...plotJobs(), plotJobs()[0]]).map((j) => j.id), [JOB_A, JOB_B], 'a key is listed once');
  assert.deepEqual(plotJobsWithFiles(undefined), []);
});

test('Plot files come back as R2 links, the reads charged to Plot\'s share once', async () => {
  const reserved = [];
  const signed = [];
  const files = await collectPlotFiles({
    jobs: plotJobs(),
    config: { endpoint: 'https://r2.example.test', bucket: 'plot-files' },
    reserve: async (jobId, reads) => { reserved.push([jobId, reads]); return true; },
    presignGet: async (config, key, { expiresIn }) => { signed.push([config.bucket, key, expiresIn]); return `https://r2.example.test/plot-files/${key}?sig`; },
    expiresIn: 3600,
  });
  assert.deepEqual(reserved, [[JOB_A, 2]]);
  assert.deepEqual(signed, [
    ['plot-files', `jobs/${JOB_A}/r2.plt`, 3600],
    ['plot-files', `jobs/${JOB_B}/r1.plt`, 3600],
  ]);
  assert.deepEqual(files, [
    { bucket: PLOT_FILES_BUCKET, path: `jobs/${JOB_A}/r2.plt`, url: `https://r2.example.test/plot-files/jobs/${JOB_A}/r2.plt?sig`, source: 'r2', job_id: JOB_A },
    { bucket: PLOT_FILES_BUCKET, path: `jobs/${JOB_B}/r1.plt`, url: `https://r2.example.test/plot-files/jobs/${JOB_B}/r1.plt?sig`, source: 'r2', job_id: JOB_B },
  ]);
});

test('R2 off, the share used up or a failed signature: listed with no link, never a failed export', async () => {
  const sign = async (_c, key) => `https://r2/${key}`;
  const off = await collectPlotFiles({ jobs: plotJobs(), config: null, reserve: async () => { throw new Error('not called'); }, presignGet: sign, expiresIn: 1 });
  assert.deepEqual(off.map((f) => f.url), [null, null]);

  const full = await collectPlotFiles({ jobs: plotJobs(), config: {}, reserve: async () => false, presignGet: sign, expiresIn: 1 });
  assert.deepEqual(full.map((f) => f.url), [null, null]);

  const ledgerDown = await collectPlotFiles({ jobs: plotJobs(), config: {}, reserve: async () => { throw new Error('rpc 500'); }, presignGet: sign, expiresIn: 1 });
  assert.deepEqual(ledgerDown.map((f) => f.url), [null, null]);

  const oneBad = await collectPlotFiles({
    jobs: plotJobs(), config: {}, reserve: async () => true, expiresIn: 1,
    presignGet: async (_c, key) => { if (key.includes(JOB_A)) throw new Error('clock'); return `https://r2/${key}`; },
  });
  assert.deepEqual(oneBad.map((f) => f.url), [null, `https://r2/jobs/${JOB_B}/r1.plt`]);

  assert.deepEqual(await collectPlotFiles({ jobs: [], config: {}, reserve: async () => { throw new Error('not called'); }, presignGet: sign, expiresIn: 1 }), []);
});

test('export-account gathers Plot rows and signs Plot job files with Plot\'s R2 settings', () => {
  const source = read('supabase/functions/export-account/index.ts');
  assert.match(source, /admin\.rpc\('account_export_plot_rows', \{ target_user_id: userId \}\)/);
  assert.match(source, /plot: await collectPlotRows\(admin, userId\)/);
  assert.match(source, /r2ConfigFromEnv\(plotR2Env\(\(name: string\) => Deno\.env\.get\(name\)\)\)/);
  assert.match(source, /admin\.rpc\('plot_r2_reserve', \{\s*p_key: null, p_job_id: jobId, p_bytes: 0, p_class_a: 0, p_class_b: reads,\s*\}\)/);
  assert.match(source, /expiresIn: LINK_SECONDS/);
  assert.match(source, /\.\.\.await collectFiles\(admin, user\.id\),\s*\.\.\.await collectPlotJobFiles\(admin, \(tables\.plot as \{ jobs\?: any\[\] \}\)\.jobs \?\? \[\]\),/);
});

test('migration: Plot rows for the service role only, scoped to the person\'s own Projects and marks', () => {
  const sql = read(MIGRATION);
  const fn = sql.match(/create or replace function public\.account_export_plot_rows[\s\S]*?\n\$\$;/)[0];
  assert.match(fn, /security definer/);
  assert.match(fn, /set search_path = ''/);
  assert.match(fn, /auth\.role\(\) is distinct from 'service_role'[\s\S]*raise exception 'service role required'/);
  assert.match(fn, /from plot\.jobs j\s+join public\.projects p on p\.id = j\.project_id\s+where p\.user_id = target_user_id/);
  assert.match(fn, /c\.status = 'active'\s+and c\.role = 'owner'/);
  assert.match(fn, /'project_name', p\.name/);
  assert.match(fn, /from plot\.job_labels l\s+where l\.user_id = target_user_id/);
  assert.match(fn, /from plot\.job_opens o\s+where o\.user_id = target_user_id/);
  assert.doesNotMatch(fn, /r2_objects|r2_usage_daily/);
  assert.match(sql, /revoke all on function public\.account_export_plot_rows\(uuid\) from public, anon, authenticated;/);
  assert.match(sql, /grant execute on function public\.account_export_plot_rows\(uuid\) to service_role;/);
  assert.doesNotMatch(sql, /\b(drop|truncate|alter table)\b/i);
  assert.doesNotMatch(sql, /^\s*(delete from|update|insert into)\s/im);
});

const manifest = (files) => ({
  format: 1,
  exported_at: '2026-12-17T08:00:00.000Z',
  account: { id: 'u1', email: 'a@example.test' },
  tables: {
    projects: [{ id: 'p1', name: 'Site: North/East' }],
    documents: [{ id: 'd1', name: 'Plan A.pdf', project_id: 'p1', file_path: 'u1/d1.pdf' }],
    plot: { jobs: plotJobs(), job_labels: [{ job_id: JOB_A, label: 'Bid' }], job_opens: [] },
  },
  files,
});

test('Plot job files go under Plot jobs/<project>/<job name>.plt', () => {
  const paths = planExportPaths(manifest([
    { bucket: 'documents', path: 'u1/d1.pdf', url: 'https://x/1' },
    { bucket: 'plot-files', path: `jobs/${JOB_A}/r2.plt`, url: 'https://r2/a', source: 'r2' },
    { bucket: 'plot-files', path: `jobs/${JOB_B}/r1.plt`, url: 'https://r2/b', source: 'r2' },
    { bucket: 'plot-files', path: 'jobs/unknown/r1.plt', url: 'https://r2/c', source: 'r2' },
  ])).map((f) => f.zipPath);
  assert.deepEqual(paths, [
    'Documents/Site_ North_East/Plan A.pdf',
    'Plot jobs/Site_ North_East/Level 1.plt',
    'Plot jobs/Site_ North_East/Level 1 (2).plt',
    'Other files/plot-files/jobs/unknown/r1.plt',
  ]);
  // A job row without project_name still finds its folder from the projects table.
  const bare = manifest([{ bucket: 'plot-files', path: `jobs/${JOB_A}/r2.plt`, url: 'https://r2/a', source: 'r2' }]);
  delete bare.tables.plot.jobs[0].project_name;
  assert.equal(planExportPaths(bare)[0].zipPath, 'Plot jobs/Site_ North_East/Level 1.plt');
});

test('R2 links are kept as signed; Storage links move to the app\'s Supabase host', async () => {
  const r2 = `https://acct.r2.cloudflarestorage.com/plot-files/jobs/${JOB_A}/r2.plt?X-Amz-Signature=s`;
  const client = {
    url: 'https://abc.supabase.co/functions/v1',
    invoke: async () => ({
      data: {
        format: 1,
        files: [
          { bucket: 'documents', path: 'u/a.pdf', url: 'http://kong:8000/storage/v1/object/sign/documents/u/a.pdf?token=t' },
          { bucket: 'plot-files', path: `jobs/${JOB_A}/r2.plt`, url: r2, source: 'r2' },
        ],
      },
      error: null,
    }),
  };
  const { files } = await requestAccountExport(client);
  assert.equal(files[0].url, 'https://abc.supabase.co/storage/v1/object/sign/documents/u/a.pdf?token=t');
  assert.equal(files[1].url, r2);
});

test('the zip holds the Plot rows, the Plot job files and says what is where', async () => {
  const fetchImpl = async (url) => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(`bytes of ${url}`).buffer });
  const { bytes, failures } = await buildAccountExportZip(manifest([
    { bucket: 'plot-files', path: `jobs/${JOB_A}/r2.plt`, url: 'https://r2/a', source: 'r2' },
    { bucket: 'plot-files', path: `jobs/${JOB_B}/r1.plt`, url: null, source: 'r2' },
  ]), { fetchImpl });
  const zip = await JSZip.loadAsync(bytes);
  assert.equal(await zip.file('Plot jobs/Site_ North_East/Level 1.plt').async('string'), 'bytes of https://r2/a');
  const data = JSON.parse(await zip.file('data.json').async('string'));
  assert.deepEqual(data.plot.job_labels, [{ job_id: JOB_A, label: 'Bid' }]);
  assert.equal(data.plot.jobs.length, 4);
  assert.ok(data.files.every((f) => !('url' in f)));
  const readme = await zip.file('README.txt').async('string');
  assert.match(readme, /your Plot jobs, labels and opens under\s+"plot"/);
  assert.match(readme, /Plot jobs\/\s+The Plot job files \(\.plt\)/);
  assert.equal(failures.length, 1);
  assert.match(await zip.file('errors.txt').async('string'), new RegExp(`plot-files/jobs/${JOB_B}/r1\\.plt: no download link`));
});

test('Survey\'s Your data row mentions Plot jobs', () => {
  assert.match(read('src/components/AccountSettings.jsx'), /One ZIP file with your Survey documents, Plot jobs and Walkthru walks, with their marks, photos and audio, and your account details\./);
});
