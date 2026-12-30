// Regression tests for Walkthru hidden-page handoff bugs (#1906, #1907).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  SUITE_PAGE_LOCATIONS_META_KEY,
  buildPageLocationsMeta,
  summarizeWalkPreview,
} from '../src/suite/walkthruHandoff.js';
import {
  applyWalkFloorPageOrder,
  readWalk,
  sendWalkToProject,
} from '../src/suite/walkthruHandoffRun.js';

async function makeThreePagePdfBlob() {
  const doc = await PDFDocument.create();
  // Distinct page widths make it easy to verify which source pages survived.
  doc.addPage([600, 800]); // source page 1 (index 0)
  doc.addPage([700, 800]); // source page 2 (index 1)
  doc.addPage([800, 800]); // source page 3 (index 2)
  const bytes = await doc.save();
  return new Blob([bytes], { type: 'application/pdf' });
}

const FLOOR_ID = '11111111-1111-4111-8111-111111111111';
const ASSET_ID = '22222222-2222-4222-8222-222222222222';

const TEMPLATE = {
  id: 'tpl-1',
  entities: [{ id: 'ent-1', name: 'Existing', color: '#22c55e' }],
  modules: [
    {
      id: 'mod-sec',
      name: 'Security',
      categories: [
        { id: 'cat-cam', name: 'Camera', libraryEntryId: 'lib-cam', checklist: [] },
      ],
    },
  ],
};

