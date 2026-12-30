// KAL-1005: the same walk through another way in updates its files and photos,
// says which devices are gone, and puts each photo on its own device.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as Y from 'yjs';
import { PDFDocument } from 'pdf-lib';
import { suiteFieldsFromRowData } from '../src/survey/suiteMarkerFields.js';
import { docToSurveyMarkers, syncSurveyMarkersToDoc } from '../supabase/functions/_shared/surveyMarkerDocSync.js';
import { devicesGone, markDevicesGone, openWalkSheets, walkFromJobFile } from '../src/suite/walkSheets.js';
import { openDeviceMedia, withBroughtMedia } from '../src/suite/deviceMedia.js';
import { readProjectFiles } from '../src/suite/suiteArrival.js';
import { stablePhotoId, walkVideos } from '../src/suite/handoffPhotos.js';
import { jobRecordings } from '../src/suite/jobPackage.js';

const pdfOf = async (...widths) => {
  const doc = await PDFDocument.create();
  for (const width of widths) doc.addPage([width, 600]).drawRectangle({ x: 10, y: 10, width: width / 4, height: 20 });
  return new Blob([await doc.save()], { type: 'application/pdf' });
};
const cut = async (blob, index) => {
  const doc = await PDFDocument.load(await blob.arrayBuffer());
  const out = await PDFDocument.create();
  out.addPage((await out.copyPages(doc, [index]))[0]);
  return new Blob([await out.save()], { type: 'application/pdf' });
};
const nodes = [{ id: 'n1', suite_device_id: 'd1', page_index: 0 }, { id: 'n2', suite_device_id: 'd2', page_index: 1 }];
const marker = (suiteId, pageNumber, extra = {}) => ({ id: `m-${suiteId}`, suiteId, pageNumber, name: suiteId, suiteWalkBaseline: {}, ...extra });
const partsOf = ({ files, blobs, blob, floor = {} }) => openWalkSheets({ files, readFile: async (path) => blobs[path] })({
  floor: { id: 'f', ...floor }, name: 'Maple.pdf', blob, nodes, pageLocations: [],
});

test('a job file of a walk gives each drawing its pages back', async () => {
  const pages = { 'pages/a.pdf': await pdfOf(400), 'pages/b.pdf': await pdfOf(500) };
  const floor = (id, name, node) => ({ id, name, asset: { storage_path: id, format: 'pdf' }, nodes: [{ ...node, page_index: 0 }], markups: [] });
  const walk = { walk: { id: 'w', name: 'Maple' }, floors: [floor('pages/a.pdf', 'Plan, page 1', nodes[0]), floor('pages/b.pdf', 'Plan, page 2', nodes[1])] };
  const manifest = { sourceApp: 'walkthru', pages: [
    { pageId: 'a', file: 'pages/a.pdf', source: { nativeId: 'floor-1:0' } }, { pageId: 'b', file: 'pages/b.pdf', source: { nativeId: 'floor-1:1' } },
  ] };
  const download = async (path) => ({ data: pages[path] || null, error: null });
  const job = walkFromJobFile(walk, manifest, download);
  assert.equal(job.walk.floors.length, 1);
  const [drawing] = job.walk.floors;
  assert.deepEqual(drawing.nodes.map((node) => node.page_index), [0, 1]);
  assert.deepEqual(drawing.pageNames, ['Maple - Plan, page 1.pdf', 'Maple - Plan, page 2.pdf']);
  const { data } = await job.download(drawing.asset.storage_path);
  assert.deepEqual((await PDFDocument.load(await data.arrayBuffer())).getPages().map((page) => page.getWidth()), [400, 500]);
  assert.equal(walkFromJobFile(walk, { ...manifest, sourceApp: 'plot' }, download).walk, walk);
  // Named after its only drawing, a walk's files say the name once (KAL-1018).
  const own = walkFromJobFile({ ...walk, walk: { id: 'w', name: 'Plan' }, floors: walk.floors }, manifest, download);
  assert.deepEqual(own.walk.floors[0].pageNames, ['Plan, page 1.pdf', 'Plan, page 2.pdf']);
});

