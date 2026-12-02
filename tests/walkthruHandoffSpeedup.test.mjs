import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { createClient } from '@supabase/supabase-js';
import { summarizeWalkPreview } from '../src/suite/walkthruHandoff.js';
import {
  buildWalkthruPdfCacheKey,
  clearWalkthruPdfCache,
  readWalk,
  sendWalkToProject,
} from '../src/suite/walkthruHandoffRun.js';
import {
  WALKTHRU_PDF_CACHE_MAX_ENTRIES,
  getClientPdfCache,
  readCachedPdf,
  writeCachedPdf,
} from '../src/suite/walkthruPdfCache.js';

const FLOOR_ID = 'f1111111-1111-4111-8111-111111111111';
const ASSET_ID_1 = 'a1111111-1111-4111-8111-111111111111';
const ASSET_ID_2 = 'a2222222-2222-4222-8222-222222222222';

const TEMPLATE = {
  id: 'tpl-1',
  name: 'Security',
  modules: [{ id: 'mod-sec', name: 'Security', categories: [{ id: 'cat-cam', name: 'Camera' }] }],
};

async function makePdfBlob(pageCount) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage([600 + i * 50, 800]);
  }
  return new Blob([await doc.save()], { type: 'application/pdf' });
}

function makeQuery(getRows) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    is: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    then: (resolve) => resolve({ data: getRows(), error: null }),
  };
  return chain;
}

function makeSupabaseWithRealStorage({ getTables, getBlobForPath, onFetch = null }) {
  const fetchCalls = [];
  const realClient = createClient('https://example.supabase.co', 'anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (url, init) => {
        const call = { url: String(url), method: init?.method, cache: init?.cache };
        fetchCalls.push(call);
        if (onFetch) {
          const custom = await onFetch(call);
          if (custom) return custom;
        }
        const match = String(url).match(/\/walkthrough-assets\/(.+)$/);
        const path = match ? decodeURIComponent(match[1]) : '';
        const blob = getBlobForPath(path);
        if (!blob) {
          return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
        }
        return new Response(blob, {
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Cache-Control': 'private, max-age=3600',
          },
        });
      },
    },
  });

  const supabase = {
    schema: () => ({
      from: (table) => makeQuery(() => getTables()[table] || []),
    }),
    storage: realClient.storage,
  };
  return { supabase, fetchCalls };
}

function stubOpenDoc() {
  return async () => ({
    getSurveyMarkers: () => ({}),
    applySurveyMarkers: () => {},
    getMeta: () => null,
    setMeta: () => {},
    drain: async () => {},
    flushSnapshot: async () => {},
    destroy: async () => {},
  });
}

test('speed-up #1: partial saved order still reads PDF (cache: no-store), counts unlisted pages, and Add walk reuses bytes', async () => {
  const threePageBlob = await makePdfBlob(3);
  const partialOrder = [
    { floorId: FLOOR_ID, assetId: ASSET_ID_1, pageIndex: 0 },
    { floorId: FLOOR_ID, assetId: ASSET_ID_1, pageIndex: 1, hidden: true },
  ];
  const tables = {
    walkthroughs: [{ id: 'w-partial-speedup', name: 'Partial Speedup Walk', page_order: partialOrder }],
    floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID_1, updated_at: '2026-07-01T00:00:00Z' }],
    nodes: [],
    notes: [],
    media_assets: [],
    audio_recordings: [],
    page_locations: [],
    floor_assets: [{ id: ASSET_ID_1, format: 'pdf', storage_path: 'w/partial.pdf', original_filename: 'partial.pdf', version: 1 }],
    node_types: [],
  };
  const { supabase, fetchCalls } = makeSupabaseWithRealStorage({
    getTables: () => tables,
    getBlobForPath: () => threePageBlob,
  });

  const walk = await readWalk(supabase, 'w-partial-speedup');
  assert.equal(walk.floors[0].page_count, 3);
  assert.equal(summarizeWalkPreview(walk).pages, 2, 'preview must count visible page 1 + unlisted page 3');
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].cache, 'no-store');

  let uploadedFile = null;
  await sendWalkToProject({
    supabase,
    walk,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async (file) => {
      uploadedFile = file;
      return { id: 'doc-partial-speedup' };
    },
    pageSizes: async () => () => null,
    openDoc: stubOpenDoc(),
    newId: () => 'm-1',
  });

  assert.equal(fetchCalls.length, 1, 'Add walk must reuse preview bytes when asset id + version match');
  const importedPdf = await PDFDocument.load(new Uint8Array(await uploadedFile.arrayBuffer()));
  assert.equal(importedPdf.getPageCount(), 2);
});

