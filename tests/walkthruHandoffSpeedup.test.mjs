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
    range: () => chain,
    limit: () => chain,
    then: (resolve) => resolve({ data: getRows(), error: null }),
  };
  return chain;
}

/**
 * Storage mock backed by real `@supabase/supabase-js` Storage client.
 * Modes:
 *   - 'supabase-info': cross-origin Supabase Storage behavior — GET omits ETag
 *     (CORS) and `/object/info/walkthrough-assets/<path>` returns `{ version, etag, size, last_modified }`.
 *   - 'http-etag': non-Supabase HTTP server — `/object/info/` returns 404,
 *     while GET and HEAD return `ETag`, `Last-Modified`, and `Content-Length`.
 *   - 'no-validators': `/object/info/` returns 404 and GET omits ETag/Last-Modified.
 */
function makeSupabaseWithRealStorage({
  getTables,
  getObjectForPath,
  mode = 'supabase-info',
  onFetch = null,
}) {
  const fetchCalls = [];
  const pdfGetCalls = [];
  const infoCalls = [];
  const headCalls = [];
  const authListeners = [];

  const realClient = createClient('https://example.supabase.co', 'anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (url, init) => {
        const method = String(init?.method || 'GET').toUpperCase();
        const urlStr = String(url);
        const call = { url: urlStr, method, cache: init?.cache };
        fetchCalls.push(call);
        if (onFetch) {
          const custom = await onFetch(call);
          if (custom) return custom;
        }

        const infoMatch = urlStr.match(/\/object\/info\/walkthrough-assets\/(.+)$/);
        if (infoMatch) {
          infoCalls.push(call);
          if (mode !== 'supabase-info') {
            return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
          }
          const path = decodeURIComponent(infoMatch[1]);
          const obj = getObjectForPath(path);
          if (!obj?.blob) {
            return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
          }
          return new Response(JSON.stringify({
            id: obj.storageId || path,
            name: path,
            version: obj.storageVersion || `sv-${obj.blob.size}`,
            etag: obj.etag || `"etag-${obj.blob.size}"`,
            size: obj.blob.size,
            last_modified: obj.lastModified || '2026-07-01T00:00:00.000Z',
          }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const objMatch = urlStr.match(/\/object\/walkthrough-assets\/(.+)$/);
        const path = objMatch ? decodeURIComponent(objMatch[1]) : '';
        const obj = getObjectForPath(path);
        if (!obj?.blob) {
          return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
        }

        const headers = {
          'Content-Type': 'application/pdf',
          'Cache-Control': 'private, max-age=3600',
        };
        if (mode === 'http-etag') {
          headers.ETag = obj.etag || `"etag-${obj.blob.size}"`;
          headers['Last-Modified'] = obj.lastModified || 'Wed, 01 Jul 2026 00:00:00 GMT';
          headers['Content-Length'] = String(obj.blob.size);
        }

        if (method === 'HEAD') {
          headCalls.push(call);
          return new Response(null, { status: 200, headers });
        }

        pdfGetCalls.push(call);
        return new Response(obj.blob, { status: 200, headers });
      },
    },
  });

  const supabase = {
    auth: {
      onAuthStateChange: (cb) => {
        authListeners.push(cb);
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
    schema: () => ({
      from: (table) => makeQuery(() => getTables()[table] || []),
    }),
    storage: realClient.storage,
  };
  return {
    supabase,
    fetchCalls,
    pdfGetCalls,
    infoCalls,
    headCalls,
    emitAuth: (event, session) => {
      for (const cb of authListeners) cb(event, session);
    },
  };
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

test('speed-up #1: partial saved order still reads PDF (cache: no-store), counts unlisted pages, and Add walk reuses storage-verified bytes', async () => {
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
  const { supabase, pdfGetCalls, infoCalls } = makeSupabaseWithRealStorage({
    getTables: () => tables,
    getObjectForPath: () => ({ blob: threePageBlob, storageVersion: 'sv-1', etag: '"e1"' }),
  });

  const walk = await readWalk(supabase, 'w-partial-speedup');
  assert.equal(walk.floors[0].page_count, 3);
  assert.equal(summarizeWalkPreview(walk).pages, 2, 'preview must count visible page 1 + unlisted page 3');
  assert.equal(pdfGetCalls.length, 1);
  assert.equal(pdfGetCalls[0].cache, 'no-store');
  assert.equal(infoCalls.length, 2, 'cold download must read storage info before and after GET');
  assert.equal(infoCalls[0].cache, 'no-store');
  assert.equal(infoCalls[1].cache, 'no-store');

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

  assert.equal(pdfGetCalls.length, 1, 'Add walk must reuse preview bytes after storage info confirms unchanged');
  assert.equal(infoCalls.length, 3, 'Add walk must revalidate against live storage metadata');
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
    getObjectForPath: () => {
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

  const { supabase, pdfGetCalls, infoCalls } = makeSupabaseWithRealStorage({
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
    getObjectForPath: () => ({ blob: threePageBlob, storageVersion: 'sv-ord', etag: '"e-ord"' }),
  });

  // 1. Preview with full saved order + known page_count -> 0 requests.
  const orderedWalk = await readWalk(supabase, 'w-cache-count');
  assert.equal(pdfGetCalls.length, 0);
  assert.equal(summarizeWalkPreview(orderedWalk).pages, 2);

  // 2. Import downloads the PDF once and caches verified bytes (pageCount: null).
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
  assert.equal(pdfGetCalls.length, 1);
  assert.equal(pdfGetCalls[0].cache, 'no-store');

  // 3. Clear saved page_order and reopen preview without page_count metadata:
  //    revalidates via /object/info/, hits cache (0 new PDF GETs), and counts 3 pages.
  currentOrder = [];
  includeKnownPageCount = false;
  const reopenedWalk = await readWalk(supabase, 'w-cache-count');
  assert.equal(pdfGetCalls.length, 1, 'reopened preview must reuse cached bytes without re-downloading');
  assert.equal(infoCalls.length, 3);
  assert.equal(reopenedWalk.floors[0].page_count, 3);
  assert.equal(summarizeWalkPreview(reopenedWalk).pages, 3);
});

test('speed-up #4: file replaced during open preview (new id, new version, or new updated_at) is fetched fresh on Add walk', async () => {
  const threePageBlob = await makePdfBlob(3);
  const fourPageBlob = await makePdfBlob(4);

  let activeAssetId = ASSET_ID_1;
  let floorUpdatedAt = '2026-07-01T00:00:00Z';
  let assetRows = [
    { id: ASSET_ID_1, format: 'pdf', storage_path: 'w/plan.pdf', original_filename: 'plan.pdf', version: 1 },
  ];
  let currentObj = { blob: threePageBlob, storageVersion: 'sv-1', etag: '"e-1"' };

  const { supabase, pdfGetCalls } = makeSupabaseWithRealStorage({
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
    getObjectForPath: () => currentObj,
  });

  // Case A: new asset ID while preview is open (even on the same storage_path).
  const walkA = await readWalk(supabase, 'w-replace');
  assert.equal(summarizeWalkPreview(walkA).pages, 3);
  assert.equal(pdfGetCalls.length, 1);

  activeAssetId = ASSET_ID_2;
  assetRows = [
    { id: ASSET_ID_2, format: 'pdf', storage_path: 'w/plan.pdf', original_filename: 'plan.pdf', version: 2 },
  ];
  currentObj = { blob: fourPageBlob, storageVersion: 'sv-2', etag: '"e-2"' };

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
  assert.equal(pdfGetCalls.length, 2, 'new asset id must bypass cached preview bytes');
  assert.equal(pdfGetCalls[1].cache, 'no-store');
  assert.equal((await PDFDocument.load(new Uint8Array(await uploadedA.arrayBuffer()))).getPageCount(), 4);

  // Case B: same asset ID with incremented version while preview is open.
  clearWalkthruPdfCache(supabase);
  activeAssetId = ASSET_ID_1;
  floorUpdatedAt = '2026-07-01T00:00:00Z';
  assetRows = [
    { id: ASSET_ID_1, format: 'pdf', storage_path: 'w/plan.pdf', original_filename: 'plan.pdf', version: 1 },
  ];
  currentObj = { blob: threePageBlob, storageVersion: 'sv-3', etag: '"e-3"' };

  const walkB = await readWalk(supabase, 'w-replace');
  assert.equal(summarizeWalkPreview(walkB).pages, 3);
  assert.equal(pdfGetCalls.length, 3);

  assetRows = [
    { id: ASSET_ID_1, format: 'pdf', storage_path: 'w/plan.pdf', original_filename: 'plan.pdf', version: 2 },
  ];
  currentObj = { blob: fourPageBlob, storageVersion: 'sv-4', etag: '"e-4"' };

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
  assert.equal(pdfGetCalls.length, 4, 'same asset id with new version must fetch fresh');
  assert.equal(pdfGetCalls[3].cache, 'no-store');
  assert.equal((await PDFDocument.load(new Uint8Array(await uploadedB.arrayBuffer()))).getPageCount(), 4);

  // Case C: same asset ID and version, but floor.updated_at changed while preview is open.
  clearWalkthruPdfCache(supabase);
  assetRows = [
    { id: ASSET_ID_1, format: 'pdf', storage_path: 'w/plan.pdf', original_filename: 'plan.pdf', version: 2 },
  ];
  currentObj = { blob: threePageBlob, storageVersion: 'sv-5', etag: '"e-5"' };

  const walkC = await readWalk(supabase, 'w-replace');
  assert.equal(summarizeWalkPreview(walkC).pages, 3);
  assert.equal(pdfGetCalls.length, 5);

  floorUpdatedAt = '2026-07-01T00:05:00Z';
  currentObj = { blob: fourPageBlob, storageVersion: 'sv-6', etag: '"e-6"' };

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
  assert.equal(pdfGetCalls.length, 6, 'changed updated_at stamp must fetch fresh');
  assert.equal(pdfGetCalls[5].cache, 'no-store');
  assert.equal((await PDFDocument.load(new Uint8Array(await uploadedC.arrayBuffer()))).getPageCount(), 4);
});

test('speed-up #5 (PR 1936 FAIL #1): same-path overwrite with UNCHANGED asset id, version, and floor timestamp still previews and imports fresh 4 pages', async () => {
  const threePageBlob = await makePdfBlob(3);
  const fourPageBlob = await makePdfBlob(4);

  // Subcase A: Supabase Storage /object/info/ revalidation (cross-origin CORS, no ETag on GET).
  {
    const tables = {
      walkthroughs: [{ id: 'w-inplace-info', name: 'In-Place Overwrite', page_order: [] }],
      floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID_1, updated_at: '2026-07-01T00:00:00Z' }],
      nodes: [],
      notes: [],
      media_assets: [],
      audio_recordings: [],
      page_locations: [],
      floor_assets: [{ id: ASSET_ID_1, format: 'pdf', storage_path: 'w/same.pdf', original_filename: 'same.pdf', version: 1 }],
      node_types: [],
    };
    let currentObj = { blob: threePageBlob, storageVersion: 'sv-old', etag: '"etag-old"' };
    const { supabase, pdfGetCalls, infoCalls } = makeSupabaseWithRealStorage({
      mode: 'supabase-info',
      getTables: () => tables,
      getObjectForPath: () => currentObj,
    });

    // Open preview -> 3 pages cached.
    const openPreview = await readWalk(supabase, 'w-inplace-info');
    assert.equal(summarizeWalkPreview(openPreview).pages, 3);
    assert.equal(pdfGetCalls.length, 1);

    // Replace 3-page PDF with 4-page PDF at the EXACT SAME path while asset ID,
    // DB version, and floor updated_at stay completely unchanged.
    currentObj = { blob: fourPageBlob, storageVersion: 'sv-new', etag: '"etag-new"' };

    // Add walk with the open preview must detect stale storage stamp and import 4 pages.
    let importedFile = null;
    await sendWalkToProject({
      supabase,
      walk: openPreview,
      template: TEMPLATE,
      moduleId: 'mod-sec',
      categoryFor: {},
      addPdfToProject: async (file) => {
        importedFile = file;
        return { id: 'doc-inplace-1' };
      },
      pageSizes: async () => () => null,
      openDoc: stubOpenDoc(),
      newId: () => 'm-1',
    });
    assert.equal(pdfGetCalls.length, 2, 'Add walk must re-fetch when storage object changed in place');
    assert.equal(pdfGetCalls[1].cache, 'no-store');
    assert.equal((await PDFDocument.load(new Uint8Array(await importedFile.arrayBuffer()))).getPageCount(), 4);

    // Replace again with 3-page PDF, then switch walks & back (readWalk) -> must preview 3 pages.
    currentObj = { blob: threePageBlob, storageVersion: 'sv-third', etag: '"etag-third"' };
    const switchedBack = await readWalk(supabase, 'w-inplace-info');
    assert.equal(summarizeWalkPreview(switchedBack).pages, 3);
    assert.equal(pdfGetCalls.length, 3, 'switching walks and back must revalidate against storage and see replacement');
    assert.ok(infoCalls.length >= 3);
  }

  // Subcase B: HTTP ETag + HEAD fallback (server without /object/info/).
  {
    const tables = {
      walkthroughs: [{ id: 'w-inplace-head', name: 'In-Place Head', page_order: [] }],
      floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID_1, updated_at: '2026-07-01T00:00:00Z' }],
      nodes: [],
      notes: [],
      media_assets: [],
      audio_recordings: [],
      page_locations: [],
      floor_assets: [{ id: ASSET_ID_1, format: 'pdf', storage_path: 'w/head.pdf', original_filename: 'head.pdf', version: 1 }],
      node_types: [],
    };
    let currentObj = { blob: threePageBlob, etag: '"head-v1"', lastModified: 'Wed, 01 Jul 2026 00:00:00 GMT' };
    const { supabase, pdfGetCalls, headCalls } = makeSupabaseWithRealStorage({
      mode: 'http-etag',
      getTables: () => tables,
      getObjectForPath: () => currentObj,
    });

    const preview1 = await readWalk(supabase, 'w-inplace-head');
    assert.equal(summarizeWalkPreview(preview1).pages, 3);
    assert.equal(pdfGetCalls.length, 1);
    assert.equal(headCalls.length, 0);

    // Unchanged -> reselecting / reopening uses HEAD (0 PDF GETs).
    const preview2 = await readWalk(supabase, 'w-inplace-head');
    assert.equal(summarizeWalkPreview(preview2).pages, 3);
    assert.equal(pdfGetCalls.length, 1, 'unchanged file revalidated via HEAD must make 0 PDF GETs');
    assert.equal(headCalls.length, 1);
    assert.equal(headCalls[0].cache, 'no-store');

    // Overwrite in place at same path with unchanged DB metadata -> HEAD sees new ETag -> fetches 4 pages.
    currentObj = { blob: fourPageBlob, etag: '"head-v2"', lastModified: 'Wed, 01 Jul 2026 00:00:05 GMT' };
    let importedHead = null;
    await sendWalkToProject({
      supabase,
      walk: preview2,
      template: TEMPLATE,
      moduleId: 'mod-sec',
      categoryFor: {},
      addPdfToProject: async (file) => {
        importedHead = file;
        return { id: 'doc-head' };
      },
      pageSizes: async () => () => null,
      openDoc: stubOpenDoc(),
      newId: () => 'm-head',
    });
    assert.equal(pdfGetCalls.length, 2, 'HEAD mismatch must trigger fresh GET on Add walk');
    assert.equal((await PDFDocument.load(new Uint8Array(await importedHead.arrayBuffer()))).getPageCount(), 4);
  }

  // Subcase C: Server with no /object/info/ and no HTTP validators fails closed (never caches stale).
  {
    const tables = {
      walkthroughs: [{ id: 'w-no-val', name: 'No Validators', page_order: [] }],
      floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID_1, updated_at: '2026-07-01T00:00:00Z' }],
      nodes: [],
      notes: [],
      media_assets: [],
      audio_recordings: [],
      page_locations: [],
      floor_assets: [{ id: ASSET_ID_1, format: 'pdf', storage_path: 'w/noval.pdf', original_filename: 'noval.pdf', version: 1 }],
      node_types: [],
    };
    let currentObj = { blob: threePageBlob };
    const { supabase, pdfGetCalls } = makeSupabaseWithRealStorage({
      mode: 'no-validators',
      getTables: () => tables,
      getObjectForPath: () => currentObj,
    });

    const preview = await readWalk(supabase, 'w-no-val');
    assert.equal(summarizeWalkPreview(preview).pages, 3);
    assert.equal(pdfGetCalls.length, 1);

    currentObj = { blob: fourPageBlob };
    let imported = null;
    await sendWalkToProject({
      supabase,
      walk: preview,
      template: TEMPLATE,
      moduleId: 'mod-sec',
      categoryFor: {},
      addPdfToProject: async (file) => {
        imported = file;
        return { id: 'doc-noval' };
      },
      pageSizes: async () => () => null,
      openDoc: stubOpenDoc(),
      newId: () => 'm-noval',
    });
    assert.equal(pdfGetCalls.length, 2, 'without storage validators, Add walk must fail closed and fetch fresh');
    assert.equal((await PDFDocument.load(new Uint8Array(await imported.arrayBuffer()))).getPageCount(), 4);
  }
});