test('a walk sent page by page is found again when it comes in as one drawing, and the other way round', async () => {
  const whole = await pdfOf(400, 500);
  const [one, two] = [await cut(whole, 0), await cut(whole, 1)];
  const perPage = [
    { id: 'p2', name: 'Maple - Plan, page 2.pdf', file_path: '2', markers: { b: marker('d2', 1) } },
    { id: 'p1', name: 'Maple - Plan, page 1.pdf', file_path: '1', markers: { a: marker('d1', 1) } },
  ];
  const parts = await partsOf({ files: perPage, blobs: { 1: one, 2: two }, blob: whole });
  assert.deepEqual(parts.map((part) => [part.document.id, part.same, part.nodes.map((node) => node.id)]), [['p1', true, ['n1']], ['p2', true, ['n2']]]);
  const oneFile = [{ id: 'all', name: 'Maple.pdf', file_path: 'w', markers: { a: marker('d1', 1), b: marker('d2', 2) } }];
  const again = await partsOf({ files: oneFile, blobs: { w: whole }, blob: whole, floor: { pageNames: ['x, page 1.pdf', 'x, page 2.pdf'] } });
  assert.deepEqual(again.map((part) => [part.document.id, part.same, part.nodes.length]), [['all', true, 2]]);
  // A changed drawing becomes the new version of its own file.
  const changed = await partsOf({ files: oneFile, blobs: { w: whole }, blob: await pdfOf(400, 700) });
  assert.deepEqual(changed.map((part) => [part.document.id, part.same]), [['all', false]]);
  // First time in: one new file.
  const first = await partsOf({ files: [], blobs: {}, blob: whole });
  assert.deepEqual(first.map((part) => [part.name, part.document]), [['Maple.pdf', undefined]]);
});

test('a device moved to another page in Walkthru leaves the drawing whole', async () => {
  // Its marker keeps its page here, so the devices say page 2 and the walk says page 3.
  const whole = await pdfOf(400, 500, 600);
  const files = [{ id: 'all', name: 'Maple.pdf', file_path: 'w', markers: { b: marker('d2', 2) } }];
  const sent = [{ id: 'n2', suite_device_id: 'd2', page_index: 2 }, { id: 'n3', suite_device_id: 'd3', page_index: 2 }];
  const place = (blob, inProject = files, blobs = { w: whole }) => openWalkSheets({ files: inProject, readFile: async (path) => blobs[path] })({
    floor: { id: 'f' }, name: 'Maple.pdf', blob, nodes: sent, pageLocations: [],
  });
  const [part, ...rest] = await place(whole);
  assert.equal(rest.length, 0, 'no stray files');
  assert.deepEqual([part.document.id, part.same, part.nodes.map((node) => node.page_index)], ['all', true, [2, 2]]);
  // A page drawn again as well: the new version of the same file.
  const redrawn = await place(await pdfOf(400, 500, 650));
  assert.deepEqual(redrawn.map((entry) => [entry.document.id, entry.same]), [['all', false]]);
  // Moved and drawn again at once: a file of its own, and nothing here is replaced.
  const both = await place(await pdfOf(500, 400, 650, 700));
  assert.deepEqual(both.map((entry) => [entry.name, entry.document]), [['Maple.pdf', undefined]]);
});

test('a page put in front of the drawing adds that page and moves no device', async () => {
  const [before, after, cover] = [await pdfOf(400, 500), await pdfOf(700, 400, 500), await pdfOf(700)];
  const files = [{ id: 'all', name: 'Maple.pdf', file_path: 'w', markers: { a: marker('d1', 1), b: marker('d2', 2) } }];
  const told = [];
  const place = (inProject) => openWalkSheets({ files: inProject, readFile: async (path) => ({ w: before, c: cover })[path], onReuse: (name) => told.push(name) })({
    floor: { id: 'f' }, name: 'Maple.pdf', blob: after, pageLocations: [], nodes: nodes.map((node) => ({ ...node, page_index: node.page_index + 1 })),
  });
  const said = (parts) => parts.map((part) => [part.name, part.document?.id, Boolean(part.same), part.nodes.map((node) => [node.id, node.page_index])]);
  const old = [['Maple.pdf', 'all', true, [['n1', 0]]], ['Maple.pdf', 'all', true, [['n2', 1]]]];
  assert.deepEqual(said(await place(files)), [['Maple, page 1.pdf', undefined, false, []], ...old]);
  // Sent again: the new page is found, not added twice.
  const withCover = [{ id: 'cover', name: 'Maple, page 1.pdf', file_path: 'c', markers: {} }, ...files];
  told.length = 0;
  assert.deepEqual(said(await place(withCover)), [['Maple, page 1.pdf', 'cover', true, []], ...old]);
  assert.deepEqual(told, ['Maple, page 1.pdf', 'Maple.pdf', 'Maple.pdf'], 'none of them counts as added');
});