test('#1906: hiding source page 2 drops its page location so it cannot collide with shifted source page 3', async () => {
  const srcBlob = await makeThreePagePdfBlob();
  const pageOrder = [
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 0 },
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 1, hidden: true },
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 2 },
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 1_000_003, sourcePageIndex: 0, blank: true },
  ];

  // Put source page 3 first and hidden page 2 second so any unmapped-index collision
  // would overwrite page 2's metadata with the hidden page's location.
  const pageLocations = [
    { floor_id: FLOOR_ID, page_index: 2, building: 'South Tower', wing: 'West', floor_label: 'Floor 3' },
    { floor_id: FLOOR_ID, page_index: 1, building: 'Hidden Annex', wing: 'North', floor_label: 'Floor 2' },
    { floor_id: FLOOR_ID, page_index: 0, building: 'Main Hall', wing: 'East', floor_label: 'Floor 1' },
  ];

  const nodes = [
    {
      id: 'n-hidden',
      floor_id: FLOOR_ID,
      page_index: 1,
      x_pct: 0.2,
      y_pct: 0.2,
      node_type_id: 'nt-cam',
      title: 'Hidden Cam',
      suite_device_id: 's-hidden',
    },
    {
      id: 'n-page3',
      floor_id: FLOOR_ID,
      page_index: 2,
      x_pct: 0.5,
      y_pct: 0.5,
      node_type_id: 'nt-cam',
      title: 'Page 3 Cam',
      suite_device_id: 's-page3',
    },
  ];

  const prepared = await applyWalkFloorPageOrder({
    blob: srcBlob,
    floorId: FLOOR_ID,
    assetId: ASSET_ID,
    pageOrder,
    nodes,
    pageLocations,
  });

  const outPdf = await PDFDocument.load(new Uint8Array(await prepared.blob.arrayBuffer()));
  assert.equal(outPdf.getPageCount(), 3);
  assert.equal(Math.round(outPdf.getPage(0).getSize().width), 600);
  assert.equal(Math.round(outPdf.getPage(1).getSize().width), 800);
  assert.equal(Math.round(outPdf.getPage(2).getSize().width), 600);

  // Hidden page 2's location must be dropped; source page 3 becomes 0-based index 1.
  assert.deepEqual(buildPageLocationsMeta(prepared.pageLocations), {
    1: { building: 'Main Hall', wing: 'East', floor: 'Floor 1' },
    2: { building: 'South Tower', wing: 'West', floor: 'Floor 3' },
  });

  // Hidden page's node must not shift onto imported page 2 (source page 3).
  assert.equal(prepared.nodes.find((n) => n.id === 'n-hidden').page_index, null);
  assert.equal(prepared.nodes.find((n) => n.id === 'n-page3').page_index, 1);

  // Also verify when source page 3 has NO location of its own: hidden page 2 still stays off page 2.
  const onlyHiddenLoc = await applyWalkFloorPageOrder({
    blob: srcBlob,
    floorId: FLOOR_ID,
    assetId: ASSET_ID,
    pageOrder,
    pageLocations: [
      { floor_id: FLOOR_ID, page_index: 1, building: 'Hidden Annex', wing: 'North', floor_label: 'Floor 2' },
    ],
  });
  assert.deepEqual(onlyHiddenLoc.pageLocations, []);
  assert.deepEqual(buildPageLocationsMeta(onlyHiddenLoc.pageLocations), {});

  // End-to-end through sendWalkToProject + summarizeWalkPreview.
  const walk = {
    walk: { id: 'w-1906', name: 'Hidden Loc Walk', page_order: pageOrder },
    pageOrder,
    nodeTypes: [{ id: 'nt-cam', name: 'Camera', library_entry_id: 'lib-cam' }],
    pageLocations,
    floors: [
      {
        id: FLOOR_ID,
        name: 'Floor 1',
        active_asset_id: ASSET_ID,
        asset: { id: ASSET_ID, format: 'pdf', storage_path: 'w/plan.pdf' },
        nodes,
        pageLocations,
      },
    ],
  };

  const preview = summarizeWalkPreview(walk);
  assert.equal(preview.pages, 3);
  assert.ok(!preview.places.some((p) => p.includes('Hidden Annex')), 'hidden page location must stay out of preview places');
  assert.ok(preview.places.some((p) => p.includes('South Tower')));

  const meta = {};
  let storedMarkers = {};
  let seq = 0;
  await sendWalkToProject({
    supabase: {},
    walk,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: { 'nt-cam': 'cat-cam' },
    addPdfToProject: async () => ({ id: 'doc-1906' }),
    pageSizes: async (blob) => {
      const pdf = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()));
      return (pageNumber) => {
        if (pageNumber < 1 || pageNumber > pdf.getPageCount()) return null;
        const size = pdf.getPage(pageNumber - 1).getSize();
        return { width: size.width, height: size.height, rotation: 0 };
      };
    },
    openDoc: async () => ({
      getSurveyMarkers: () => ({ ...storedMarkers }),
      applySurveyMarkers: (m) => { storedMarkers = { ...m }; },
      getMeta: (k) => meta[k],
      setMeta: (k, v) => { meta[k] = v; },
      drain: async () => {},
      flushSnapshot: async () => {},
      destroy: async () => {},
    }),
    download: async () => ({ data: srcBlob, error: null }),
    newId: () => `m-${++seq}`,
  });

  assert.deepEqual(meta[SUITE_PAGE_LOCATIONS_META_KEY], {
    1: { building: 'Main Hall', wing: 'East', floor: 'Floor 1' },
    2: { building: 'South Tower', wing: 'West', floor: 'Floor 3' },
  });
  const markerList = Object.values(storedMarkers);
  const page3Marker = markerList.find((m) => m.suiteId === 's-page3');
  const hiddenMarker = markerList.find((m) => m.suiteId === 's-hidden');
  assert.equal(page3Marker.pageNumber, 2);
  assert.equal(page3Marker.building, 'South Tower');
  assert.equal(page3Marker.wing, 'West');
  assert.equal(page3Marker.floor, 'Floor 3');
  assert.equal(hiddenMarker.pageNumber, null);
  assert.equal(hiddenMarker.bounds, null);
});

