// PR 2018 recheck (Codex, Dec 2): the Excel fixes for #2010 to #2016 held up
// in the common case and failed in these corners.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { fakeMsgraphFetch, resetFakeMsgraph } from '../scripts/e2e-fake-msgraph.mjs';
import { parseBody } from '../supabase/functions/_shared/inputSchema.js';
import { parseRowIdToken } from '../supabase/functions/_shared/matcher/rowIdToken.js';
import { buildSyncLayout } from '../supabase/functions/_shared/sheetSync/layout.js';
import { createMsGraphProvider, parseMsgraphFileId } from '../supabase/functions/_shared/sheetSync/providers/msgraph.js';
import { runSheetRound } from '../supabase/functions/_shared/sheetSync/round.js';
import { mergeMarkerWrites } from '../supabase/functions/_shared/sheetSync/service.js';
import defaultKit from '../src/services/exportFormats/kits/defaultSurvey.js';

const host = 'http://fake-ms.test';
const now = new Date('2026-12-02T13:00:00Z');
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const layoutFor = (extra = []) => buildSyncLayout({
  kit: defaultKit,
  template: {
    modules: [{ id: 'm1', name: 'Level 1', categories: [
      { id: 'doors', name: 'Doors', checklist: [{ id: 'height', text: 'Height', kind: 'number' }] },
      ...extra,
    ] }],
    entities: [],
  },
});

const marker = (id, name, text = '') => ({
  id, name, moduleId: 'm1', categoryId: 'doors', pageNumber: 1,
  bounds: { x: 1, y: 1, width: 5, height: 5 },
  checklistResponses: { height: { selection: '10' } },
  note: { text }, changedBy: 'QA', changedDate: now.toISOString(),
});

async function fakeApi(path, body) {
  const response = await fakeMsgraphFetch(host + '/__fake' + path, body ? {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  } : undefined);
  assert.equal(response.ok, true);
  return response.json();
}

async function setup(markers) {
  resetFakeMsgraph();
  const layout = layoutFor();
  let intercept;
  let nextId = 0;
  const signing = { keyId: 'test', secret: btoa('fixture '.repeat(4)), signingDocId: 'fixture-document' };
  const provider = createMsGraphProvider({
    getAccessToken: async () => ['fake', 'ms', 'access', 1].join('-'),
    baseUrl: host + '/v1.0',
    fetch: (url, init) => (intercept ? intercept(url, init) : fakeMsgraphFetch(url, init)),
  });
  const made = await provider.createFile({ title: 'Test survey', layout });
  const { itemId } = parseMsgraphFileId(made.fileId);
  const link = { file_id: made.fileId, layout, state: { sheetIds: made.sheetIds } };
  const workbookPath = '/files/' + itemId;
  const sheet = async () => (await fakeApi(workbookPath)).sheets[0];
  const columns = Object.fromEntries((await sheet()).rows[0].map((label, index) => [label, index]));
  return {
    link, markers, columns, sheet, itemId, provider, layoutFor,
    intercept(fn) { intercept = fn; },
    change: (operation, body) => fakeApi(workbookPath + '/' + operation, body),
    edit: (...edits) => fakeApi(workbookPath + '/edit', { edits }),
    async sync(opts = {}) {
      const result = await runSheetRound({
        link, provider, signing, now, force: opts.force ?? true,
        newMarkerId: () => 'imported-' + (++nextId),
        loadMarkers: async () => structuredClone(markers),
        saveMarkers: async (writes) => Object.assign(markers, mergeMarkerWrites(markers, markers, writes)),
      });
      if (result.patch) Object.assign(link, result.patch);
      return result;
    },
  };
}

const isDownload = (url, init) => new URL(url).pathname.endsWith('/content') && (init?.method ?? 'GET') === 'GET';
// A download whose header says it is over the 30 MiB the merge check reads.
const tooBig = () => new Response('x', { status: 200, headers: { 'content-length': String(31 * 1024 * 1024) } });

test('finding 1: a failed round releases its lease; a workbook session error is busy only for a while', () => {
  const service = read('supabase/functions/_shared/sheetSync/service.js');
  const round = service.slice(service.indexOf('async function runRoundFor('), service.indexOf('export const signInEnded'));
  // tabsAdded is read in the catch, so it is declared before the try.
  assert.ok(round.indexOf('let tabsAdded = false;') < round.indexOf('  try {'));
  assert.match(round, /const sessionLong = sessionErr && sessionSince != null && Date\.now\(\) - sessionSince > REFUSED_GRACE_MS;/);
  assert.match(round, /const busy = isBusy\(status, err\) && !sessionLong;/);
  assert.match(round, /const missingFile = status === 404 && \(!sessionErr \|\| sessionLong\);/);
  assert.match(round, /\} else if \(busy\) patch\.backoff_until =/);
});

