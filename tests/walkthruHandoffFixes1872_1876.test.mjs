// Regression tests for From Walkthru hand-off bugs #1872-#1876.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractWalkthruNoteText } from '../src/suite/walkthruNoteText.js';
import { projectWalkFolders, resolveWalkPageSummary } from '../src/suite/projectWalks.js';
import {
  SUITE_PAGE_LOCATIONS_META_KEY,
  WALKTHRU_ASSETS_BUCKET,
  buildPageLocationsMeta,
  buildWalkMarkers,
  formatPlaceLabel,
  summarizeWalkPreview,
} from '../src/suite/walkthruHandoff.js';
import { readWalk, sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { markerTapCardModel } from '../src/survey/markerTapCard.js';
import {
  __setSurveyMediaClientForTests,
  deleteSurveyMedia,
  getSurveyMediaUrl,
} from '../src/services/surveyMediaService.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const TIPTAP_NUMBAT = JSON.stringify({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { textAlign: null },
      content: [{ type: 'text', text: 'Numbat note one' }],
    },
  ],
});

const TEMPLATE = {
  id: 'tpl-qa',
  entities: [{ id: 'ent-1', name: 'Existing', color: '#22c55e' }],
  modules: [
    {
      id: 'mod-sec',
      name: 'Security',
      categories: [
        { id: 'cat-door', name: 'Door', libraryEntryId: 'lib-door', checklist: [] },
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// #1872: TipTap/ProseMirror note extraction & marker note carry-over
// ---------------------------------------------------------------------------
test('#1872: extractWalkthruNoteText flattens TipTap JSON strings, objects, lists, and plain text', () => {
  assert.equal(extractWalkthruNoteText(TIPTAP_NUMBAT), 'Numbat note one');
  assert.equal(extractWalkthruNoteText(JSON.parse(TIPTAP_NUMBAT)), 'Numbat note one');
  assert.equal(extractWalkthruNoteText('Plain text note'), 'Plain text note');
  assert.equal(extractWalkthruNoteText('{not valid json'), '{not valid json');
  assert.equal(
    extractWalkthruNoteText(JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] })),
    '',
  );

  const rich = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Door check' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Line 1' },
          { type: 'hardBreak' },
          { type: 'text', text: 'Line 2' },
        ],
      },
      {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Strike plate loose' }] }] },
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Needs closer' }] }] },
        ],
      },
      {
        type: 'orderedList',
        attrs: { start: 1 },
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Verify reader' }] }] },
        ],
      },
    ],
  };
  assert.equal(
    extractWalkthruNoteText(JSON.stringify(rich)),
    'Door check\nLine 1\nLine 2\n- Strike plate loose\n- Needs closer\n1. Verify reader',
  );
  assert.equal(extractWalkthruNoteText({ text: TIPTAP_NUMBAT }), 'Numbat note one');
});

test('#1872: projectWalkFolders shows plain text instead of raw TipTap JSON and drops empty docs', () => {
  const folders = projectWalkFolders({
    nodes: [{ id: 'n1', title: 'Numbat Door' }],
    notes: [
      { id: 't1', node_id: 'n1', text: TIPTAP_NUMBAT, updated_at: '2026-11-29T16:10:00Z' },
      { id: 't2', node_id: 'n1', text: '{"type":"doc","content":[{"type":"paragraph"}]}' },
    ],
  });
  assert.deepEqual(folders.notes, [
    { id: 't1', text: 'Numbat note one', node: 'Numbat Door', updatedAt: '2026-11-29T16:10:00Z' },
  ]);
});