test('speed-up #6 (PR 1936 FAIL #2): second open after closing dialog reuses verified cache across 6 PDFs (0 PDF GETs), clears on sign-out, and preserves offline error', async () => {
  const blobs = await Promise.all([1, 2, 3, 2, 1, 3].map((n) => makePdfBlob(n)));
  const floors = blobs.map((_, i) => ({
    id: `f0000000-0000-4000-8000-00000000000${i + 1}`,
    name: `Floor ${i + 1}`,
    level_index: i,
    active_asset_id: `a0000000-0000-4000-8000-00000000000${i + 1}`,
    updated_at: '2026-07-01T00:00:00Z',
  }));
  const floorAssets = blobs.map((_, i) => ({
    id: `a0000000-0000-4000-8000-00000000000${i + 1}`,
    format: 'pdf',
    storage_path: `w/six-${i + 1}.pdf`,
    original_filename: `six-${i + 1}.pdf`,
    version: 1,
  }));
  const objectsByPath = Object.fromEntries(
    blobs.map((blob, i) => [`w/six-${i + 1}.pdf`, { blob, storageVersion: `sv-${i + 1}`, etag: `"e-${i + 1}"` }]),
  );
  const tables = {
    walkthroughs: [{ id: 'w-six', name: 'Six Drawing Walk', page_order: [] }],
    floors,
    nodes: [],
    notes: [],
    media_assets: [],
    audio_recordings: [],
    page_locations: [],
    floor_assets: floorAssets,
    node_types: [],
  };

  let offline = false;
  const { supabase, pdfGetCalls, infoCalls, emitAuth } = makeSupabaseWithRealStorage({
    mode: 'supabase-info',
    getTables: () => tables,
    getObjectForPath: (path) => objectsByPath[path] || null,
    onFetch: () => (offline ? Promise.reject(new TypeError('Failed to fetch')) : null),
  });

  // First open: downloads all 6 PDFs once and verifies page total (1+2+3+2+1+3 = 12).
  const firstOpen = await readWalk(supabase, 'w-six');
  assert.equal(summarizeWalkPreview(firstOpen).drawings, 6);
  assert.equal(summarizeWalkPreview(firstOpen).pages, 12);
  assert.equal(pdfGetCalls.length, 6);
  assert.equal(infoCalls.length, 12, 'cold open checks storage metadata before and after each PDF GET');

  // Confirm WalkthruHandoffDialog no longer clears the cache on dialog close.
  const dialogSrc = readFileSync(new URL('../src/home/WalkthruHandoffDialog.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(dialogSrc, /clearWalkthruPdfCache/);

  // Second open (reopening the dialog and picking the same walk):
  // revalidates all 6 via tiny /object/info/ requests with ZERO PDF GETs.
  const secondOpen = await readWalk(supabase, 'w-six');
  assert.equal(summarizeWalkPreview(secondOpen).drawings, 6);
  assert.equal(summarizeWalkPreview(secondOpen).pages, 12);
  assert.equal(pdfGetCalls.length, 6, 'second open must make zero PDF GETs for unchanged drawings');
  assert.equal(infoCalls.length, 18);

  // Add walk: also revalidates via /object/info/ with ZERO PDF GETs.
  const importedCounts = [];
  let docSeq = 0;
  await sendWalkToProject({
    supabase,
    walk: secondOpen,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async (file) => {
      const pdf = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()));
      importedCounts.push(pdf.getPageCount());
      return { id: `doc-six-${++docSeq}` };
    },
    pageSizes: async () => () => null,
    openDoc: stubOpenDoc(),
    newId: () => 'm-six',
  });
  assert.deepEqual(importedCounts, [1, 2, 3, 2, 1, 3]);
  assert.equal(pdfGetCalls.length, 6, 'Add walk after verified cache hit must make zero PDF GETs');
  assert.equal(infoCalls.length, 24);

  // Offline during Add walk: revalidation fails -> must NOT serve cached bytes; fails with download error.
  offline = true;
  await assert.rejects(
    () => sendWalkToProject({
      supabase,
      walk: secondOpen,
      template: TEMPLATE,
      moduleId: 'mod-sec',
      categoryFor: {},
      addPdfToProject: async () => ({ id: 'doc-offline' }),
      pageSizes: async () => () => null,
      openDoc: stubOpenDoc(),
      newId: () => 'm-off',
    }),
    /Could not download/,
  );
  offline = false;

  // Sign-out clears the session cache immediately so next sign-in fetches fresh.
  emitAuth('SIGNED_OUT', null);
  await readWalk(supabase, 'w-six');
  assert.equal(pdfGetCalls.length, 12, 'SIGNED_OUT must clear cached bytes so next open downloads fresh');
});