test('a sheet Plot owns keeps its drawing and its spots', async () => {
  const whole = await pdfOf(400, 500);
  const files = [{ id: 'plot', name: 'A01.pdf', file_path: 'p', plotJob: { jobId: 'j' }, markers: { a: marker('d1', 1), b: marker('d2', 1) } }];
  const parts = await partsOf({ files, blobs: { p: await pdfOf(900) }, blob: whole });
  assert.ok(parts.length && parts.every((part) => part.document.id === 'plot' && part.same && part.keepSpots));
});

test('a device deleted in the walk is named, and one the field added is not', () => {
  const walk = { walk: { id: 'w' }, floors: [{ nodes: [nodes[0]] }] };
  const files = [{ id: 'p', markers: {
    a: marker('d1', 1), b: marker('d2', 1, { name: 'Camera 4' }), c: marker('own', 1, { suiteWalkBaseline: undefined }), d: marker('d3', 1, { deleted: true }),
  } }, { id: 'other walk', markers: { e: marker('d9', 1) } }];
  assert.deepEqual(devicesGone({ walk, files, touchedIds: ['p'], isWalk: true }), ['Camera 4']);
});

test('a device gone from the walk says so on itself, until it comes back', async () => {
  const project = { p: { a: marker('d1', 1), b: marker('d2', 1, { name: 'Camera 4' }), c: marker('own', 1, { suiteWalkBaseline: undefined }) } };
  const opened = [];
  const openDoc = async (id) => {
    opened.push(id);
    const doc = new Y.Doc();
    syncSurveyMarkersToDoc(doc, project[id], { origin: 'local', fieldMaps: true });
    return {
      getSurveyMarkers: () => docToSurveyMarkers(doc),
      applySurveyMarkers: (next) => syncSurveyMarkersToDoc(doc, next, { origin: 'local', fieldMaps: true }),
      drain: async () => { project[id] = docToSurveyMarkers(doc); },
    };
  };
  const send = (sent) => markDevicesGone({
    openDoc, walk: { walk: { id: 'w' }, floors: [{ nodes: sent }] }, files: [{ id: 'p', markers: project.p }], touchedIds: ['p'], isWalk: true,
  });
  await send([nodes[0]]);
  assert.deepEqual(Object.values(project.p).map((entry) => entry.suiteGone || null).sort(), [null, null, 'walk'].sort());
  assert.equal(project.p.b.suiteGone, 'walk');
  assert.equal(suiteFieldsFromRowData(project.p.b).suiteGone, 'walk', 'kept with the marker');
  await send([nodes[0]]);
  assert.equal(opened.length, 1, 'said once');
  await send([nodes[0], { ...nodes[0], id: 'd2', suite_device_id: 'd2' }]);
  assert.equal('suiteGone' in project.p.b, false, 'back in the walk');
});