test('speed-up #2: full saved order with known page_count makes zero preview downloads', async () => {
  const fullOrder = [
    { floorId: FLOOR_ID, assetId: ASSET_ID_1, pageIndex: 0 },
    { floorId: FLOOR_ID, assetId: ASSET_ID_1, pageIndex: 1, hidden: true },
    { floorId: FLOOR_ID, assetId: ASSET_ID_1, pageIndex: 2 },
  ];
  const tables = {
    walkthroughs: [{ id: 'w-full-order', name: 'Full Order Walk', page_order: fullOrder }],
    floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID_1, updated_at: '2026-07-01T00:00:00Z' }],
    nodes: [],
    notes: [],
    media_assets: [],
    audio_recordings: [],
    page_locations: [],
    floor_assets: [{
      id: ASSET_ID_1,
      format: 'pdf',
      storage_path: 'w/full.pdf',
      original_filename: 'full.pdf',
      version: 1,
      page_count: 3,
    }],
    node_types: [],
  };
  const { supabase, fetchCalls } = makeSupabaseWithRealStorage({
    getTables: () => tables,
    getBlobForPath: () => {
      throw new Error('storage must not be downloaded when full saved order already has page_count');
    },
  });

  const walk = await readWalk(supabase, 'w-full-order');
  assert.equal(fetchCalls.length, 0);
  assert.equal(summarizeWalkPreview(walk).pages, 2);
});

test('speed-up #3: cache hit after import counts real pages from cached bytes when saved order is cleared', async () => {
  const threePageBlob = await makePdfBlob(3);
  let currentOrder = [
    { floorId: FLOOR_ID, assetId: ASSET_ID_1, pageIndex: 0 },
    { floorId: FLOOR_ID, assetId: ASSET_ID_1, pageIndex: 1, hidden: true },
    { floorId: FLOOR_ID, assetId: ASSET_ID_1, pageIndex: 2 },
  ];
  let includeKnownPageCount = true;

  const { supabase, fetchCalls } = makeSupabaseWithRealStorage({
    getTables: () => ({
      walkthroughs: [{ id: 'w-cache-count', name: 'Ordered Then Cleared', page_order: currentOrder }],
      floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID_1, updated_at: '2026-07-01T00:00:00Z' }],
      nodes: [],
      notes: [],
      media_assets: [],
      audio_recordings: [],
      page_locations: [],
      floor_assets: [{
        id: ASSET_ID_1,
        format: 'pdf',
        storage_path: 'w/ordered.pdf',
        original_filename: 'ordered.pdf',
        version: 1,
        ...(includeKnownPageCount ? { page_count: 3 } : {}),
      }],
      node_types: [],
    }),
    getBlobForPath: () => threePageBlob,
  });

  // 1. Preview with full saved order + known page_count -> 0 downloads.
  const orderedWalk = await readWalk(supabase, 'w-cache-count');
  assert.equal(fetchCalls.length, 0);
  assert.equal(summarizeWalkPreview(orderedWalk).pages, 2);

  // 2. Import downloads the PDF once and caches bytes (without a pageCount yet).
  await sendWalkToProject({
    supabase,
    walk: orderedWalk,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async () => ({ id: 'doc-ordered' }),
    pageSizes: async () => () => null,
    openDoc: stubOpenDoc(),
    newId: () => 'm-1',
  });
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].cache, 'no-store');

  // 3. Clear saved page_order and reopen preview in the same dialog session
  //    without page_count metadata: must hit cache (0 new downloads) AND count
  //    3 pages directly from the cached bytes.
  currentOrder = [];
  includeKnownPageCount = false;
  const reopenedWalk = await readWalk(supabase, 'w-cache-count');
  assert.equal(fetchCalls.length, 1, 'reopened preview must reuse cached bytes without re-downloading');
  assert.equal(reopenedWalk.floors[0].page_count, 3);
  assert.equal(summarizeWalkPreview(reopenedWalk).pages, 3);
});