test('#2013: the choose request keeps the card\'s fields', () => {
  const service = read('supabase/functions/_shared/sheetSync/service.js');
  assert.match(service, /fields: s\.array\(s\.record\(\{ maxBytes: 8 \* 1024 \}\), \{ max: 100, optional: true \}\),/);
  const shape = { fields: { kind: 'array', item: { kind: 'record', maxBytes: 8192, optional: false }, max: 100, optional: true } };
  const parsed = parseBody(shape, { fields: [{ key: 'notes', app: 'a', sheet: 'b', appSig: 'x', sheetSig: 'y' }] });
  const value = parsed.value ?? parsed.data ?? parsed;
  assert.equal(value.fields?.[0]?.sheetSig, 'y');
});

test('#2013: a long note changed past what the card showed stays open', async () => {
  const head = 'N'.repeat(220);
  const ctx = await setup({ d1: marker('d1', 'Door 1', head + ' first') });
  await ctx.sync();
  ctx.markers.d1.note.text = head + ' survey tail';
  await ctx.edit({ row: 1, col: ctx.columns.Notes, value: head + ' excel tail' });
  await ctx.sync();
  const card = ctx.link.state.conflicts.d1.fields;
  assert.deepEqual(card.map((f) => f.key), ['notes']);

  // The sheet's note changes again past the 200 characters the card shows.
  await ctx.edit({ row: 1, col: ctx.columns.Notes, value: head + ' a newer excel tail' });
  ctx.link.state.choices = { d1: { side: 'sheet', fields: card } };
  await ctx.sync();
  assert.equal(ctx.markers.d1.note.text, head + ' survey tail');
  assert.ok(ctx.link.state.conflicts.d1?.fields.some((f) => f.key === 'notes'));
});

test('#2010: a workbook too big to check for merges keeps the saved note', async () => {
  const ctx = await setup({
    d1: marker('d1', 'Door 1', 'Upper note'),
    d2: marker('d2', 'Door 2', 'Cable behind frame'),
  });
  await ctx.sync();
  const col = String.fromCharCode(65 + ctx.columns.Notes);
  await ctx.change('merge', { range: col + '2:' + col + '3' });
  ctx.intercept((url, init) => (isDownload(url, init) ? tooBig() : fakeMsgraphFetch(url, init)));
  await ctx.sync();
  assert.equal(ctx.markers.d2.note.text, 'Cable behind frame');
  assert.equal(ctx.link.state.mergeCheckPending, true);
  assert.ok((ctx.link.state.problems || []).some((p) => /too big for Survey to check/.test(p.message)));
});

test('#2016: an unchecked file never gets a write into a cell that is still merged', async () => {
  const ctx = await setup({
    d1: marker('d1', 'Door 1', 'Upper note'),
    d2: marker('d2', 'Door 2', 'Cable behind frame'),
  });
  await ctx.sync();
  const col = String.fromCharCode(65 + ctx.columns.Notes);
  await ctx.change('merge', { range: col + '2:' + col + '3' });
  await ctx.sync();
  assert.equal(ctx.link.state.stuck['d2|notes'], true);
  ctx.markers.d2.note.text = 'Edited in Survey while merged';
  await ctx.edit({ row: 1, col: ctx.columns.Height, value: 11 }); // a new file version
  let wrote = false;
  ctx.intercept((url, init) => {
    if (isDownload(url, init)) return tooBig();
    if (init?.method === 'PATCH' && String(init.body || '').includes('Edited in Survey while merged')) wrote = true;
    return fakeMsgraphFetch(url, init);
  });
  await ctx.sync();
  assert.equal(wrote, false);
  assert.equal(ctx.link.state.stuck['d2|notes'], true);
});