test('#1906 (device + place on hidden page + blank page): neither device nor place from hidden page 1 moves onto the blank page', async () => {
  // 2-page source PDF: page 0 (612x792) and page 1 (792x612, hidden), plus 1 visible blank page.
  const srcDoc = await PDFDocument.create();
  srcDoc.addPage([612, 792]);
  srcDoc.addPage([792, 612]);
  const srcBlob = new Blob([await srcDoc.save()], { type: 'application/pdf' });

  const pageOrder = [
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 0 },
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 1, hidden: true },
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 1_000_002, sourcePageIndex: 0, blank: true },
  ];
  const pageLocations = [
    { floor_id: FLOOR_ID, page_index: 1, building: 'North Hall' },
    { floor_id: FLOOR_ID, page_index: 1_000_002, building: 'Blank Sheet Area' },
  ];
  const nodes = [
    {
      id: 'dev-hidden',
      floor_id: FLOOR_ID,
      page_index: 1,
      x_pct: 0.4,
      y_pct: 0.4,
      node_type_id: 'nt-cam',
      title: 'Hidden Cam',
      suite_device_id: 's-hidden-dev',
    },
    {
      id: 'dev-blank',
      floor_id: FLOOR_ID,
      page_index: 1_000_002,
      x_pct: 0.6,
      y_pct: 0.6,
      node_type_id: 'nt-cam',
      title: 'Blank Page Cam',
      suite_device_id: 's-blank-dev',
    },
  ];

  const prepared = await applyWalkFloorPageOrder({
    blob: srcBlob,
    floorId: FLOOR_ID,
    assetId: ASSET_ID,
    pageOrder,
    nodes,
    pageLocations,
  });

  const outPdf = await PDFDocument.load(new Uint8Array(await prepared.blob.arrayBuffer()));
  assert.equal(outPdf.getPageCount(), 2);

  // Hidden page 1's "North Hall" must be dropped and must not land on blank page (index 1).
  assert.deepEqual(buildPageLocationsMeta(prepared.pageLocations), {
    2: { building: 'Blank Sheet Area' },
  });

  // Hidden page 1's device must not stay at index 1 (which is now the blank page).
  assert.equal(prepared.nodes.find((n) => n.id === 'dev-hidden').page_index, null);
  assert.equal(prepared.nodes.find((n) => n.id === 'dev-blank').page_index, 1);

  // Verify end-to-end in sendWalkToProject: hidden device stays unplaced (not on page 2),
  // blank-page device lands on page 2 with Blank Sheet Area, and North Hall stays off doc meta.
  const walk = {
    walk: { id: 'w-1906-dev', name: 'Hidden Device Walk', page_order: pageOrder },
    pageOrder,
    nodeTypes: [{ id: 'nt-cam', name: 'Camera', library_entry_id: 'lib-cam' }],
    pageLocations,
    floors: [
      {
        id: FLOOR_ID,
        name: 'Floor 1',
        active_asset_id: ASSET_ID,
        asset: { id: ASSET_ID, format: 'pdf', storage_path: 'w/plan.pdf' },
        nodes,
        pageLocations,
      },
    ],
  };

  const meta = {};
  let storedMarkers = {};
  let seq = 0;
  const result = await sendWalkToProject({
    supabase: {},
    walk,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: { 'nt-cam': 'cat-cam' },
    addPdfToProject: async () => ({ id: 'doc-1906-dev' }),
    pageSizes: async (blob) => {
      const pdf = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()));
      return (pageNumber) => {
        if (pageNumber < 1 || pageNumber > pdf.getPageCount()) return null;
        const size = pdf.getPage(pageNumber - 1).getSize();
        return { width: size.width, height: size.height, rotation: 0 };
      };
    },
    openDoc: async () => ({
      getSurveyMarkers: () => ({ ...storedMarkers }),
      applySurveyMarkers: (m) => { storedMarkers = { ...m }; },
      getMeta: (k) => meta[k],
      setMeta: (k, v) => { meta[k] = v; },
      drain: async () => {},
      flushSnapshot: async () => {},
      destroy: async () => {},
    }),
    download: async () => ({ data: srcBlob, error: null }),
    newId: () => `m-${++seq}`,
  });

  assert.equal(result.added, 2);
  assert.equal(result.unplaced, 1);
  assert.deepEqual(meta[SUITE_PAGE_LOCATIONS_META_KEY], {
    2: { building: 'Blank Sheet Area' },
  });
  const markers = Object.values(storedMarkers);
  const hiddenDev = markers.find((m) => m.suiteId === 's-hidden-dev');
  const blankDev = markers.find((m) => m.suiteId === 's-blank-dev');
  assert.equal(hiddenDev.pageNumber, null);
  assert.equal(hiddenDev.bounds, null);
  assert.equal(hiddenDev.building, null);
  assert.equal(blankDev.pageNumber, 2);
  assert.equal(blankDev.building, 'Blank Sheet Area');
});