test('speed-up #4: file replaced during an open preview (new asset id, new version, or new updated_at) is fetched fresh on Add walk', async () => {
  const threePageBlob = await makePdfBlob(3);
  const fourPageBlob = await makePdfBlob(4);

  let activeAssetId = ASSET_ID_1;
  let floorUpdatedAt = '2026-07-01T00:00:00Z';
  let assetRows = [
    { id: ASSET_ID_1, format: 'pdf', storage_path: 'w/plan.pdf', original_filename: 'plan.pdf', version: 1 },
  ];
  let currentBlob = threePageBlob;

  const { supabase, fetchCalls } = makeSupabaseWithRealStorage({
    getTables: () => ({
      walkthroughs: [{ id: 'w-replace', name: 'Replaced Plan', page_order: [] }],
      floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: activeAssetId, updated_at: floorUpdatedAt }],
      nodes: [],
      notes: [],
      media_assets: [],
      audio_recordings: [],
      page_locations: [],
      floor_assets: assetRows,
      node_types: [],
    }),
    getBlobForPath: () => currentBlob,
  });

  // Case A: new asset ID while preview is open (even on the same storage_path).
  const walkA = await readWalk(supabase, 'w-replace');
  assert.equal(summarizeWalkPreview(walkA).pages, 3);
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].cache, 'no-store');

  activeAssetId = ASSET_ID_2;
  assetRows = [
    { id: ASSET_ID_2, format: 'pdf', storage_path: 'w/plan.pdf', original_filename: 'plan.pdf', version: 2 },
  ];
  currentBlob = fourPageBlob;

  let uploadedA = null;
  await sendWalkToProject({
    supabase,
    walk: walkA,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async (file) => {
      uploadedA = file;
      return { id: 'doc-a' };
    },
    pageSizes: async () => () => null,
    openDoc: stubOpenDoc(),
    newId: () => 'm-a',
  });
  assert.equal(fetchCalls.length, 2, 'new asset id must bypass cached preview bytes');
  assert.equal(fetchCalls[1].cache, 'no-store');
  assert.equal((await PDFDocument.load(new Uint8Array(await uploadedA.arrayBuffer()))).getPageCount(), 4);

  // Case B: same asset ID with incremented version while preview is open.
  clearWalkthruPdfCache(supabase);
  activeAssetId = ASSET_ID_1;
  floorUpdatedAt = '2026-07-01T00:00:00Z';
  assetRows = [
    { id: ASSET_ID_1, format: 'pdf', storage_path: 'w/plan.pdf', original_filename: 'plan.pdf', version: 1 },
  ];
  currentBlob = threePageBlob;

  const walkB = await readWalk(supabase, 'w-replace');
  assert.equal(summarizeWalkPreview(walkB).pages, 3);
  assert.equal(fetchCalls.length, 3);

  assetRows = [
    { id: ASSET_ID_1, format: 'pdf', storage_path: 'w/plan.pdf', original_filename: 'plan.pdf', version: 2 },
  ];
  currentBlob = fourPageBlob;

  let uploadedB = null;
  await sendWalkToProject({
    supabase,
    walk: walkB,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async (file) => {
      uploadedB = file;
      return { id: 'doc-b' };
    },
    pageSizes: async () => () => null,
    openDoc: stubOpenDoc(),
    newId: () => 'm-b',
  });
  assert.equal(fetchCalls.length, 4, 'same asset id with new version must fetch fresh');
  assert.equal(fetchCalls[3].cache, 'no-store');
  assert.equal((await PDFDocument.load(new Uint8Array(await uploadedB.arrayBuffer()))).getPageCount(), 4);

  // Case C: same asset ID and version, but floor.updated_at changed while preview is open.
  clearWalkthruPdfCache(supabase);
  assetRows = [
    { id: ASSET_ID_1, format: 'pdf', storage_path: 'w/plan.pdf', original_filename: 'plan.pdf', version: 2 },
  ];
  currentBlob = threePageBlob;

  const walkC = await readWalk(supabase, 'w-replace');
  assert.equal(summarizeWalkPreview(walkC).pages, 3);
  assert.equal(fetchCalls.length, 5);

  floorUpdatedAt = '2026-07-01T00:05:00Z';
  currentBlob = fourPageBlob;

  let uploadedC = null;
  await sendWalkToProject({
    supabase,
    walk: walkC,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async (file) => {
      uploadedC = file;
      return { id: 'doc-c' };
    },
    pageSizes: async () => () => null,
    openDoc: stubOpenDoc(),
    newId: () => 'm-c',
  });
  assert.equal(fetchCalls.length, 6, 'changed updated_at stamp must fetch fresh');
  assert.equal(fetchCalls[5].cache, 'no-store');
  assert.equal((await PDFDocument.load(new Uint8Array(await uploadedC.arrayBuffer()))).getPageCount(), 4);
});

