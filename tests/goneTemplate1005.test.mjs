// KAL-1005: a device whose Template was deleted or archived is never hidden. It
// waits again with its answers, or takes the same named Category of the next
// Template. Without proof that the Category is gone, nothing stored changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { isWaitingMarker, unseenCategoryIds, withWaitingFor } from '../src/suite/walkthruHandoff.js';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { arrivalWords, planFor, withGoneWaiting } from '../src/suite/suiteArrival.js';

const template = (id, ...names) => ({ id, name: id, modules: [{ id: `${id}-m`, name: 'Devices', categories: names.map((name) => ({ id: `${id}-${name}`, name, checklist: [] })) }] });
const marker = (suiteId, categoryId, extra = {}) => ({
  id: `m-${suiteId}`, suiteId, name: suiteId, categoryId, moduleId: 'Old-m', suiteCategory: { name: 'Camera' }, suiteWalkBaseline: {},
  checklistResponses: { mounted: { selection: 'Y' } }, pageNumber: 1, bounds: { x: 1, y: 1, width: 12, height: 12 }, ...extra,
});
const walk = {
  walk: { id: 'w', name: 'Maple' }, nodeTypes: [{ id: 'cam', name: 'Camera' }],
  floors: [{ id: 'f', name: 'Maple', asset: { storage_path: 'a.pdf', format: 'pdf' }, nodes: ['d1', 'd2'].map((id) => ({ id, suite_device_id: id, node_type_id: 'cam', title: id, page_index: 0, x_pct: 0.5, y_pct: 0.5 })) }],
};
const client = (answer) => ({ rpc: async (name, args) => { assert.equal(name, 'gone_template_categories'); return answer(args.p_category_ids); } });
const filesWith = (extra = {}) => [{ id: 'doc', markers: { a: marker('d1', 'Old-Camera'), b: marker('d2', 'Old-Camera'), hand: { id: 'hand', categoryId: 'Old-Camera', moduleId: 'Old-m' } }, ...extra }];

async function send(files, { gone, unseen }, templates) {
  const here = { files, linkedTemplates: new Map() };
  const plan = planFor({ walk, templates, here, projectId: 'p' });
  let stored = files[0].markers;
  const pdf = await PDFDocument.create();
  pdf.addPage([400, 600]);
  const result = await sendWalkToProject({
    supabase: {}, walk, template: plan.template, categoryFor: plan.categoryFor, keepWaiting: true, goneCategories: gone, unseenCategories: unseen,
    download: async () => ({ data: new Blob([await pdf.save()]), error: null }), newId: () => 'new',
    pageSizes: async () => () => ({ width: 400, height: 600, rotation: 0 }), addPdfToProject: async () => ({ id: 'doc' }),
    openDoc: async () => ({ getSurveyMarkers: () => stored, applySurveyMarkers: (next) => { stored = next; }, destroy() {} }),
  });
  return { result, stored, words: arrivalWords(result, { template: plan.template }).text };
}

test('a walk sent again after its Template was deleted moves to the next Template, answers and all', async () => {
  const templates = [template('New', 'Cameras')];
  const here = await withGoneWaiting({ client: client((ids) => ({ data: ids })), files: filesWith(), templates });
  assert.deepEqual([[...here.gone], [...here.unseen]], [['Old-Camera'], []]);
  const { stored, words } = await send(here.files, here, templates);
  assert.deepEqual([stored.a.categoryId, stored.a.moduleId, stored.a.checklistResponses.mounted.selection], ['New-Cameras', 'New-m', 'Y']);
  assert.equal(stored.hand.categoryId, 'Old-Camera');
  assert.equal(words, '2 devices updated with the New template.');
  // The next Template has no such Category: they wait, and are said to.
  const other = [template('Other', 'Door')];
  const waited = await send(here.files, here, other);
  assert.ok(isWaitingMarker(waited.stored.a));
  assert.equal(waited.stored.a.checklistResponses.mounted.selection, 'Y');
  // The stand-in's file had them waiting before the send, so it changed neither.
  assert.equal(waited.words, 'Nothing new: all of it was already here. 2 devices wait for a Category.');
});

test('without proof nothing stored changes, and the message does not claim the Template', async () => {
  const templates = [template('New', 'Camera')];
  for (const answer of [() => ({ data: [] }), () => ({ data: null }), () => ({ error: { message: 'offline' } }), () => { throw new Error('offline'); }]) {
    const here = await withGoneWaiting({ client: client(answer), files: filesWith(), templates });
    assert.deepEqual([[...here.gone], [...here.unseen]], [[], ['Old-Camera']]);
    const { stored, words } = await send(here.files, here, templates);
    assert.deepEqual([stored.a.categoryId, stored.a.moduleId], ['Old-Camera', 'Old-m']);
    assert.equal(words, 'Nothing new: all of it was already here. 2 devices wait for a Category.');
  }
});