test('#1907: hiding a source page without adding blank pages matches preview count and imported PDF page count', async () => {
  const srcBlob = await makeThreePagePdfBlob();

  for (const [hiddenIndex, expectedWidths] of [
    [0, [700, 800]],
    [1, [600, 800]],
    [2, [600, 700]],
  ]) {
    const pageOrder = [0, 1, 2].map((pageIndex) => ({
      floorId: FLOOR_ID,
      assetId: ASSET_ID,
      pageIndex,
      ...(pageIndex === hiddenIndex ? { hidden: true } : {}),
    }));

    const walk = {
      walk: { id: `w-1907-${hiddenIndex}`, name: 'Hidden Page Only', page_order: pageOrder },
      pageOrder,
      nodeTypes: [],
      pageLocations: [
        { floor_id: FLOOR_ID, page_index: 2, building: 'Tower C', floor_label: 'L3' },
      ],
      floors: [
        {
          id: FLOOR_ID,
          name: 'Floor 1',
          page_count: 3,
          active_asset_id: ASSET_ID,
          asset: { id: ASSET_ID, format: 'pdf', storage_path: 'w/plan.pdf' },
          nodes: [
            { id: 'n-last', floor_id: FLOOR_ID, page_index: 2, x_pct: 0.5, y_pct: 0.5, node_type_id: null, title: 'Note' },
          ],
        },
      ],
    };

    const preview = summarizeWalkPreview(walk);
    assert.equal(preview.pages, 2, `preview should count 2 visible pages when index ${hiddenIndex} is hidden`);

    let uploadedBlob = null;
    await sendWalkToProject({
      supabase: {},
      walk,
      template: TEMPLATE,
      moduleId: 'mod-sec',
      categoryFor: {},
      addPdfToProject: async (file) => {
        uploadedBlob = file;
        return { id: `doc-${hiddenIndex}` };
      },
      pageSizes: async (blob) => {
        const pdf = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()));
        return (pageNumber) => {
          if (pageNumber < 1 || pageNumber > pdf.getPageCount()) return null;
          const size = pdf.getPage(pageNumber - 1).getSize();
          return { width: size.width, height: size.height, rotation: 0 };
        };
      },
      openDoc: async () => ({
        getSurveyMarkers: () => ({}),
        applySurveyMarkers: () => {},
        getMeta: () => null,
        setMeta: () => {},
        drain: async () => {},
        flushSnapshot: async () => {},
        destroy: async () => {},
      }),
      download: async () => ({ data: srcBlob, error: null }),
      newId: () => 'm-1',
    });

    const importedPdf = await PDFDocument.load(new Uint8Array(await uploadedBlob.arrayBuffer()));
    assert.equal(
      importedPdf.getPageCount(),
      preview.pages,
      `imported PDF page count must match preview when source index ${hiddenIndex} is hidden`,
    );
    assert.deepEqual(
      Array.from({ length: importedPdf.getPageCount() }, (_, i) => Math.round(importedPdf.getPage(i).getSize().width)),
      expectedWidths,
    );
  }

  // Identity page_order (all source pages visible, no blanks/rotations/reorders)
  // still returns the source blob unchanged so upload deduplication works.
  const identityOrder = [0, 1, 2].map((pageIndex) => ({ floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex }));
  const unchanged = await applyWalkFloorPageOrder({
    blob: srcBlob,
    floorId: FLOOR_ID,
    assetId: ASSET_ID,
    pageOrder: identityOrder,
  });
  assert.equal(unchanged.blob, srcBlob);
});