test('each photo and voice note goes on its own device, from the one stored file, once', async () => {
  const photos = [{ key: 'ph1', file: 'w/ph1.jpg', caption: 'Camera 1', suiteId: 'd1' }];
  const recordings = [{ key: 'v1', file: 'media/v1.m4a', suiteId: 'd1' }];
  const supabase = { schema: () => ({ from: () => ({ select: () => ({ in: async () => ({ data: [{ id: 'v1', storage_path: 'u/w/v1.m4a', duration_ms: 4500 }] }) }) }) }) };
  const uploads = [];
  const open = (files = []) => openDeviceMedia({
    supabase, projectId: 'p', jobId: 'w', photos, recordings, files, read: async () => new Blob(['x']),
    addPhotos: async ({ onRow }) => { onRow(photos[0], { id: 'row1', path: 'p/row1.jpg', width: 10, height: 5 }); return { added: 1, failed: 0 }; },
    upload: async (input) => { uploads.push(input); return { id: input.mediaId, bucket: 'survey-media', path: 'x' }; },
  });
  const markers = { a: { suiteId: 'd1', note: { text: 'Mount high' } }, b: { suiteId: 'd2', note: null } };
  await (await open()).attach({ documentId: 'doc', markers });
  assert.deepEqual(markers.a.note.media.map(({ id, kind, bucket, path }) => ({ id, kind, bucket, path })), [
    { id: 'project-photo-row1', kind: 'photo', bucket: 'project-photos', path: 'p/row1.jpg' },
    { id: 'walkthru-audio-v1', kind: 'audio', bucket: 'walkthrough-assets', path: 'u/w/v1.m4a' },
  ]);
  assert.equal(markers.a.note.text, 'Mount high');
  assert.equal(markers.b.note, null);
  assert.equal(uploads.length, 0);
  await (await open([{ markers }])).attach({ documentId: 'doc', markers });
  assert.equal(markers.a.note.media.length, 2);
  // One the field took off its device stays off.
  markers.a.note.media.pop();
  await (await open([{ markers }])).attach({ documentId: 'doc', markers });
  assert.equal(markers.a.note.media.length, 1);
  assert.equal(withBroughtMedia({ note: 'old words' }, [{ id: 'x', sourceId: 'k' }]).note.text, 'old words');
});

test('a job from a computer stores a voice note on its marker, once', async () => {
  const uploads = [];
  const media = await openDeviceMedia({
    supabase: {}, recordings: [{ key: 'v1', file: 'media/v1.m4a', suiteId: 'd1' }], read: async () => new Blob(['x']),
    upload: async (input) => { uploads.push(input); return { id: input.mediaId, kind: 'audio', bucket: 'survey-media', path: 'x' }; },
  });
  const markers = { a: { id: 'a', suiteId: 'd1' } };
  await media.attach({ documentId: 'doc', markers });
  await media.attach({ documentId: 'doc', markers });
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].mediaId, await stablePhotoId('kalvoe-handoff-media', 'doc', 'v1'));
  assert.equal(markers.a.note.media[0].sourceId, 'v1');
});

test('a copied device has its own photos, and one Plot took over loses none a walk brings', async () => {
  const take = async (input, from, extra = {}) => {
    const media = await openDeviceMedia({ ...input, read: async () => new Blob(['x']), upload: async ({ mediaId }) => ({ id: mediaId, kind: 'photo', bucket: 'survey-media', path: 'x' }) });
    const markers = { a: { id: 'a', suiteId: 'd1', suiteWalkBaseline: { from }, ...extra } };
    await media.attach({ documentId: 'doc', markers });
    return (markers.a.note?.media || []).map((item) => item.sourceId);
  };
  const photos = [{ key: 'p1', file: 'media/p1.jpg', suiteId: 'd1', deviceIds: ['n1'] }, { key: 'p2', file: 'media/p2.jpg', suiteId: 'd1', deviceIds: ['n2'] }];
  assert.deepEqual(await take({ photos }, 'n1'), ['p1']);
  assert.deepEqual(await take({ photos }, 'n2'), ['p2']);
  assert.deepEqual(await take({ photos }, undefined), ['p1', 'p2']);
  const taken = { suiteOrigin: { pageId: 'B01' } };
  assert.deepEqual(await take({ photos, isWalk: true }, 'plot-1', taken), ['p1', 'p2']);
  assert.deepEqual(await take({ photos }, 'n1', taken), ['p1']);
});

test('a photo that comes back in its own job is not stored a second time', async () => {
  const markers = { m: { suiteId: 'm', note: { text: '', media: [{ id: 'p1', kind: 'photo', bucket: 'survey-media', path: 'doc/m/p1.jpg' }] } } };
  const media = await openDeviceMedia({
    photos: [{ key: 'p1', file: 'media/p1.jpg', suiteId: 'm' }], read: async () => new Blob(['x']), upload: async () => assert.fail('no second copy'),
  });
  await media.attach({ documentId: 'doc', markers });
  assert.deepEqual(markers.m.note.media.map((item) => item.id), ['p1']);
  assert.deepEqual(markers.m.suiteWalkBaseline.media, ['p1']);
});