test('a Category the document still has in its own version of the Template is not gone', async () => {
  const files = filesWith({ versions: [template('Old', 'Camera')] });
  const here = await withGoneWaiting({ client: client(() => assert.fail('nothing to ask')), files, templates: [template('Old')] });
  assert.deepEqual([here.gone.size, here.unseen.size, here.files[0].markers.a.categoryId], [0, 0, 'Old-Camera']);
});

test('only devices of a walk or a job wait, and an unchanged map stays the same object', () => {
  const [{ markers }] = filesWith();
  assert.deepEqual([...unseenCategoryIds(markers, new Set())], ['Old-Camera']);
  assert.equal(withWaitingFor(markers, new Set(['x'])), markers);
  assert.equal(withWaitingFor(markers, new Set(['Old-Camera'])).hand.categoryId, 'Old-Camera');
});

test('the viewer waits, asks, and stores only what is proven', () => {
  const hook = readFileSync(new URL('../src/hooks/useWaitingDevices.js', import.meta.url), 'utf8');
  assert.match(hook, /if \(gone\.size && canEdit\) setMarkers\(\(prev\) => withWaitingFor\(prev, gone\)\);/);
  assert.match(hook, /\}, MISSING_FOR_MS\);/);
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /Object\.entries\(shownSurveyMarkers\)\.forEach/);
  assert.match(viewer, /const surveyMarker = shownSurveyMarkers\[annotationId\];/);
});

const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...[17, 16, 15].map((n) => `/usr/lib/postgresql/${n}/bin`).filter((dir) => existsSync(join(dir, 'initdb'))), process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('the database says which Categories are gone, to people who can open the document', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-k1005-'));
  const [data, socket, port] = [join(temp, 'data'), join(temp, 's'), 59000 + Math.floor(Math.random() * 3000)];
  t.after(() => {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
    rmSync(temp, { recursive: true, force: true });
  });
  mkdirSync(socket);
  if (spawnSync('initdb', ['-D', data, '--auth=trust', '--no-locale', '-E', 'UTF8'], { env }).status !== 0) { t.skip('initdb would not run here'); return; }
  chmodSync(temp, 0o755);
  if (spawnSync('pg_ctl', ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'], { timeout: 15000, env }).status !== 0) { t.skip('local Postgres would not start here'); return; }
  const sql = (input) => {
    const result = spawnSync('psql', ['-h', socket, '-p', String(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq', '-f', '-'], { encoding: 'utf8', env, input });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
  const [owner, editor, stranger, doc, project] = [1, 2, 3, 4, 5].map(id);
  const config = (category) => JSON.stringify({ id: 'x', modules: [{ id: 'm', categories: [{ id: category }] }], entities: [{ id: 'e' }] });
  sql(`create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    create function public.is_guest_session() returns boolean language sql as $$ select false $$;
    create function public.user_can_access_document(d uuid, r text) returns boolean language sql as $$ select auth.uid() in ('${owner}', '${editor}') $$;
    create table public.documents (id uuid, user_id uuid, project_id uuid, template_id uuid);
    create table public.projects (id uuid, user_id uuid);
    create table public.project_collaborators (project_id uuid, user_id uuid);
    create table public.document_collaborators (document_id uuid, user_id uuid);
    create table public.document_templates (document_id uuid, template_id uuid);
    create table public.template_collaborators (template_id uuid, user_id uuid);
    create table public.templates (id uuid default gen_random_uuid(), user_id uuid, config jsonb, user_archived_at timestamptz);
    insert into public.documents values ('${doc}', '${owner}', '${project}', null);
    insert into public.projects values ('${project}', '${owner}');
    insert into public.project_collaborators values ('${project}', '${editor}');
    insert into public.templates (user_id, config, user_archived_at) values ('${owner}', '${config('kept')}', null),
      ('${owner}', '${config('archived')}', now()), ('${stranger}', '${config('strange')}', null), ('${stranger}', '${config('shared')}', null);
    insert into public.templates (user_id, config) values ('${stranger}', '${config('linked')}');
    insert into public.document_templates select '${doc}', id from public.templates where config::text like '%linked%';
    insert into public.template_collaborators select id, '${owner}' from public.templates where config::text like '%shared%';`);
  sql(readFileSync(new URL('../supabase/migrations/20261224230100_kal_1005_gone_template_categories.sql', import.meta.url), 'utf8'));
  const ask = (user) => sql(`begin; set local role authenticated; set local t.uid = '${user}';
    select coalesce((select string_agg(x, ',' order by x) from unnest(public.gone_template_categories('${doc}', array['kept','archived','deleted','linked','shared'])) x), 'no answer'); commit;`);
  assert.equal(ask(owner), 'archived,deleted');
  // 'shared' is a Template a stranger shared with the owner alone: to the editor it is out of sight, not gone.
  assert.equal(ask(editor), 'archived,deleted');
  assert.equal(ask(stranger), 'no answer');
});
