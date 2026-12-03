import assert from 'node:assert/strict';
import test from 'node:test';

import { fakeMsgraphFetch, resetFakeMsgraph } from '../scripts/e2e-fake-msgraph.mjs';
import { parseRowIdToken } from '../supabase/functions/_shared/matcher/rowIdToken.js';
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
  const signing = {
    keyId: 'test', secret: btoa('fixture '.repeat(4)), signingDocId: 'fixture-document',
  };
  const provider = createMsGraphProvider({
    getAccessToken: async () => ['fake', 'ms', 'access', 1].join('-'),
    baseUrl: host + '/v1.0',
    fetch: (url, init) => {
      assert.equal(new URL(url).origin, host);
      return intercept ? intercept(url, init) : fakeMsgraphFetch(url, init);
    },
  });
  const made = await provider.createFile({ title: 'Test survey', layout });
  const { itemId } = parseMsgraphFileId(made.fileId);
  const link = { file_id: made.fileId, layout, state: { sheetIds: made.sheetIds } };
  const workbookPath = '/files/' + itemId;
  const sheet = async () => (await fakeApi(workbookPath)).sheets[0];
  const columns = Object.fromEntries((await sheet()).rows[0].map((label, index) => [label, index]));
  return {
    link, markers, columns, sheet, itemId,
    intercept(fn) { intercept = fn; },
    change: (operation, body) => fakeApi(workbookPath + '/' + operation, body),
    edit: (...edits) => fakeApi(workbookPath + '/edit', { edits }),
    async sync() {
      const result = await runSheetRound({
        link, provider, signing, now, force: true,
        newMarkerId: () => 'imported-' + (++nextId),
        loadMarkers: async () => structuredClone(markers),
        saveMarkers: async (writes) => Object.assign(markers, mergeMarkerWrites(markers, markers, writes)),
      });
      if (result.patch) Object.assign(link, result.patch);
      return result;
    },
  };
}

test('An unreadable merge map cannot erase a saved Survey note', async () => {
  const ctx = await setup({
    d1: marker('d1', 'Door 1', 'Upper note'),
    d2: marker('d2', 'Door 2', 'Cable behind frame'),
  });
  await ctx.sync();
  const col = String.fromCharCode(65 + ctx.columns.Notes);
  await ctx.change('merge', { range: col + '2:' + col + '3' });
  assert.equal((await ctx.sheet()).rows[2][ctx.columns.Notes], '');
  let refused = 0;
  ctx.intercept((url, init) => {
    if (new URL(url).pathname.endsWith('/content') && (init.method ?? 'GET') === 'GET') {
      refused += 1;
      return new Response(null, { status: 503 });
    }
    return fakeMsgraphFetch(url, init);
  });

  const round = await ctx.sync();
  assert.equal(refused, 1);
  assert.equal(ctx.markers.d2.note.text, 'Cable behind frame', 'The round returned ' + round.status);
});

test('Session expiry partway through a delete batch preserves unrelated workbook rows', async () => {
  const markers = Object.fromEntries(Array.from({ length: 7 }, (_, i) => {
    const id = 'd' + (i + 1);
    return [id, marker(id, 'Door ' + (i + 1))];
  }));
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
        const firstResponse = await fakeMsgraphFetch(host + '/v1.0' + first.url, {
          method: first.method,
          headers: { ...first.headers, Authorization: init.headers.Authorization },
          body: JSON.stringify(first.body),
        });
        assert.equal(firstResponse.ok, true);
        const close = first.url.split('/workbook/')[0] + '/workbook/closeSession';
        const closed = await fakeMsgraphFetch(host + '/v1.0' + close, {
          method: 'POST',
          headers: { ...first.headers, Authorization: init.headers.Authorization },
          body: '{}',
        });
        assert.equal(closed.ok, true);
        return Response.json({ responses: [
          { id: first.id, status: firstResponse.status },
          { id: second.id, status: 404, body: { error: { code: 'InvalidSession', message: 'Session expired' } } },
          { id: third.id, status: 424 },
        ] });
      }
    }
    return fakeMsgraphFetch(url, init);
  });

  let round;
  try {
    round = await ctx.sync();
  } catch (error) {
    assert.equal(error.code, 'InvalidSession');
    round = await ctx.sync();
  }
  assert.equal(expired, true);
  assert.deepEqual((await ctx.sheet()).rows.slice(1).map((r) => r[ctx.columns.Item]),
    ['Door 1', 'Door 3', 'Door 5', 'Door 7'], 'The last round returned ' + round.status);
});

