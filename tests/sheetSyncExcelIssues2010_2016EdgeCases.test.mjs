import assert from 'node:assert/strict';
import test from 'node:test';

import { fakeMsgraphFetch, resetFakeMsgraph } from '../scripts/e2e-fake-msgraph.mjs';
import { buildSyncLayout } from '../supabase/functions/_shared/sheetSync/layout.js';
import { createMsGraphProvider, parseMsgraphFileId } from '../supabase/functions/_shared/sheetSync/providers/msgraph.js';
import { runSheetRound } from '../supabase/functions/_shared/sheetSync/round.js';
import { mergeMarkerWrites } from '../supabase/functions/_shared/sheetSync/service.js';
import { materializeAcceptedOps } from '../src/services/excelSyncClient.js';
import defaultKit from '../src/services/exportFormats/kits/defaultSurvey.js';

const host = 'http://fake-ms.test';
const now = new Date('2026-12-02T13:00:00Z');
const layoutFor = (extra = []) => buildSyncLayout({
  kit: defaultKit,
  template: {
    modules: [{
      id: 'm1',
      name: 'Level 1',
      categories: [
        { id: 'doors', name: 'Doors', checklist: [{ id: 'height', text: 'Height', kind: 'number' }] },
        ...extra,
      ],
    }],
    entities: [],
  },
});

const marker = (id, name, text = '') => ({
  id,
  name,
  moduleId: 'm1',
  categoryId: 'doors',
  pageNumber: 1,
  bounds: { x: 1, y: 1, width: 5, height: 5 },
  checklistResponses: { height: { selection: '10' } },
  note: { text },
  changedBy: 'QA',
  changedDate: now.toISOString(),
});

async function fakeApi(path, body) {
  const response = await fakeMsgraphFetch(host + '/__fake' + path, body ? {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  } : undefined);
  assert.equal(response.ok, true);
  return response.json();
}

async function setup(markers) {
  resetFakeMsgraph();
  const layout = layoutFor();
  let intercept;
  let nextId = 0;
  const signing = {
    keyId: 'test',
    secret: btoa('fixture '.repeat(4)),
    signingDocId: 'fixture-document',
  };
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
    link,
    markers,
    columns,
    sheet,
    itemId,
    intercept(fn) { intercept = fn; },
    change: (operation, body) => fakeApi(workbookPath + '/' + operation, body),
    edit: (...edits) => fakeApi(workbookPath + '/edit', { edits }),
    async sync(opts = {}) {
      const result = await runSheetRound({
        link,
        provider,
        signing,
        now,
        force: opts.force ?? true,
        newMarkerId: () => 'imported-' + (++nextId),
        loadMarkers: async () => structuredClone(markers),
        saveMarkers: async (writes) => Object.assign(markers, mergeMarkerWrites(markers, markers, writes)),
        ...(opts.onTabsAdded ? { onTabsAdded: opts.onTabsAdded } : {}),
      });
      if (result.patch) Object.assign(link, result.patch);
      return result;
    },
  };
}

test('#2010 retry: non-forced next sync rechecks merge map once 503 clears', async () => {
  const ctx = await setup({
    d1: marker('d1', 'Door 1', 'Upper note'),
    d2: marker('d2', 'Door 2', 'Cable behind frame'),
  });
  await ctx.sync();
  await ctx.edit({ row: 2, col: ctx.columns.Notes, value: '' });
  let fail = true;
  ctx.intercept((url, init) => {
    if (fail && new URL(url).pathname.endsWith('/content') && (init.method ?? 'GET') === 'GET') {
      return new Response(null, { status: 503 });
    }
    return fakeMsgraphFetch(url, init);
  });

  const held = await ctx.sync({ force: false });
  assert.equal(held.status, 'synced');
  assert.equal(ctx.markers.d2.note.text, 'Cable behind frame');
  assert.equal(ctx.link.state.mergeCheckPending, true);
  assert.ok((ctx.link.state.problems || []).some((p) => /merged cells/.test(p.message)));

  // Once 503 recovers, a normal non-forced round retries and applies the real clear.
  fail = false;
  const recovered = await ctx.sync({ force: false });
  assert.equal(recovered.status, 'synced');
  assert.equal(ctx.markers.d2.note.text, '');
  assert.equal(ctx.link.state.mergeCheckPending, undefined);
});

test('#2013 value check: changed conflict value stays open even for the same field key', async () => {
  const ctx = await setup({ d1: marker('d1', 'Door 1', 'Initial note') });
  await ctx.sync();
  ctx.markers.d1.note.text = 'Survey note';
  await ctx.edit({ row: 1, col: ctx.columns.Notes, value: 'Excel note' });
  await ctx.sync();

  // Excel changes again after the card was shown to the user.
  await ctx.edit({ row: 1, col: ctx.columns.Notes, value: 'Brand new unseen Excel note' });
  ctx.link.state.choices = {
    d1: {
      side: 'sheet',
      fields: [{ key: 'notes', app: 'Survey note', sheet: 'Excel note' }],
    },
  };
  await ctx.sync();
  assert.equal(ctx.markers.d1.note.text, 'Survey note');
  assert.equal(ctx.link.state.conflicts.d1?.fields?.[0]?.sheet, 'Brand new unseen Excel note');
});