test('speed-up #7: storage failure falls back to estimate without poisoning cache, and cache stays bounded', async () => {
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
  const { supabase, pdfGetCalls } = makeSupabaseWithRealStorage({
    getTables: () => tables,
    getObjectForPath: () => ({ blob: threePageBlob, storageVersion: 'sv-fb', etag: '"e-fb"' }),
    onFetch: () => (failStorage ? new Response('Service Unavailable', { status: 503 }) : null),
  });

  // 503 falls back cleanly to 1-page estimate and does not cache the failure.
  const fallbackWalk = await readWalk(supabase, 'w-fallback');
  assert.equal(fallbackWalk.floors[0].page_count, undefined);
  assert.equal(summarizeWalkPreview(fallbackWalk).pages, 1);
  assert.equal(pdfGetCalls.length, 0);

  // Once storage recovers, reading again downloads and counts all 3 pages.
  failStorage = false;
  const recoveredWalk = await readWalk(supabase, 'w-fallback');
  assert.equal(recoveredWalk.floors[0].page_count, 3);
  assert.equal(summarizeWalkPreview(recoveredWalk).pages, 3);
  assert.equal(pdfGetCalls.length, 1);

  // Unversioned assets never produce a DB cache key.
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

async function makeSameLengthPdfPair() {
  const raw3 = new Uint8Array(await (await makePdfBlob(3)).arrayBuffer());
  const raw4 = new Uint8Array(await (await makePdfBlob(4)).arrayBuffer());
  const targetSize = Math.max(raw3.byteLength, raw4.byteLength) + 64;
  const padTo = (src) => {
    const out = new Uint8Array(targetSize);
    out.set(src, 0);
    out[src.byteLength] = 10; // \n
    out[src.byteLength + 1] = 37; // %
    out.fill(65, src.byteLength + 2);
    return new Blob([out], { type: 'application/pdf' });
  };
  const oldThreePage = padTo(raw3);
  const newFourPage = padTo(raw4);
  assert.equal(oldThreePage.size, newFourPage.size, 'fixture must use identical byte length for both PDFs');
  return { oldThreePage, newFourPage };
}

test('speed-up #8 (concurrent overwrite race): same byte length with no readable ETag never pairs old bytes with new metadata', async () => {
  const { oldThreePage, newFourPage } = await makeSameLengthPdfPair();
  const tables = {
    walkthroughs: [{ id: 'w-race', name: 'Concurrent Overwrite Walk', page_order: [] }],
    floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID_1, updated_at: '2026-07-01T00:00:00Z' }],
    nodes: [],
    notes: [],
    media_assets: [],
    audio_recordings: [],
    page_locations: [],
    floor_assets: [{ id: ASSET_ID_1, format: 'pdf', storage_path: 'w/race.pdf', original_filename: 'race.pdf', version: 1 }],
    node_types: [],
  };

  // Scenario A: race during initial preview readWalk.
  // 1. before-GET /object/info/ sees v1 (3-page).
  // 2. First GET returns old 3-page PDF (no ETag), and right after it serves
  //    those bytes the 4-page replacement of identical byte length lands (v2).
  // 3. after-GET /object/info/ sees v2 -> detects change -> refetches fresh
  //    4-page PDF -> does NOT cache that copy.
  {
    let currentObj = {
      blob: oldThreePage,
      storageVersion: 'sv-v1',
      etag: '"etag-v1"',
      lastModified: '2026-07-01T00:00:00.000Z',
    };
    let raceTriggered = false;
    const { supabase, pdfGetCalls, infoCalls } = makeSupabaseWithRealStorage({
      mode: 'supabase-info',
      getTables: () => tables,
      getObjectForPath: () => currentObj,
      onFetch: (call) => {
        if (!raceTriggered && call.method === 'GET' && /\/object\/walkthrough-assets\/w\/race\.pdf$/.test(call.url)) {
          raceTriggered = true;
          const served = currentObj.blob;
          // Land the same-length 4-page replacement before the post-GET metadata check runs.
          currentObj = {
            blob: newFourPage,
            storageVersion: 'sv-v2',
            etag: '"etag-v2"',
            lastModified: '2026-07-01T00:00:01.000Z',
          };
          pdfGetCalls.push(call);
          return new Response(served, {
            status: 200,
            headers: {
              'Content-Type': 'application/pdf',
              'Cache-Control': 'private, max-age=3600',
            },
          });
        }
        return null;
      },
    });

    const walk = await readWalk(supabase, 'w-race');
    assert.equal(infoCalls.length, 2, 'must read storage metadata before and after the GET');
    assert.equal(pdfGetCalls.length, 2, 'detected concurrent overwrite must refetch fresh PDF bytes');
    assert.equal(pdfGetCalls[1].cache, 'no-store');
    assert.equal(summarizeWalkPreview(walk).pages, 4, 'preview must reflect refetched 4-page replacement');
    assert.equal(getClientPdfCache(supabase).size, 0, 'raced download copy must NOT be cached');

    // Reselecting the walk must show 4 pages (fresh read, then safely cached).
    const reselected = await readWalk(supabase, 'w-race');
    assert.equal(summarizeWalkPreview(reselected).pages, 4);
    assert.equal(pdfGetCalls.length, 3);
    assert.equal(getClientPdfCache(supabase).size, 1);

    // Add walk imports the 4-page replacement.
    let importedFile = null;
    await sendWalkToProject({
      supabase,
      walk: reselected,
      template: TEMPLATE,
      moduleId: 'mod-sec',
      categoryFor: {},
      addPdfToProject: async (file) => {
        importedFile = file;
        return { id: 'doc-race-a' };
      },
      pageSizes: async () => () => null,
      openDoc: stubOpenDoc(),
      newId: () => 'm-race-a',
    });
    assert.equal((await PDFDocument.load(new Uint8Array(await importedFile.arrayBuffer()))).getPageCount(), 4);
  }

  // Scenario B: race during sendWalkToProject itself (cold import).
  {
    let currentObj = {
      blob: oldThreePage,
      storageVersion: 'sv-b1',
      etag: '"etag-b1"',
      lastModified: '2026-07-01T00:00:00.000Z',
    };
    let raceTriggered = false;
    const { supabase, pdfGetCalls, infoCalls } = makeSupabaseWithRealStorage({
      mode: 'supabase-info',
      getTables: () => tables,
      getObjectForPath: () => currentObj,
      onFetch: (call) => {
        if (!raceTriggered && call.method === 'GET' && /\/object\/walkthrough-assets\/w\/race\.pdf$/.test(call.url)) {
          raceTriggered = true;
          const served = currentObj.blob;
          currentObj = {
            blob: newFourPage,
            storageVersion: 'sv-b2',
            etag: '"etag-b2"',
            lastModified: '2026-07-01T00:00:01.000Z',
          };
          pdfGetCalls.push(call);
          return new Response(served, {
            status: 200,
            headers: {
              'Content-Type': 'application/pdf',
              'Cache-Control': 'private, max-age=3600',
            },
          });
        }
        return null;
      },
    });

    const walkWithoutCache = {
      walk: tables.walkthroughs[0],
      pageOrder: [],
      nodeTypes: [],
      notes: [],
      mediaAssets: [],
      audioRecordings: [],
      pageLocations: [],
      floors: [{ ...tables.floors[0], asset: tables.floor_assets[0], nodes: [], pageLocations: [] }],
    };
    let importedFile = null;
    await sendWalkToProject({
      supabase,
      walk: walkWithoutCache,
      template: TEMPLATE,
      moduleId: 'mod-sec',
      categoryFor: {},
      addPdfToProject: async (file) => {
        importedFile = file;
        return { id: 'doc-race-b' };
      },
      pageSizes: async () => () => null,
      openDoc: stubOpenDoc(),
      newId: () => 'm-race-b',
    });
    assert.equal(infoCalls.length, 2, 'cold import must bracket GET with before/after metadata reads');
    assert.equal(pdfGetCalls.length, 2, 'concurrent overwrite during import must refetch fresh bytes');
    assert.equal((await PDFDocument.load(new Uint8Array(await importedFile.arrayBuffer()))).getPageCount(), 4);
    assert.equal(getClientPdfCache(supabase).size, 0, 'raced import copy must NOT be cached');
  }
});