test('#1872: buildWalkMarkers copies flattened plain text onto new marker and heals empty prior notes without clobbering field edits', () => {
  const nodes = [
    { id: 'n1', floor_id: 'f1', page_index: 0, x_pct: 0.5, y_pct: 0.5, node_type_id: 'nt-door', title: 'Numbat Door', suite_device_id: 's1' },
  ];
  const nodeTypes = [{ id: 'nt-door', name: 'Door', library_entry_id: 'lib-door' }];
  const notes = [{ id: 'note-1', node_id: 'n1', text: TIPTAP_NUMBAT }];
  const pageSize = () => ({ width: 792, height: 612, rotation: 0 });

  const first = buildWalkMarkers({
    nodes, nodeTypes, notes, template: TEMPLATE, moduleId: 'mod-sec',
    categoryFor: { 'nt-door': 'cat-door' }, pageSize, newId: () => 'm1',
  });
  assert.equal(first.markers.m1.note.text, 'Numbat note one');

  // Re-sending onto a previously imported marker whose note was empty ({}) backfills it.
  const emptyPrior = { m1: { ...first.markers.m1, note: {} } };
  const healed = buildWalkMarkers({
    nodes, nodeTypes, notes, template: TEMPLATE, moduleId: 'mod-sec',
    categoryFor: { 'nt-door': 'cat-door' }, pageSize, existingMarkers: emptyPrior, newId: () => 'm2',
  });
  assert.equal(healed.markers.m1.note.text, 'Numbat note one');

  // Re-sending onto a marker with an existing field note preserves the field note.
  const editedPrior = { m1: { ...first.markers.m1, note: { text: 'Field technician note' } } };
  const preserved = buildWalkMarkers({
    nodes, nodeTypes, notes, template: TEMPLATE, moduleId: 'mod-sec',
    categoryFor: { 'nt-door': 'cat-door' }, pageSize, existingMarkers: editedPrior, newId: () => 'm3',
  });
  assert.equal(preserved.markers.m1.note.text, 'Field technician note');
});

// ---------------------------------------------------------------------------
// #1873: Walkthru node audio clips (media_assets kind='audio')
// ---------------------------------------------------------------------------
test('#1873: projectWalkFolders counts and lists media_assets kind=audio alongside audio_recordings', () => {
  const folders = projectWalkFolders({
    nodes: [{ id: 'n1', title: 'Numbat Door' }],
    media_assets: [
      { id: 'p1', kind: 'photo', node_id: 'n1', captured_at_ms: 100, storage_path: 'w/p1.jpg' },
      { id: 'au1', kind: 'audio', node_id: 'n1', captured_at_ms: 200, duration_ms: 3000, storage_path: 'w/au1.webm' },
    ],
    audio_recordings: [],
  });
  assert.equal(folders.photos.length, 1);
  assert.equal(folders.audio.length, 1);
  assert.equal(folders.audio[0].id, 'au1');
  assert.equal(folders.audio[0].label, 'Audio at Numbat Door');
  assert.equal(folders.audio[0].durationMs, 3000);
  assert.equal(folders.audio[0].storagePath, 'w/au1.webm');
});

test('#1873: buildWalkMarkers attaches Walkthru node audio clips to marker.note.media and avoids duplicates on resend', () => {
  const nodes = [
    { id: 'n1', floor_id: 'f1', page_index: 0, x_pct: 0.5, y_pct: 0.5, node_type_id: 'nt-door', title: 'Numbat Door', suite_device_id: 's1' },
  ];
  const nodeTypes = [{ id: 'nt-door', name: 'Door', library_entry_id: 'lib-door' }];
  const mediaAssets = [
    { id: 'au1', kind: 'audio', node_id: 'n1', duration_ms: 3000, storage_path: 'walkthroughs/w1/nodes/n1/audio/au1.webm', created_at: '2026-11-29T16:10:00Z' },
  ];
  const pageSize = () => ({ width: 792, height: 612, rotation: 0 });

  const first = buildWalkMarkers({
    nodes, nodeTypes, mediaAssets, template: TEMPLATE, moduleId: 'mod-sec',
    categoryFor: { 'nt-door': 'cat-door' }, pageSize, newId: () => 'm1',
  });
  assert.equal(first.markers.m1.note.media.length, 1);
  assert.equal(first.markers.m1.note.media[0].kind, 'audio');
  assert.equal(first.markers.m1.note.media[0].bucket, WALKTHRU_ASSETS_BUCKET);
  assert.equal(first.markers.m1.note.media[0].durationMs, 3000);
  assert.equal(first.markers.m1.note.media[0].path, 'walkthroughs/w1/nodes/n1/audio/au1.webm');

  // Resend with existing field photo keeps both and never duplicates the audio clip.
  const prior = {
    m1: {
      ...first.markers.m1,
      note: {
        ...first.markers.m1.note,
        media: [...first.markers.m1.note.media, { id: 'field-photo', kind: 'photo', path: 'doc/m1/p.jpg' }],
      },
    },
  };
  const again = buildWalkMarkers({
    nodes, nodeTypes, mediaAssets, template: TEMPLATE, moduleId: 'mod-sec',
    categoryFor: { 'nt-door': 'cat-door' }, pageSize, existingMarkers: prior, newId: () => 'm2',
  });
  assert.equal(again.markers.m1.note.media.length, 2);
});