test('#2014 skipped deleted apply op is idempotent and does not block later ops on other markers', async () => {
  const markers = {
    live: { id: 'live', moduleId: 'm1', categoryId: 'doors', note: { text: 'old' } },
  };
  const meta = new Map();
  const acks = [];
  const ops = [
    {
      op_uuid: 'edit-deleted',
      excel_revision: 1,
      op_status: 'accepted',
      op_type: 'apply',
      marker_annotation_id: 'deleted-door',
      patch_payload: { moduleId: 'm1', categoryId: 'doors', changedFieldKeys: ['notes'], fields: { notes: 'stale' } },
    },
    {
      op_uuid: 'edit-live',
      excel_revision: 2,
      op_status: 'accepted',
      op_type: 'apply',
      marker_annotation_id: 'live',
      patch_payload: { moduleId: 'm1', categoryId: 'doors', changedFieldKeys: ['notes'], fields: { notes: 'fresh' } },
    },
  ];
  const r1 = await materializeAcceptedOps({
    ops,
    templateId: 'tpl',
    getMarkers: () => markers,
    writeMarker: (id, value) => { markers[id] = value; },
    getMeta: (key) => meta.get(key),
    setMeta: (key, value) => meta.set(key, value),
    ack: async (value) => acks.push(value),
  });
  assert.deepEqual(Object.keys(markers), ['live']);
  assert.equal(markers.live.note.text, 'fresh');
  assert.deepEqual(r1.materialized, ['edit-live']);
  assert.deepEqual(r1.skipped, ['edit-deleted']);
  assert.equal(r1.frontier, 2);
  assert.deepEqual(acks, [{ opUuid: 'edit-live', status: 'materialized' }]);
});

test('#2015 onTabsAdded persists tab ID before row writes; a failed save writes no rows and the retry makes one tab', async () => {
  const ctx = await setup({ d1: marker('d1', 'Door 1') });
  await ctx.sync();
  ctx.link.layout = layoutFor([{ id: 'cameras', name: 'Cameras', checklist: [] }]);
  ctx.markers.cam1 = { ...marker('cam1', 'Camera 1'), categoryId: 'cameras' };

  const persisted = [];
  let refused = false;
  ctx.intercept((url, init) => {
    if (!refused && init.method === 'POST' && new URL(url).pathname.endsWith('/insert')) {
      refused = true;
      return Response.json({ error: { code: 'InvalidAuthenticationToken' } }, { status: 401 });
    }
    return fakeMsgraphFetch(url, init);
  });

  await assert.rejects(
    ctx.sync({ onTabsAdded: async (sheetIds) => { persisted.push({ ...sheetIds }); } }),
    { status: 401 },
  );
  assert.equal(persisted.length, 1);
  assert.ok(persisted[0]['m1:cameras'], 'tab ID saved via onTabsAdded before row insert failed');

  // The early save itself fails (Codex, PR 2018): no rows go in, and the tab
  // is kept as unset for the next round.
  // This part starts clean: the first part's Cameras tab and its ID removed.
  delete ctx.link.state.sheetIds['m1:cameras'];
  const before = (await fakeApi('/files/' + ctx.itemId)).sheets.length;
  globalThis.__fakeMsgraph.files.get(ctx.itemId).sheets.splice(before - 1, 1);
  await assert.rejects(ctx.sync({ onTabsAdded: async () => { throw Object.assign(new Error('lease lost'), { status: 409 }); } }), /lease lost/);
  const cams = (await fakeApi('/files/' + ctx.itemId)).sheets.filter((sh) => sh.name.startsWith('Cameras'));
  assert.equal(cams.length, 1);
  assert.equal(cams[0].rows.length, 1, 'only the heading row: nothing written into an unsaved tab');
  assert.ok(Object.keys(ctx.link.state.unsetTabs || {}).length, 'kept for the next round');

  const round = await ctx.sync();
  assert.equal(round.status, 'synced');
  const tabs = (await fakeApi('/files/' + ctx.itemId)).sheets.map((sh) => sh.name);
  assert.deepEqual(tabs.filter((name) => name.startsWith('Cameras')), ['Cameras - Level 1']);
});

test('#2016 editing note in Survey while merged sends the updated note once unmerged', async () => {
  const ctx = await setup({
    d1: marker('d1', 'Door 1', 'Upper note'),
    d2: marker('d2', 'Door 2', 'Cable behind frame'),
  });
  await ctx.sync();
  const col = String.fromCharCode(65 + ctx.columns.Notes);
  await ctx.change('merge', { range: col + '2:' + col + '3' });
  await ctx.sync();

  ctx.markers.d2.note.text = 'Updated while merged';
  await ctx.sync();
  assert.equal((await ctx.sheet()).rows[2][ctx.columns.Notes], '');

  globalThis.__fakeMsgraph.files.get(ctx.itemId).sheets[0].merges = [];
  await ctx.edit({ row: 2, col: ctx.columns.Notes, value: '' });
  const round = await ctx.sync();
  assert.equal(round.status, 'synced');
  assert.equal((await ctx.sheet()).rows[2][ctx.columns.Notes], 'Updated while merged');
  assert.deepEqual(ctx.link.state.stuck, {});
});