test('#1907 (two drawings): hidden page on drawing 1 + metadata-free 3-page drawing 2 previews as 2 drawings · 5 pages matching import', async () => {
  const FLOOR_ID_2 = '33333333-3333-4333-8333-333333333333';
  const ASSET_ID_2 = '44444444-4444-4444-8444-444444444444';
  const pdf1 = await makeThreePagePdfBlob();
  const pdf2 = await makeThreePagePdfBlob();

  const pageOrder = [
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 0 },
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 1, hidden: true },
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 2 },
  ];

  const tables = {
    walkthroughs: [{ id: 'w-two-drawings', name: 'Two Drawings Walk', page_order: pageOrder }],
    floors: [
      { id: FLOOR_ID, name: 'Building A', level_index: 0, active_asset_id: ASSET_ID },
      { id: FLOOR_ID_2, name: 'Building B', level_index: 1, active_asset_id: ASSET_ID_2 },
    ],
    nodes: [],
    notes: [],
    media_assets: [],
    audio_recordings: [],
    page_locations: [],
    floor_assets: [
      { id: ASSET_ID, format: 'pdf', storage_path: 'w/drawing-1.pdf', original_filename: 'drawing-1.pdf' },
      { id: ASSET_ID_2, format: 'pdf', storage_path: 'w/drawing-2.pdf', original_filename: 'drawing-2.pdf' },
    ],
    node_types: [],
  };
  const storageFiles = {
    'w/drawing-1.pdf': pdf1,
    'w/drawing-2.pdf': pdf2,
  };
  const makeQuery = (table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      in: () => chain,
      order: () => chain,
      range: () => chain,
      limit: () => chain,
      then: (resolve) => resolve({ data: tables[table] || [], error: null }),
    };
    return chain;
  };
  const downloadedPaths = [];
  const supabase = {
    schema: () => ({ from: (t) => makeQuery(t) }),
    storage: {
      from: () => ({
        download: async (path) => {
          downloadedPaths.push(path);
          return { data: storageFiles[path] || null, error: storageFiles[path] ? null : { message: 'not found' } };
        },
      }),
    },
  };

  const walk = await readWalk(supabase, 'w-two-drawings');
  assert.equal(walk.floors[0].page_count, 3);
  assert.equal(walk.floors[1].page_count, 3);

  const preview = summarizeWalkPreview(walk);
  assert.equal(preview.drawings, 2);
  assert.equal(preview.pages, 5, 'preview must count 2 visible pages on drawing 1 + 3 real PDF pages on drawing 2');

  const importedFiles = [];
  let docSeq = 0;
  await sendWalkToProject({
    supabase,
    walk,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async (file) => {
      importedFiles.push(file);
      return { id: `doc-${++docSeq}` };
    },
    pageSizes: async () => () => null,
    openDoc: async () => ({
      getSurveyMarkers: () => ({}),
      applySurveyMarkers: () => {},
      getMeta: () => null,
      setMeta: () => {},
      drain: async () => {},
      flushSnapshot: async () => {},
      destroy: async () => {},
    }),
    newId: () => 'm-1',
  });

  assert.equal(importedFiles.length, 2);
  const importedCounts = [];
  for (const file of importedFiles) {
    const pdf = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()));
    importedCounts.push(pdf.getPageCount());
  }
  assert.deepEqual(importedCounts, [2, 3]);
  assert.equal(importedCounts.reduce((a, b) => a + b, 0), preview.pages);
});

test('#1907 (partial saved order): 3-page PDF with page 1 listed, page 2 hidden, page 3 unlisted previews as 2 pages matching import', async () => {
  const srcBlob = await makeThreePagePdfBlob();
  const partialOrder = [
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 0 },
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 1, hidden: true },
  ];
  const tables = {
    walkthroughs: [{ id: 'w-partial', name: 'Partial Order Walk', page_order: partialOrder }],
    floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID }],
    nodes: [],
    notes: [],
    media_assets: [],
    audio_recordings: [],
    page_locations: [],
    floor_assets: [{ id: ASSET_ID, format: 'pdf', storage_path: 'w/partial.pdf', original_filename: 'partial.pdf' }],
    node_types: [],
  };
  const makeQuery = (table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      in: () => chain,
      order: () => chain,
      range: () => chain,
      limit: () => chain,
      then: (resolve) => resolve({ data: tables[table] || [], error: null }),
    };
    return chain;
  };
  const supabase = {
    schema: () => ({ from: (t) => makeQuery(t) }),
    storage: {
      from: () => ({
        download: async () => ({ data: srcBlob, error: null }),
      }),
    },
  };

  const walk = await readWalk(supabase, 'w-partial');
  assert.equal(walk.floors[0].page_count, 3);
  const preview = summarizeWalkPreview(walk);
  assert.equal(preview.pages, 2, 'preview must include unlisted page 3 alongside visible page 1');

  let uploadedFile = null;
  await sendWalkToProject({
    supabase,
    walk,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async (file) => {
      uploadedFile = file;
      return { id: 'doc-partial' };
    },
    pageSizes: async () => () => null,
    openDoc: async () => ({
      getSurveyMarkers: () => ({}),
      applySurveyMarkers: () => {},
      getMeta: () => null,
      setMeta: () => {},
      drain: async () => {},
      flushSnapshot: async () => {},
      destroy: async () => {},
    }),
    newId: () => 'm-1',
  });

  const importedPdf = await PDFDocument.load(new Uint8Array(await uploadedFile.arrayBuffer()));
  assert.equal(importedPdf.getPageCount(), 2);
  assert.deepEqual(
    Array.from({ length: 2 }, (_, i) => Math.round(importedPdf.getPage(i).getSize().width)),
    [600, 800],
  );
});