test('#1873: getSurveyMediaUrl signs from ref.bucket and deleteSurveyMedia never deletes Walkthru bucket objects', async () => {
  const calls = [];
  __setSurveyMediaClientForTests({
    storage: {
      from: (bucket) => ({
        createSignedUrl: async (path) => {
          calls.push({ op: 'sign', bucket, path });
          return { data: { signedUrl: `https://example.test/${bucket}/${path}` }, error: null };
        },
        remove: async (paths) => {
          calls.push({ op: 'remove', bucket, paths });
          return { data: [], error: null };
        },
      }),
    },
  });
  try {
    const ref = { id: 'walkthru-audio-1', kind: 'audio', bucket: WALKTHRU_ASSETS_BUCKET, path: 'w/a1.webm' };
    const url = await getSurveyMediaUrl(ref);
    assert.equal(url, 'https://example.test/walkthrough-assets/w/a1.webm');
    assert.equal(await deleteSurveyMedia(ref), true);
    assert.equal(calls.filter((c) => c.op === 'remove').length, 0, 'Walkthru bucket must never be deleted by Survey');
  } finally {
    __setSurveyMediaClientForTests(null);
  }
});

test('#1873: additive SQL migration counts media_assets kind=audio and preserves project security gates', () => {
  const sql = read('supabase/migrations/20261129180000_kal_walkthru_handoff_audio_and_pages.sql');
  assert.match(sql, /from walkthru\.media_assets m where m\.walkthrough_id = w\.id and m\.deleted_at is null and m\.kind = 'audio'/);
  assert.match(sql, /media\.duration_ms/);
  assert.equal((sql.match(/if not public\.user_can_access_project\(p_project_id, 'viewer'\) then/g) || []).length, 2);
  assert.match(sql, /revoke all on function public\.list_project_walkthroughs\(uuid\) from public, anon;/);
  assert.match(sql, /revoke all on function walkthru\.get_project_walkthrough\(uuid, uuid\) from public, anon;/);
  assert.doesNotMatch(sql, /\bdrop table\b|\bdelete from\b|\btruncate\b/i);
});

// ---------------------------------------------------------------------------
// #1874: Walkthru tab card page count vs floor count
// ---------------------------------------------------------------------------
test('#1874: resolveWalkPageSummary shows actual PDF page count instead of mislabeling 1 floor as 1 page', () => {
  const walk = { id: 'w1', name: 'Pass53 Walk Edit', counts: { floors: 1, nodes: 1 } };

  // Imported 3-page PDF in project documents -> "3 pages"
  const fromDoc = resolveWalkPageSummary({
    walk,
    documents: [{ id: 'd1', name: 'Pass53 Walk Edit.pdf', page_count: 3 }],
  });
  assert.equal(fromDoc.pages, 3);
  assert.equal(fromDoc.label, '3 pages');

  // Fallback to bundle page_order -> "3 pages"
  const fromOrder = resolveWalkPageSummary({
    walk,
    bundle: {
      walkthrough: {
        page_order: [
          { floorId: 'f1', pageIndex: 0 },
          { floorId: 'f1', pageIndex: 1, blank: true },
          { floorId: 'f1', pageIndex: 2, blank: true },
        ],
      },
    },
  });
  assert.equal(fromOrder.pages, 3);
  assert.equal(fromOrder.label, '3 pages');

  // Multi-floor walk -> "2 drawings · 5 pages"
  const multiFloor = resolveWalkPageSummary({
    walk: { id: 'w2', name: 'Campus', counts: { floors: 2, nodes: 4 } },
    documents: [
      { id: 'd1', name: 'Campus - North.pdf', page_count: 3 },
      { id: 'd2', name: 'Campus - South.pdf', page_count: 2 },
    ],
  });
  assert.equal(multiFloor.pages, 5);
  assert.equal(multiFloor.label, '2 drawings · 5 pages');

  // Unknown PDF page count -> "1 drawing" (never mislabeled "1 page")
  const unknown = resolveWalkPageSummary({ walk });
  assert.equal(unknown.pages, null);
  assert.equal(unknown.label, '1 drawing');
});