test('#2016: a merge check that read an older file is tried again, and the note goes back', async () => {
  const ctx = await setup({
    d1: marker('d1', 'Door 1', 'Upper note'),
    d2: marker('d2', 'Door 2', 'Cable behind frame'),
  });
  await ctx.sync();
  const col = String.fromCharCode(65 + ctx.columns.Notes);
  await ctx.change('merge', { range: col + '2:' + col + '3' });
  // The file as it was while merged: what a lagging download still returns.
  let oldBytes = null;
  ctx.intercept(async (url, init) => {
    const response = await fakeMsgraphFetch(url, init);
    if (isDownload(url, init) && response.ok) oldBytes = await response.clone().arrayBuffer();
    return response;
  });
  await ctx.sync();
  assert.equal(ctx.link.state.stuck['d2|notes'], true);
  assert.ok(oldBytes);

  globalThis.__fakeMsgraph.files.get(ctx.itemId).sheets[0].merges = [];
  await ctx.edit({ row: 2, col: ctx.columns.Notes, value: '' });
  let stale = true;
  ctx.intercept((url, init) => {
    if (stale && isDownload(url, init)) { stale = false; return new Response(oldBytes, { status: 200 }); }
    return fakeMsgraphFetch(url, init);
  });
  await ctx.sync({ force: false });
  assert.equal(stale, false, 'the first check read the older file');
  assert.equal((await ctx.sheet()).rows[2][ctx.columns.Notes], '');
  assert.ok(ctx.link.state.stuckRecheck, 'checked again next round: ' + JSON.stringify({ stuck: ctx.link.state.stuck, pending: ctx.link.state.mergeCheckPending, problems: ctx.link.state.problems, notes: (await ctx.sheet()).rows.map((r) => r[ctx.columns.Notes]) }));

  // No new version: the next plain round still checks, and writes the note.
  await ctx.sync({ force: false });
  assert.equal((await ctx.sheet()).rows[2][ctx.columns.Notes], 'Cable behind frame');
});

// Graph's lost-result case: the call lands in Excel, then the session drops
// and the answer says InvalidSession.
async function landThenDropSession(url, init) {
  const landed = await fakeMsgraphFetch(url, init);
  assert.equal(landed.ok, true);
  const close = String(url).split('/workbook/')[0] + '/workbook/closeSession';
  await fakeMsgraphFetch(close, { method: 'POST', headers: init.headers, body: '{}' });
  return Response.json({ error: { code: 'InvalidSession', message: 'Session expired' } }, { status: 404 });
}

test('#2011: a single delete whose answer was lost is never sent again at the same row', async () => {
  const markers = { d1: marker('d1', 'Door 1'), d2: marker('d2', 'Door 2'), d3: marker('d3', 'Door 3') };
  const ctx = await setup(markers);
  await ctx.sync();
  delete markers.d2;
  let dropped = false;
  ctx.intercept((url, init) => {
    if (!dropped && init?.method === 'POST' && /\/range\(address='\d+:\d+'\)\/delete$/.test(decodeURIComponent(new URL(url).pathname))) {
      dropped = true;
      return landThenDropSession(url, init);
    }
    return fakeMsgraphFetch(url, init);
  });
  let round;
  try { round = await ctx.sync(); } catch { round = await ctx.sync(); }
  assert.equal(dropped, true);
  assert.deepEqual((await ctx.sheet()).rows.slice(1).map((r) => r[ctx.columns.Item]), ['Door 1', 'Door 3'],
    'The last round returned ' + round?.status);
});

test('#2011: deletes left after a lost batch are found by Row ID even when its column moved', async () => {
  const markers = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`d${i + 1}`, marker(`d${i + 1}`, `Door ${i + 1}`)]));
  const ctx = await setup(markers);
  await ctx.sync();
  for (const id of ['d2', 'd4', 'd6']) delete markers[id];
  let expired = false;
  ctx.intercept(async (url, init) => {
    if (!expired && new URL(url).pathname.endsWith('/$batch')) {
      const { requests } = JSON.parse(init.body);
      if (requests.length === 3 && requests.every((r) => r.url.endsWith('/delete'))) {
        expired = true;
        const [first, second, third] = requests;
        const done = await fakeMsgraphFetch(host + '/v1.0' + first.url, {
          method: first.method, headers: { ...first.headers, Authorization: init.headers.Authorization }, body: JSON.stringify(first.body),
        });
        assert.equal(done.ok, true);
        // A column put in front of the list before the recovery read.
        for (const row of globalThis.__fakeMsgraph.files.get(ctx.itemId).sheets[0].cells) row.unshift('');
        return Response.json({ responses: [
          { id: first.id, status: done.status },
          { id: second.id, status: 404, body: { error: { code: 'InvalidSession', message: 'Session expired' } } },
          { id: third.id, status: 424 },
        ] });
      }
    }
    return fakeMsgraphFetch(url, init);
  });
  try { await ctx.sync(); } catch { /* the next round carries on */ }
  assert.equal(expired, true);
  const items = (await ctx.sheet()).rows.slice(1).map((r) => r[ctx.columns.Item + 1]);
  assert.deepEqual(items, ['Door 1', 'Door 3', 'Door 5', 'Door 7']);
});