test('#1907 (reopen after clearing saved order + storage fallback): preview still shows real 3 pages and falls back on 503', async () => {
  const pdfBlob = await makeThreePagePdfBlob();
  let currentOrder = [
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 0 },
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 1, hidden: true },
    { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 2 },
  ];
  const makeTables = () => ({
    walkthroughs: [{ id: 'w-reopen', name: 'Ordered Then Cleared', page_order: currentOrder }],
    floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID }],
    nodes: [],
    notes: [],
    media_assets: [],
    audio_recordings: [],
    page_locations: [],
    floor_assets: [{ id: ASSET_ID, format: 'pdf', storage_path: 'w/ordered.pdf', original_filename: 'ordered.pdf' }],
    node_types: [],
  });
  const makeQuery = (table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      in: () => chain,
      order: () => chain,
      range: () => chain,
      limit: () => chain,
      then: (resolve) => resolve({ data: makeTables()[table] || [], error: null }),
    };
    return chain;
  };

  let failStorage = false;
  const supabase = {
    schema: () => ({ from: (t) => makeQuery(t) }),
    storage: {
      from: () => ({
        download: async () => (failStorage
          ? { data: null, error: { message: '503 Service Unavailable' } }
          : { data: pdfBlob, error: null }),
      }),
    },
  };

  // 1. Preview and import ordered 3-page PDF (2 visible pages).
  const firstWalk = await readWalk(supabase, 'w-reopen');
  assert.equal(summarizeWalkPreview(firstWalk).pages, 2);
  await sendWalkToProject({
    supabase,
    walk: firstWalk,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async () => ({ id: 'doc-first' }),
    pageSizes: async () => () => null,
    openDoc: async () => ({
      getSurveyMarkers: () => ({}),
      applySurveyMarkers: () => {},
      getMeta: () => null,
      setMeta: () => {},
      drain: async () => {},
      flushSnapshot: async () => {},
      destroy: async () => {},
    }),
    newId: () => 'm-1',
  });

  // 2. Clear saved order and reopen preview in the same session: must show 3 pages, not 1.
  currentOrder = [];
  const reopenedWalk = await readWalk(supabase, 'w-reopen');
  assert.equal(summarizeWalkPreview(reopenedWalk).pages, 3);

  // 3. Storage 503 still falls back cleanly to an estimate without throwing.
  failStorage = true;
  const fallbackWalk = await readWalk(supabase, 'w-reopen');
  assert.equal(summarizeWalkPreview(fallbackWalk).pages, 1);
});