// ---------------------------------------------------------------------------
// #1875: Building, Wing, Floor, Location fallback + document meta + UI wiring
// ---------------------------------------------------------------------------
test('#1875: buildWalkMarkers falls back to pageLocations when node building/wing/floor are empty, and sendWalkToProject writes pageLocations meta', async () => {
  const walk = {
    walk: { id: 'w1', name: 'Pass53 Walk Edit' },
    nodeTypes: [{ id: 'nt-door', name: 'Door', library_entry_id: 'lib-door' }],
    notes: [{ id: 'note-1', node_id: 'n1', text: TIPTAP_NUMBAT }],
    mediaAssets: [
      { id: 'au1', kind: 'audio', node_id: 'n1', duration_ms: 3000, storage_path: 'w1/au1.webm' },
    ],
    pageLocations: [
      { floor_id: 'f1', page_index: 0, building: 'Main Hall', wing: 'East', floor_label: 'Level 1' },
      { floor_id: 'f1', page_index: 1, building: 'Main Hall', wing: null, floor_label: 'Level 2' },
    ],
    floors: [
      {
        id: 'f1',
        name: 'Floor 1',
        asset: { format: 'pdf', storage_path: 'w1/plan.pdf' },
        nodes: [
          {
            id: 'n1',
            floor_id: 'f1',
            page_index: 0,
            x_pct: 0.4,
            y_pct: 0.4,
            node_type_id: 'nt-door',
            title: 'Numbat Door',
            suite_device_id: 's-numbat',
            building: null,
            wing: null,
            floor_label: null,
            location: 'Numbat Hall · Level 1',
          },
        ],
      },
    ],
  };

  const meta = {};
  let storedMarkers = {};
  const out = await sendWalkToProject({
    supabase: {},
    walk,
    template: TEMPLATE,
    moduleId: 'mod-sec',
    categoryFor: { 'nt-door': 'cat-door' },
    addPdfToProject: async () => ({ id: 'doc-1' }),
    pageSizes: async () => () => ({ width: 792, height: 612, rotation: 0 }),
    openDoc: async () => ({
      getSurveyMarkers: () => ({ ...storedMarkers }),
      applySurveyMarkers: (m) => { storedMarkers = { ...m }; },
      getMeta: (k) => meta[k],
      setMeta: (k, v) => { meta[k] = v; },
      drain: async () => {},
      flushSnapshot: async () => {},
      destroy: async () => {},
    }),
    download: async () => ({ data: new Blob(['%PDF-1.4']), error: null }),
    newId: () => 'm-numbat',
  });

  assert.equal(out.added, 1);
  const [marker] = Object.values(storedMarkers);
  assert.equal(marker.building, 'Main Hall');
  assert.equal(marker.wing, 'East');
  assert.equal(marker.floor, 'Level 1');
  assert.equal(marker.location, 'Numbat Hall · Level 1');
  assert.equal(marker.note.text, 'Numbat note one');
  assert.equal(marker.note.media.length, 1);
  assert.equal(marker.note.media[0].durationMs, 3000);

  // Page-level locations including blank page 2 are stored in Yjs doc meta.
  assert.deepEqual(meta[SUITE_PAGE_LOCATIONS_META_KEY], {
    1: { building: 'Main Hall', wing: 'East', floor: 'Level 1' },
    2: { building: 'Main Hall', floor: 'Level 2' },
  });

  // Marker tap card includes formatted place label.
  const card = markerTapCardModel(marker, TEMPLATE);
  assert.match(card.place, /Main Hall/);
  assert.match(card.place, /Numbat Hall · Level 1/);
  assert.equal(formatPlaceLabel({ building: 'Main Hall', floor: 'Level 2' }), 'Main Hall · Level 2');
  assert.deepEqual(buildPageLocationsMeta([{ page_index: 1, building: 'A', floor_label: '2' }]), {
    2: { building: 'A', floor: '2' },
  });
});

test('#1875: SurveySpacesRail, PagesPanel, and PDFViewer wire place fields cleanly', () => {
  const rail = read('src/SurveySpacesRail.jsx');
  assert.match(rail, /import SurveyMarkerPlace from '\.\/components\/SurveyMarkerPlace\.jsx'/);
  assert.match(rail, /renderSurveyMarkerPlace\(annotationId, 'desktop'\)/);
  assert.match(rail, /renderSurveyMarkerPlace\(annotationId, 'phone'\)/);
  const pages = read('src/sidebar/PagesPanel.jsx');
  assert.match(pages, /data-page-location=\{pageNumber\}/);
  const tree = read('src/home/ProjectsFolderTree.jsx');
  assert.match(tree, /<ProjectWalkthruPanel project=\{open\} walks=\{deskWalks\.walks\} documents=\{openFiles\}/);
});