test('#2012: three same-name rows sorted before their Row IDs land keep their own IDs', async () => {
  const ctx = await setup({});
  await ctx.edit(
    { row: 1, col: ctx.columns.Item, value: 'Door' }, { row: 1, col: ctx.columns.Height, value: 10 }, { row: 1, col: ctx.columns.Notes, value: 'North' },
    { row: 2, col: ctx.columns.Item, value: 'Door' }, { row: 2, col: ctx.columns.Height, value: 20 }, { row: 2, col: ctx.columns.Notes, value: 'West' },
    { row: 3, col: ctx.columns.Item, value: 'Door' }, { row: 3, col: ctx.columns.Height, value: 20 }, { row: 3, col: ctx.columns.Notes, value: 'East' },
  );
  let swapped = false;
  ctx.intercept(async (url, init) => {
    if (!swapped && init?.method === 'PATCH' && /\/range\(/.test(url)
        && JSON.parse(init.body).values?.flat().some((value) => String(value).replace(/^'/, '').startsWith('v1.'))) {
      swapped = true;
      const cells = globalThis.__fakeMsgraph.files.get(ctx.itemId).sheets[0].cells;
      [cells[2], cells[3]] = [cells[3], cells[2]];
    }
    return fakeMsgraphFetch(url, init);
  });
  let round = await ctx.sync();
  for (let i = 0; i < 3 && round.status === 'retry'; i += 1) round = await ctx.sync();
  assert.equal(swapped, true);
  const bindings = (await ctx.sheet()).rows.slice(1).map((row) => {
    const { markerId } = parseRowIdToken(row[ctx.columns['Row ID']]);
    const owner = ctx.markers[markerId];
    return [row[ctx.columns.Notes], owner?.note?.text];
  });
  for (const [rowNote, ownerNote] of bindings) assert.equal(ownerNote, rowNote, JSON.stringify(bindings) + ' ' + round.status);
});

const tabsOf = async (ctx) => (await fakeApi('/files/' + ctx.itemId)).sheets;

test('#2015: a tab a person made with the same name and headings is left alone', async () => {
  const ctx = await setup({ d1: marker('d1', 'Door 1') });
  await ctx.sync();
  const layout = layoutFor([{ id: 'cameras', name: 'Cameras', checklist: [] }]);
  const scope = layout.scopes.find((sc) => sc.scopeId === 'm1:cameras');
  // Made outside the sync (as a person would): same name, same headings.
  await ctx.provider.addTabs(ctx.link.file_id, [scope], layout);
  ctx.link.layout = layout;
  ctx.markers.cam1 = { ...marker('cam1', 'Camera 1'), categoryId: 'cameras' };
  await ctx.sync();
  const cams = (await tabsOf(ctx)).filter((sh) => sh.name.startsWith('Cameras'));
  assert.deepEqual(cams.map((sh) => [sh.name, sh.rows.length]), [['Cameras - Level 1', 1], ['Cameras - Level 1 (2)', 2]]);
});

test('#2015: a tab whose setup and clean-up both failed is taken away next round, not copied', async () => {
  const ctx = await setup({ d1: marker('d1', 'Door 1') });
  await ctx.sync();
  ctx.link.layout = layoutFor([{ id: 'cameras', name: 'Cameras', checklist: [] }]);
  ctx.markers.cam1 = { ...marker('cam1', 'Camera 1'), categoryId: 'cameras' };
  let added = false;
  ctx.intercept(async (url, init) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/$batch') && !added) {
      const { requests } = JSON.parse(init.body);
      if (requests.some((r) => /worksheets\/add$/.test(r.url))) { added = true; return fakeMsgraphFetch(url, init); }
    }
    // After the tab is added: its setup and the clean-up are refused.
    if (added && (path.endsWith('/$batch') || init?.method === 'DELETE')) {
      return Response.json({ error: { code: 'InvalidAuthenticationToken' } }, { status: 401 });
    }
    return fakeMsgraphFetch(url, init);
  });
  await assert.rejects(ctx.sync(), { status: 401 });
  assert.ok(Object.keys(ctx.link.state.unsetTabs || {}).length, 'the unfinished tab is kept on the link');
  ctx.intercept(null);
  const round = await ctx.sync();
  assert.equal(round.status, 'synced');
  assert.deepEqual((await tabsOf(ctx)).filter((sh) => sh.name.startsWith('Cameras')).map((sh) => sh.name), ['Cameras - Level 1']);
});

test('#2015: the early tab save is checked under the lease', () => {
  const service = read('supabase/functions/_shared/sheetSync/service.js');
  assert.match(service, /\.eq\('id', link\.id\)\.eq\('lease_token', token\)\s*\.select\('id'\);\s*if \(saved\?\.error \|\| !Array\.isArray\(saved\?\.data\) \|\| !saved\.data\.length\) \{/);
});

const acceptedEdit = (revision, markerId, notes) => ({
  opUuid: `edit-${revision}`, excelRevision: revision, opStatus: 'accepted', opType: 'apply', markerAnnotationId: markerId,
  patch_payload: { moduleId: 'm1', categoryId: 'doors', changedFieldKeys: ['notes'], fields: { notes } },
});
const metaStore = () => { const meta = new Map(); return { getMeta: (k) => meta.get(k), setMeta: (k, v) => meta.set(k, v) }; };

test('#2014: an edit for a marker that is still loading waits, then applies once it loads', async () => {
  const { materializeAcceptedOps } = await import('../src/services/excelSyncClient.js');
  const markers = {};
  let ready = false;
  const meta = metaStore();
  const run = () => materializeAcceptedOps({
    ops: [acceptedEdit(1, 'door-1', 'Edited in Excel')], templateId: 't1', ...meta,
    getMarkers: () => markers,
    writeMarker: (id, value, { create = false } = {}) => { if (create || markers[id]) markers[id] = value; },
    markersReady: () => ready,
  });
  const first = await run();
  assert.equal(first.frontier, 0, 'nothing marked done while the marker may still be loading');
  assert.deepEqual(Object.keys(markers), []);

  markers['door-1'] = { ...marker('door-1', 'Door 1', 'Old note'), excelSync: {} };
  ready = true;
  const second = await run();
  assert.equal(second.frontier, 1);
  assert.equal(markers['door-1'].note?.text ?? markers['door-1'].notes, 'Edited in Excel');
});

test('#2014: a marker deleted while the replay runs is never written back', async () => {
  const { materializeAcceptedOps } = await import('../src/services/excelSyncClient.js');
  const live = { 'door-1': { ...marker('door-1', 'Door 1', 'Old note'), excelSync: {} } };
  const meta = metaStore();
  let wrote = 0;
  let told = null;
  await materializeAcceptedOps({
    ops: [acceptedEdit(1, 'door-1', 'Edited in Excel')], templateId: 't1', ...meta,
    getMarkers: () => live,
    // Deleted between the read and the write: the writer is told it is not a
    // create, so it keeps the delete.
    writeMarker: (id, value, opts) => {
      told = opts;
      delete live['door-1'];
      if (opts?.create || live[id]) { live[id] = value; wrote += 1; }
    },
  });
  assert.deepEqual(told, { create: false }, 'the writer is told this op may not add a marker');
  assert.equal(wrote, 0);
  assert.deepEqual(Object.keys(live), []);
});

test('#2014: the viewer reads markers live and waits for them to load', () => {
  const viewer = read('src/PDFViewer.jsx');
  assert.match(viewer, /setSurveyMarkers\(\(prev\) => \(!create && !prev\?\.\[markerId\] \? prev : \{ \.\.\.prev, \[markerId\]: resolved \}\)\);/);
  assert.match(viewer, /const live = \{ \.\.\.\(surveyMarkersRef\.current \|\| \{\}\) \};/);
  assert.match(viewer, /excelMarkersReadyRef\.current = !cloudSyncEnabled\s*\|\| \(normalAnnotationHydration\?\.ready === true/);
  assert.equal((viewer.match(/getMarkers, writeMarker, markersReady \} = makeMaterializeAccessors\(\);/g) || []).length, 2);
});

// Grok review (PR 2018): an accepted edit that came in while the markers were
// still loading waits (it is not dropped), so the open replay must run again
// once this document's markers are ready.
test('#2014: the open replay runs again when the markers finish loading', () => {
  const src = read('src/PDFViewer.jsx');
  const at = src.indexOf('const excelMarkersReady = excelMarkersReadyRef.current;');
  assert.ok(at > 0, 'the ready state is read for the replay effect');
  const effect = src.slice(at, src.indexOf(']);', at) + 3);
  assert.match(effect, /reconcileExcelSyncRef\.current\?\.\(\)/);
  assert.match(effect, /excelMarkersReady,\s*\]\);$/);
});