test('#1907 (freshness during open preview): Add walk imports replaced asset ID and in-place overwritten PDF bytes', async () => {
  const twoPageDoc = await PDFDocument.create();
  twoPageDoc.addPage([600, 800]);
  twoPageDoc.addPage([700, 800]);
  const oldTwoPageBlob = new Blob([await twoPageDoc.save()], { type: 'application/pdf' });
  const newThreePageBlob = await makeThreePagePdfBlob();

  const ASSET_ID_V2 = '77777777-7777-4777-8777-777777777777';
  let activeAssetId = ASSET_ID;
  let storageByPath = { 'w/plan-v1.pdf': oldTwoPageBlob };
  let assetsRows = [
    { id: ASSET_ID, format: 'pdf', storage_path: 'w/plan-v1.pdf', original_filename: 'plan-v1.pdf' },
  ];

  const makeQuery = (table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      in: () => chain,
      order: () => chain,
      range: () => chain,
      limit: () => chain,
      then: (resolve) => {
        if (table === 'walkthroughs') return resolve({ data: [{ id: 'w-fresh', name: 'Fresh Walk', page_order: [] }], error: null });
        if (table === 'floors') return resolve({ data: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: activeAssetId }], error: null });
        if (table === 'floor_assets') return resolve({ data: assetsRows, error: null });
        return resolve({ data: [], error: null });
      },
    };
    return chain;
  };
  const supabase = {
    schema: () => ({ from: (t) => makeQuery(t) }),
    storage: {
      from: () => ({
        download: async (path) => ({
          data: storageByPath[path] || null,
          error: storageByPath[path] ? null : { message: 'not found' },
        }),
      }),
    },
  };

  // Case A: preview opens on v1 (2 pages), then floor is replaced with v2 (new asset ID + path, 3 pages) before Add walk.
  const openPreviewWalkA = await readWalk(supabase, 'w-fresh');
  assert.equal(summarizeWalkPreview(openPreviewWalkA).pages, 2);

  activeAssetId = ASSET_ID_V2;
  assetsRows = [
    { id: ASSET_ID_V2, format: 'pdf', storage_path: 'w/plan-v2.pdf', original_filename: 'plan-v2.pdf' },
  ];
  storageByPath = { 'w/plan-v1.pdf': oldTwoPageBlob, 'w/plan-v2.pdf': newThreePageBlob };

  let importedA = null;
  await sendWalkToProject({
    supabase,
    walk: openPreviewWalkA,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async (file) => {
      importedA = file;
      return { id: 'doc-fresh-a' };
    },
    pageSizes: async () => () => null,
    openDoc: async () => ({
      getSurveyMarkers: () => ({}),
      applySurveyMarkers: () => {},
      getMeta: () => null,
      setMeta: () => {},
      drain: async () => {},
      flushSnapshot: async () => {},
      destroy: async () => {},
    }),
    newId: () => 'm-1',
  });
  const pdfA = await PDFDocument.load(new Uint8Array(await importedA.arrayBuffer()));
  assert.equal(pdfA.getPageCount(), 3, 'Add walk must import the new active asset ID when replaced during an open preview');

  // Case B: preview opens on v2 (2 pages), then storage bytes are overwritten in place under the SAME asset ID and path (3 pages).
  storageByPath = { 'w/plan-v2.pdf': oldTwoPageBlob };
  const openPreviewWalkB = await readWalk(supabase, 'w-fresh');
  assert.equal(summarizeWalkPreview(openPreviewWalkB).pages, 2);

  storageByPath = { 'w/plan-v2.pdf': newThreePageBlob };
  let importedB = null;
  await sendWalkToProject({
    supabase,
    walk: openPreviewWalkB,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async (file) => {
      importedB = file;
      return { id: 'doc-fresh-b' };
    },
    pageSizes: async () => () => null,
    openDoc: async () => ({
      getSurveyMarkers: () => ({}),
      applySurveyMarkers: () => {},
      getMeta: () => null,
      setMeta: () => {},
      drain: async () => {},
      flushSnapshot: async () => {},
      destroy: async () => {},
    }),
    newId: () => 'm-1',
  });
  const pdfB = await PDFDocument.load(new Uint8Array(await importedB.arrayBuffer()));
  assert.equal(pdfB.getPageCount(), 3, 'Add walk must import overwritten bytes under the same asset ID and path');
});

