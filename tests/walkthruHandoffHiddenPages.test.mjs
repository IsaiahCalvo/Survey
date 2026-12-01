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