test('a device\'s video is on the device, by reference to the walk\'s own file', async () => {
  const [video] = walkVideos({
    floors: [{ nodes: [{ id: 'n1', suite_device_id: 'd1', node_type_id: 't', title: 'Camera 2' }] }],
    mediaAssets: [{ id: 'v9', kind: 'video', node_id: 'n1', storage_path: 'u/w/v9.mov' }, { id: 'p', kind: 'photo', node_id: 'n1', storage_path: 'u/w/p.jpg' }],
  });
  assert.deepEqual(video, { key: 'v9', file: 'u/w/v9.mov', caption: 'Camera 2', suiteId: 'd1', kind: 'video' });
  const brought = async (input) => {
    const markers = { a: { id: 'a', suiteId: 'd1' } };
    await (await openDeviceMedia({ read: async () => assert.fail('no second copy'), upload: async () => assert.fail('no second copy'), ...input })).attach({ documentId: 'doc', markers });
    return markers.a.note.media.map(({ id, kind, mime, bucket, path }) => ({ id, kind, mime, bucket, path }));
  };
  const kept = [{ id: 'walkthru-video-v9', kind: 'video', mime: 'video/quicktime', bucket: 'walkthrough-assets', path: 'u/w/v9.mov' }];
  assert.deepEqual(await brought({ supabase: {}, recordings: [video], fromWalk: true }), kept);
  // The same walk as a job file.
  const recordings = jobRecordings({ items: [], media: [{ mediaId: 'v9', kind: 'video', file: 'media/v9.mov', suiteId: 'd1', source: { app: 'walkthru', nativeId: 'v9' } }] });
  const supabase = { schema: () => ({ from: () => ({ select: () => ({ in: async () => ({ data: [{ id: 'v9', storage_path: 'u/w/v9.mov' }] }) }) }) }) };
  assert.deepEqual(await brought({ supabase, projectId: 'p', recordings }), kept);
});

test('the Project is read once: its files\' markers and the Templates on them', async () => {
  const rows = {
    documents: [{ id: 'd1', name: 'A.pdf' }, { id: 'd2', name: 'B.pdf' }],
    annotation_snapshots: [{ document_id: 'd1' }], annotation_updates: [], document_templates: [{ document_id: 'd1', template_id: 't1' }],
  };
  const from = (table) => {
    const query = { then: (resolve) => resolve({ data: rows[table], error: null }) };
    for (const key of ['select', 'eq', 'is', 'in', 'order', 'limit']) query[key] = () => query;
    // The versions each file had before: d0 became d1, d1b became d0.
    query.not = () => ({ then: (resolve) => resolve({ data: [{ id: 'd1b', superseded_by: 'd0' }, { id: 'd0', superseded_by: 'd1' }, { id: 'x', superseded_by: 'gone' }], error: null }) });
    return query;
  };
  const opened = [];
  const here = await readProjectFiles({ supabase: { from }, projectId: 'p', openDoc: async (id) => {
    opened.push(id);
    return { getSurveyMarkers: () => ({ a: marker('d1', 1) }), getMeta: () => null, destroy() {} };
  } });
  assert.deepEqual(opened, ['d1']);
  assert.equal(here.files[0].markers.a.suiteId, 'd1');
  assert.deepEqual([...here.linkedTemplates], [['t1', 'd1']]);
  assert.deepEqual(here.files.map(({ earlierIds }) => earlierIds), [['d1b', 'd0'], undefined]);
});

test('a new try takes the last failure off the screen', () => {
  // It tries again by itself when the signal is back, so nobody presses Retry on the old message.
  const home = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(home, /dismissToast\(SHARED_JOB_FAILED\);\s*const importing = showToast\('Importing the shared job…', 'info', \{ duration: 0 \}\);/);
  // And "Importing…" never stands beside what came of it.
  assert.match(home, /receive\(\)\.catch\(\(error\) => \{\s*dismissToast\(importing\);/);
  assert.match(home, /failureWords\('Could not import the shared job\.', error\), 'error', \{\s*id: SHARED_JOB_FAILED,/);
});