test('Sorting two new rows during import keeps each Row ID on its own item', async () => {
  const ctx = await setup({});
  await ctx.edit(
    { row: 1, col: ctx.columns.Item, value: 'Door Alpha' },
    { row: 1, col: ctx.columns.Notes, value: 'East hall' },
    { row: 2, col: ctx.columns.Item, value: 'Door Bravo' },
    { row: 2, col: ctx.columns.Notes, value: 'West hall' },
  );
  let sorted = false;
  ctx.intercept(async (url, init) => {
    if (!sorted && init.method === 'PATCH' && /\/range\(/.test(url)
        && JSON.parse(init.body).values?.flat().some((value) => String(value).replace(/^'/, '').startsWith('v1.'))) {
      sorted = true;
      await ctx.change('sort', {});
    }
    return fakeMsgraphFetch(url, init);
  });

  let round = await ctx.sync();
  if (round.status === 'retry') round = await ctx.sync();
  assert.equal(sorted, true);
  const visibleRows = (await ctx.sheet()).rows.slice(1);
  const bravoId = Object.values(ctx.markers).find((m) => m.name === 'Door Bravo').id;
  const bindings = visibleRows.map((row) => {
    const { markerId } = parseRowIdToken(row[ctx.columns['Row ID']]);
    return [row[ctx.columns.Item], ctx.markers[markerId]?.name];
  });
  await ctx.edit({ row: 1, col: ctx.columns.Notes, value: 'New note for Door Bravo' });
  await ctx.sync();
  assert.deepEqual({ bindings, bravoNote: ctx.markers[bravoId].note.text }, {
    bindings: [['Door Bravo', 'Door Bravo'], ['Door Alpha', 'Door Alpha']],
    bravoNote: 'New note for Door Bravo',
  }, 'The sorting round returned ' + round.status);
});

test('A choice for a note conflict cannot resolve an unseen checklist conflict', async () => {
  const ctx = await setup({ d1: marker('d1', 'Door 1', 'Initial note') });
  await ctx.sync();
  ctx.markers.d1.note.text = 'Survey note';
  await ctx.edit({ row: 1, col: ctx.columns.Notes, value: 'Excel note' });
  await ctx.sync();
  assert.deepEqual(ctx.link.state.conflicts.d1.fields.map((f) => f.key), ['notes']);

  ctx.markers.d1.checklistResponses.height.selection = '20';
  await ctx.edit({ row: 1, col: ctx.columns.Height, value: 30 });
  // The choose action saves just the marker ID and the chosen side under the lease.
  ctx.link.state.choices = { d1: 'sheet' };
  await ctx.sync();

  assert.deepEqual({
    answer: ctx.markers.d1.checklistResponses.height.selection,
    pending: ctx.link.state.conflicts.d1?.fields.some((f) => f.key === 'answer:height') ?? false,
  }, { answer: '20', pending: true });
});

test('Unmerging the cell lets Survey send its saved note back to Excel', async () => {
  const ctx = await setup({
    d1: marker('d1', 'Door 1', 'Upper note'),
    d2: marker('d2', 'Door 2', 'Cable behind frame'),
  });
  await ctx.sync();
  const col = String.fromCharCode(65 + ctx.columns.Notes);
  await ctx.change('merge', { range: col + '2:' + col + '3' });
  await ctx.sync();
  assert.equal(ctx.markers.d2.note.text, 'Cable behind frame');
  assert.equal(ctx.link.state.stuck['d2|notes'], true);

  // Unmerge leaves the lower value empty in Excel. The fake has no unmerge route.
  globalThis.__fakeMsgraph.files.get(ctx.itemId).sheets[0].merges = [];
  await ctx.edit({ row: 2, col: ctx.columns.Notes, value: '' });
  const round = await ctx.sync();
  assert.equal((await ctx.sheet()).rows[2][ctx.columns.Notes], 'Cable behind frame',
    'The round returned ' + round.status);
});

test('An accepted edit for a marker deleted during Excel import does not recreate it', async () => {
  const markers = {};
  const meta = new Map();
  const acks = [];
  const result = await materializeAcceptedOps({
    ops: [{
      opUuid: 'accepted-edit', excelRevision: 1, opStatus: 'accepted',
      opType: 'apply', markerAnnotationId: 'deleted-door',
      patchPayload: {
        moduleId: 'm1', categoryId: 'doors', changedFieldKeys: ['notes'],
        fields: { notes: 'Excel edit started before the delete' },
      },
    }],
    templateId: 'survey-template',
    getMarkers: () => markers,
    writeMarker: (id, value) => { markers[id] = value; },
    getMeta: (key) => meta.get(key),
    setMeta: (key, value) => meta.set(key, value),
    ack: async (value) => acks.push(value),
  });

  assert.deepEqual({
    liveMarkers: Object.keys(markers),
    markedDone: result.materialized,
  }, { liveMarkers: [], markedDone: [] });
});

test('A failed sign-in during a new category sync does not leave a duplicate workbook tab', async () => {
  const ctx = await setup({ d1: marker('d1', 'Door 1') });
  await ctx.sync();
  ctx.link.layout = layoutFor([{ id: 'cameras', name: 'Cameras', checklist: [] }]);
  ctx.markers.cam1 = { ...marker('cam1', 'Camera 1'), categoryId: 'cameras' };

  let refused = false;
  ctx.intercept((url, init) => {
    if (!refused && init.method === 'POST' && new URL(url).pathname.endsWith('/insert')) {
      refused = true;
      return Response.json({ error: { code: 'InvalidAuthenticationToken' } }, { status: 401 });
    }
    return fakeMsgraphFetch(url, init);
  });

  await assert.rejects(ctx.sync(), { status: 401 });
  const firstTabs = (await fakeApi('/files/' + ctx.itemId)).sheets.map((s) => s.name);
  assert.equal(firstTabs.filter((name) => name.startsWith('Cameras')).length, 1);

  const round = await ctx.sync();
  const tabs = (await fakeApi('/files/' + ctx.itemId)).sheets.map((s) => s.name);
  assert.deepEqual(tabs.filter((name) => name.startsWith('Cameras')), ['Cameras - Level 1'],
    'The retry returned ' + round.status);
});
