// PR 2018 recheck (Codex, Dec 2): the Excel fixes for #2010 to #2016 held up
// in the common case and failed in these corners.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { fakeMsgraphFetch, resetFakeMsgraph } from '../scripts/e2e-fake-msgraph.mjs';
import { parseBody } from '../supabase/functions/_shared/inputSchema.js';
import { buildSyncLayout } from '../supabase/functions/_shared/sheetSync/layout.js';
import { createMsGraphProvider, parseMsgraphFileId } from '../supabase/functions/_shared/sheetSync/providers/msgraph.js';
import { runSheetRound } from '../supabase/functions/_shared/sheetSync/round.js';
import { mergeMarkerWrites } from '../supabase/functions/_shared/sheetSync/service.js';
import defaultKit from '../src/services/exportFormats/kits/defaultSurvey.js';

const host = 'http://fake-ms.test';
const now = new Date('2026-12-02T13:00:00Z');
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const layoutFor = () => buildSyncLayout({
  kit: defaultKit,
  template: {
    modules: [{ id: 'm1', name: 'Level 1', categories: [
      { id: 'doors', name: 'Doors', checklist: [{ id: 'height', text: 'Height', kind: 'number' }] },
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
    link, markers, columns, sheet, itemId,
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