test('speed-up #5: Add walk makes no second download when version matches, clearWalkthruPdfCache resets it, and dialog clears cache on close', async () => {
  const threePageBlob = await makePdfBlob(3);
  const tables = {
    walkthroughs: [{ id: 'w-reuse', name: 'Reuse Walk', page_order: [] }],
    floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID_1, updated_at: '2026-07-01T00:00:00Z' }],
    nodes: [],
    notes: [],
    media_assets: [],
    audio_recordings: [],
    page_locations: [],
    floor_assets: [{ id: ASSET_ID_1, format: 'pdf', storage_path: 'w/reuse.pdf', original_filename: 'reuse.pdf', version: 3 }],
    node_types: [],
  };
  const { supabase, fetchCalls } = makeSupabaseWithRealStorage({
    getTables: () => tables,
    getBlobForPath: () => threePageBlob,
  });

  const walk = await readWalk(supabase, 'w-reuse');
  assert.equal(summarizeWalkPreview(walk).pages, 3);
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].cache, 'no-store');

  let uploadedFile = null;
  await sendWalkToProject({
    supabase,
    walk,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async (file) => {
      uploadedFile = file;
      return { id: 'doc-reuse' };
    },
    pageSizes: async () => () => null,
    openDoc: stubOpenDoc(),
    newId: () => 'm-reuse',
  });
  assert.equal(fetchCalls.length, 1, 'Add walk must not download a second time when asset id + version match');
  assert.equal((await PDFDocument.load(new Uint8Array(await uploadedFile.arrayBuffer()))).getPageCount(), 3);

  // Closing the dialog clears the cache so the next dialog open fetches fresh.
  clearWalkthruPdfCache(supabase);
  await readWalk(supabase, 'w-reuse');
  assert.equal(fetchCalls.length, 2, 'after clearWalkthruPdfCache, preview must download fresh');
  assert.equal(fetchCalls[1].cache, 'no-store');

  // Verify WalkthruHandoffDialog wires clearWalkthruPdfCache into unmount cleanup.
  const dialogSrc = readFileSync(new URL('../src/home/WalkthruHandoffDialog.jsx', import.meta.url), 'utf8');
  assert.match(dialogSrc, /clearWalkthruPdfCache/);
  assert.match(dialogSrc, /return \(\) => \{\s*clearWalkthruPdfCache\(supabase\);\s*\};/);
});

test('speed-up #6: storage failure falls back to estimate without poisoning cache, and cache stays bounded', async () => {
  const threePageBlob = await makePdfBlob(3);
  let failStorage = true;
  const tables = {
    walkthroughs: [{ id: 'w-fallback', name: 'Fallback Walk', page_order: [] }],
    floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID_1, updated_at: '2026-07-01T00:00:00Z' }],
    nodes: [],
    notes: [],
    media_assets: [],
    audio_recordings: [],
    page_locations: [],
    floor_assets: [{ id: ASSET_ID_1, format: 'pdf', storage_path: 'w/fallback.pdf', original_filename: 'fallback.pdf', version: 1 }],
    node_types: [],
  };
  const { supabase, fetchCalls } = makeSupabaseWithRealStorage({
    getTables: () => tables,
    getBlobForPath: () => threePageBlob,
    onFetch: () => (failStorage ? new Response('Service Unavailable', { status: 503 }) : null),
  });

  // 503 falls back cleanly to 1-page estimate and does not cache the failure.
  const fallbackWalk = await readWalk(supabase, 'w-fallback');
  assert.equal(fallbackWalk.floors[0].page_count, undefined);
  assert.equal(summarizeWalkPreview(fallbackWalk).pages, 1);
  assert.equal(fetchCalls.length, 1);

  // Once storage recovers, reading again downloads and counts all 3 pages.
  failStorage = false;
  const recoveredWalk = await readWalk(supabase, 'w-fallback');
  assert.equal(recoveredWalk.floors[0].page_count, 3);
  assert.equal(summarizeWalkPreview(recoveredWalk).pages, 3);
  assert.equal(fetchCalls.length, 2);

  // Unversioned assets never produce a cache key.
  assert.equal(
    buildWalkthruPdfCacheKey({ id: ASSET_ID_1, storage_path: 'w/no-version.pdf' }, { id: FLOOR_ID }),
    null,
  );

  // Bounded LRU eviction: inserting more than WALKTHRU_PDF_CACHE_MAX_ENTRIES evicts oldest.
  const cacheClient = {};
  const cache = getClientPdfCache(cacheClient);
  for (let i = 0; i < WALKTHRU_PDF_CACHE_MAX_ENTRIES + 2; i += 1) {
    writeCachedPdf(cache, `k-${i}`, { blob: threePageBlob, pageCount: 3, size: 1024 });
  }
  assert.equal(cache.size, WALKTHRU_PDF_CACHE_MAX_ENTRIES);
  assert.equal(readCachedPdf(cache, 'k-0'), null);
  assert.equal(readCachedPdf(cache, 'k-1'), null);
  assert.ok(readCachedPdf(cache, `k-${WALKTHRU_PDF_CACHE_MAX_ENTRIES + 1}`));
});