test('#1907 (known page_count metadata): readWalk skips storage download when asset already carries page_count', async () => {
  const tables = {
    walkthroughs: [{ id: 'w-known-count', name: 'Known Count Walk', page_order: [{ floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 0 }, { floorId: FLOOR_ID, assetId: ASSET_ID, pageIndex: 1, hidden: true }] }],
    floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID }],
    nodes: [],
    notes: [],
    media_assets: [],
    audio_recordings: [],
    page_locations: [],
    floor_assets: [{ id: ASSET_ID, format: 'pdf', storage_path: 'w/known.pdf', original_filename: 'known.pdf', page_count: 3 }],
    node_types: [],
  };
  const makeQuery = (table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      in: () => chain,
      order: () => chain,
      range: () => chain,
      limit: () => chain,
      then: (resolve) => resolve({ data: tables[table] || [], error: null }),
    };
    return chain;
  };
  let downloads = 0;
  const supabase = {
    schema: () => ({ from: (t) => makeQuery(t) }),
    storage: {
      from: () => ({
        download: async () => {
          downloads += 1;
          throw new Error('storage should not be called when page_count is already known');
        },
      }),
    },
  };

  const walk = await readWalk(supabase, 'w-known-count');
  assert.equal(downloads, 0);
  assert.equal(summarizeWalkPreview(walk).pages, 2);
});

test('#1907 (HTTP cache bypass): preview and Add walk PDF downloads both pass fetch cache: no-store through supabase-js', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  const threePageBlob = await makeThreePagePdfBlob();
  const fourPageDoc = await PDFDocument.create();
  fourPageDoc.addPage([600, 800]);
  fourPageDoc.addPage([700, 800]);
  fourPageDoc.addPage([800, 800]);
  fourPageDoc.addPage([900, 800]);
  const fourPageBlob = new Blob([await fourPageDoc.save()], { type: 'application/pdf' });

  let currentBlob = threePageBlob;
  const fetchCalls = [];
  const realClient = createClient('https://example.supabase.co', 'anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (url, init) => {
        fetchCalls.push({ url: String(url), method: init?.method, cache: init?.cache });
        return new Response(currentBlob, {
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Cache-Control': 'private, max-age=3600',
          },
        });
      },
    },
  });

  const tables = {
    walkthroughs: [{ id: 'w-nostore', name: 'Cache Bypass Walk', page_order: [] }],
    floors: [{ id: FLOOR_ID, name: 'Floor 1', level_index: 0, active_asset_id: ASSET_ID }],
    nodes: [],
    notes: [],
    media_assets: [],
    audio_recordings: [],
    page_locations: [],
    floor_assets: [{ id: ASSET_ID, format: 'pdf', storage_path: 'w/same-path.pdf', original_filename: 'same-path.pdf' }],
    node_types: [],
  };
  const makeQuery = (table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      in: () => chain,
      order: () => chain,
      range: () => chain,
      limit: () => chain,
      then: (resolve) => resolve({ data: tables[table] || [], error: null }),
    };
    return chain;
  };
  const supabase = {
    schema: () => ({ from: (t) => makeQuery(t) }),
    storage: realClient.storage,
  };

  // Preview fetches the 3-page PDF with cache: 'no-store' (never warms or reads browser HTTP cache).
  const walk = await readWalk(supabase, 'w-nostore');
  assert.equal(summarizeWalkPreview(walk).pages, 3);
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].cache, 'no-store');
  assert.match(fetchCalls[0].url, /\/walkthrough-assets\/w\/same-path\.pdf$/);

  // Overwrite the PDF under the same asset ID and path while the preview is open.
  currentBlob = fourPageBlob;

  let uploadedFile = null;
  await sendWalkToProject({
    supabase,
    walk,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: {},
    addPdfToProject: async (file) => {
      uploadedFile = file;
      return { id: 'doc-nostore' };
    },
    pageSizes: async () => () => null,
    openDoc: async () => ({
      getSurveyMarkers: () => ({}),
      applySurveyMarkers: () => {},
      getMeta: () => null,
      setMeta: () => {},
      drain: async () => {},
      flushSnapshot: async () => {},
      destroy: async () => {},
    }),
    newId: () => 'm-1',
  });

  // Add walk fetches with cache: 'no-store' and imports all 4 replacement pages.
  assert.equal(fetchCalls.length, 2);
  assert.equal(fetchCalls[1].cache, 'no-store');
  assert.match(fetchCalls[1].url, /\/walkthrough-assets\/w\/same-path\.pdf$/);
  const importedPdf = await PDFDocument.load(new Uint8Array(await uploadedFile.arrayBuffer()));
  assert.equal(importedPdf.getPageCount(), 4);
});