// ---------------------------------------------------------------------------
// #1876: From Walkthru preview summary & readWalk enrichment
// ---------------------------------------------------------------------------
test('#1876: summarizeWalkPreview reports pages, drawings, nodes, notes, audio clips + duration, photos, and places', () => {
  const preview = summarizeWalkPreview({
    walk: {
      id: 'w-pass53',
      name: 'Pass53 Walk Edit',
      page_order: [
        { floorId: 'f1', pageIndex: 0 },
        { floorId: 'f1', pageIndex: 1, blank: true },
        { floorId: 'f1', pageIndex: 2, blank: true },
      ],
    },
    notes: [
      { id: 't1', node_id: 'n1', text: TIPTAP_NUMBAT },
      { id: 't2', node_id: null, text: '{"type":"doc","content":[{"type":"paragraph"}]}' },
    ],
    mediaAssets: [
      { id: 'p1', kind: 'photo', node_id: 'n1' },
      { id: 'a1', kind: 'audio', node_id: 'n1', duration_ms: 3000 },
    ],
    audioRecordings: [],
    pageLocations: [
      { floor_id: 'f1', page_index: 1, building: 'North Annex', floor_label: 'Level 2' },
    ],
    floors: [
      {
        id: 'f1',
        name: 'Floor 1',
        asset: { format: 'pdf', storage_path: 'u/plan.pdf' },
        nodes: [
          { id: 'n1', page_index: 0, node_type_id: 'nt-door', title: 'Numbat Door', location: 'Numbat Hall · Level 1' },
        ],
      },
    ],
  });

  assert.equal(preview.drawings, 1);
  assert.equal(preview.pages, 3);
  assert.equal(preview.nodes, 1);
  assert.equal(preview.categoryNodes, 1);
  assert.equal(preview.plainNodes, 0);
  assert.equal(preview.notes, 1);
  assert.equal(preview.audioCount, 1);
  assert.equal(preview.audioDurationMs, 3000);
  assert.equal(preview.photos, 1);
  assert.deepEqual(preview.places, ['North Annex · Level 2', 'Numbat Hall · Level 1']);

  const dialog = read('src/home/WalkthruHandoffDialog.jsx');
  assert.match(dialog, /data-walkthru-handoff-preview/);
  assert.match(dialog, /summarizeWalkPreview\(walk\)/);
});

test('#1872/#1873/#1875/#1876: readWalk fetches notes, media_assets, audio_recordings, and page_locations', async () => {
  const tables = {
    walkthroughs: [{ id: 'w1', name: 'Pass53 Walk Edit', page_order: [{ floorId: 'f1', pageIndex: 0 }] }],
    floors: [{ id: 'f1', name: 'F1', level_index: 0, active_asset_id: 'a1' }],
    nodes: [{ id: 'n1', floor_id: 'f1', page_index: 0, x_pct: 0.5, y_pct: 0.5, node_type_id: 'nt1', title: 'Numbat Door', location: 'Numbat Hall · Level 1' }],
    notes: [{ id: 't1', node_id: 'n1', floor_id: 'f1', text: TIPTAP_NUMBAT, updated_at: '2026-11-29T16:10:00Z' }],
    media_assets: [
      { id: 'm1', kind: 'photo', node_id: 'n1', floor_id: 'f1', storage_path: 'w1/p1.jpg', captured_at_ms: 1 },
      { id: 'm2', kind: 'audio', node_id: 'n1', floor_id: 'f1', storage_path: 'w1/a1.webm', captured_at_ms: 2, duration_ms: 3000 },
    ],
    audio_recordings: [],
    page_locations: [{ floor_id: 'f1', page_index: 1, building: 'Annex', wing: null, floor_label: 'Level 2' }],
    floor_assets: [{ id: 'a1', format: 'pdf', storage_path: 'w1/plan.pdf', original_filename: 'Pass53.pdf' }],
    node_types: [{ id: 'nt1', name: 'Door', library_entry_id: 'lib-door' }],
  };
  const makeQuery = (table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      in: () => chain,
      order: () => chain,
      limit: () => chain,
      then: (resolve) => resolve({ data: tables[table] || [], error: null }),
    };
    return chain;
  };
  const supabase = { schema: () => ({ from: (t) => makeQuery(t) }) };
  const walk = await readWalk(supabase, 'w1');
  assert.equal(walk.notes.length, 1);
  assert.equal(walk.mediaAssets.length, 2);
  assert.equal(walk.pageLocations.length, 1);
  assert.equal(walk.floors[0].pageLocations.length, 1);
});
