// A mark that goes out in Survey's job file (.kvjob) and comes back into a new
// document looks as it did: the file used to carry only shape, points, words
// and colour. The base fields Plot reads stay as they were.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import {
  buildBoundaryShapeCommitJSON, buildFreehandCommitJSON, buildLineCommitJSON, buildPolyShapeCommitJSON,
} from '../src/utils/annotationCreationCommit.js';
import { buildNewTextCommitJSON } from '../src/utils/textEditCommit.js';
import { calloutToAnnotationObject } from '../src/utils/calloutAnnotationBridge.js';
import { createTextMarkupAnnotation } from '../src/utils/pdfTextMarkup.js';
import { buildLinkMark } from '../src/utils/linkTool.js';
import { insertedImageItem } from '../src/utils/insertedImage.js';
import { stickyNoteItem } from '../src/utils/stickyNote.js';
import { withMarkLock } from '../src/utils/markLock.js';
import { surveyMarkups } from '../src/suite/surveyMarkup.js';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { exportSurveyJob } from '../src/suite/surveyJobExport.js';
import { jobToWalk, openJobFile } from '../src/suite/jobPackage.js';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { arrivalWords } from '../src/suite/suiteArrival.js';
import { ownDocumentOf } from '../src/suite/jobSheets.js';

const look = {
  strokeColor: '#12ab34', strokeOpacity: 60, strokeWidth: 5, fillColor: '#ffcc00', fillOpacity: 30,
  lineBorderStyle: 'dashed', arrowheadStyle: 'openCircle', cloudIntensity: 3,
};
const scale = { ptPerUnit: 18, unit: 'ft', label: '1/4" = 1\'' };
const more = (object, extra) => ({ ...object, ...extra, data: { ...object.data, ...extra.data } });
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function everyKind() {
  const box = (id, extra = {}) => buildBoundaryShapeCommitJSON({ ...look, tool: 'rect', id, start: { x: 100, y: 100 }, end: { x: 220, y: 160 }, ...extra });
  const pen = (id, extra) => buildFreehandCommitJSON({ ...look, id, tool: 'pen', points: [{ x: 30, y: 30 }, { x: 60, y: 45 }, { x: 90, y: 35 }, { x: 130, y: 60 }], ...extra });
  return [
    more(box('rect'), { angle: 30, data: { hatch: { pattern: 'grid' }, subject: 'Wall', note: 'Check this', groupId: 'g1' } }),
    box('ellipse', { tool: 'ellipse' }),
    more(box('turned-ellipse', { tool: 'ellipse' }), { angle: 20 }),
    box('cloud', { lineBorderStyle: 'cloud' }),
    buildLineCommitJSON({ ...look, tool: 'line', id: 'line', start: { x: 10, y: 20 }, end: { x: 210, y: 90 } }),
    // Runs off the page on every side it can.
    more(buildLineCommitJSON({ ...look, tool: 'line', id: 'off', start: { x: -40, y: 390 }, end: { x: 650, y: 470 } }), { data: { midpoint: { x: 300, y: 480 } } }),
    box('off-box', { start: { x: 560, y: -30 }, end: { x: 660, y: 40 } }),
    buildLineCommitJSON({ ...look, tool: 'arrow', id: 'arrow', start: { x: 210, y: 90 }, end: { x: 10, y: 20 }, arrowStartStyle: 'diamond', lineBorderStyle: 'solid' }),
    more(buildLineCommitJSON({ ...look, tool: 'line', id: 'bent', start: { x: 10, y: 20 }, end: { x: 210, y: 20 }, endingSet: 'drawboard' }), {
      data: { midpoint: { x: 110, y: 80 }, measure: { kind: 'length', scale, dim: { leader: 12 } } },
    }),
    more(buildPolyShapeCommitJSON({ ...look, tool: 'polygon', id: 'area', points: [{ x: 50, y: 50 }, { x: 150, y: 60 }, { x: 90, y: 140 }] }), {
      data: { measure: { kind: 'area', scale } },
    }),
    buildPolyShapeCommitJSON({ ...look, tool: 'polyline', id: 'curve', curve: true, points: [{ x: 50, y: 50 }, { x: 150, y: 60 }, { x: 90, y: 140 }] }),
    pen('pen', { strokeOpacity: 100 }),
    pen('highlighter', { tool: 'highlighter', highlightColor: 'rgba(255, 220, 0, 0.4)', strokeWidth: 12 }),
    pen('tape', { tool: 'tape', strokeOpacity: 100 }),
    more(buildNewTextCommitJSON({
      text: 'Pull box\nhere', left: 40, top: 200, innerWrapWidth: 120, naturalInnerHeight: 40, lineCount: 2, fill: 'rgba(10, 20, 30, 0.8)',
      stroke: '#aa0000', strokeWidth: 3, backgroundColor: 'rgba(250, 240, 230, 0.5)', strokeDashArray: [2, 4],
      style: { fontSize: 18, fontFamily: 'Times New Roman', fontWeight: 'bold', fontStyle: 'italic', underline: true, textAlign: 'right', verticalAlign: 'middle' },
    }), { angle: 15, id: 'text', data: { id: 'text' } }),
    calloutToAnnotationObject({
      id: 'callout', pageNumber: 1, text: 'Door 12', arrowTip: { x: 0.1, y: 0.6 }, knee: { x: 0.3, y: 0.5 },
      textBoxPosition: { x: 0.4, y: 0.4 }, textBoxWidth: 0.2, textBoxHeight: 0.1,
      style: { borderColor: '#3344ff', lineColor: '#3344ff', borderOpacity: 0.7, lineThickness: 3, lineStyle: 'dotted', arrowheadStyle: 'openCircle', fillColor: '#eeffee', fillOpacity: 0.6, fontColor: '#112233', fontSize: 15, fontFamily: 'Arial', bold: true, textAlign: 'center' },
    }, { width: 600, height: 400 }),
    ...['highlight', 'underline', 'strikeout', 'squiggly'].map((markupType) => createTextMarkupAnnotation({
      id: markupType, pageNumber: 1, markupType, selectedText: 'fire alarm', color: '#33aa55', opacity: 0.5, overlapMode: 'uniform',
      quads: [{ x1: 100, y1: 100, x2: 200, y2: 100, x3: 100, y3: 112, x4: 200, y4: 112 }, { x1: 100, y1: 120, x2: 150, y2: 120, x3: 100, y3: 132, x4: 150, y4: 132 }],
    })),
    buildLinkMark({ id: 'link', box: { x: 300, y: 50, width: 60, height: 20 }, link: { kind: 'url', href: 'https://example.com/' }, style: 'underline', color: '#7C3AED' }),
    buildLinkMark({ id: 'page-link', box: { x: 300, y: 80, width: 60, height: 20 }, link: { kind: 'page', page: 1 } }),
    buildLinkMark({ id: 'area-link', box: { x: 300, y: 110, width: 60, height: 20 }, link: { kind: 'area', page: 1, rect: { x: 10, y: 20, width: 100, height: 50 } } }),
    more(insertedImageItem({ src: PNG, pixelWidth: 100, pixelHeight: 50, id: 'image' }).payload.items[0].object, { left: 400, top: 300, angle: 10, opacity: 0.7 }),
    more(stickyNoteItem({ text: 'Ask the owner', color: '#ffd54f', id: 'note' }).payload.items[0].object, { left: 20, top: 350 }),
    {
      type: 'circle', id: 'counter', left: 484, top: 184, radius: 16, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 1.5,
      strokeUniform: true, hasControls: false, lockScalingX: true, lockScalingY: true, lockRotation: true,
      data: { id: 'counter', type: 'counter', createdAt: 5, seriesId: 's1', seriesStart: 4, seriesName: 'Doors', displayNumber: 4, pointerAngle: 45, numberColor: '#000000' },
    },
  ];
}

function roundTrip(objects, page, { onto = {}, meta = {} } = {}) {
  const where = { pageId: 'doc:1', page, pageIdOf: (n) => (n === 1 ? 'doc:1' : undefined), pageAt: (n) => (n === 1 ? page : null), scale, layerName: (id) => ({ l1: 'Demo' })[id] };
  const markups = JSON.parse(JSON.stringify(surveyMarkups({ objects }, where)));
  let byPage = onto;
  const { marks: added } = importJobMarkups({
    handle: { getByPage: () => byPage, applyByPage: (all) => { byPage = all; }, getMeta: (key) => meta[key], setMeta: (key, value) => { meta[key] = value; } },
    floor: { markups: markups.map((mark) => ({ mark, pageNumber: 1, linkPage: mark.link?.pageId ? 1 : undefined })) },
    pageSize: () => page, jobId: 'job', newId: () => globalThis.crypto.randomUUID(),
  });
  return { markups, added, objects: byPage[1]?.objects || [], meta };
}

// Everything that shows, or that the mark is read by. What is left out is told apart below.
const seen = (object) => {
  // Ink is compared by its middle line: the edge round it is worked out from that again.
  const { id: _id, version: _version, pageNumber: _page, path: _path, polygons: _polygons, ...rest } = object;
  const strip = ({ id: _i, legacyNormalizedCoords: _c, legacyCallout, selectionGroupId: _s, strokeRenderContract: _r, lineEndingSet: _e, ...data }) => ({
    ...data, ...(legacyCallout ? { callout: { ...legacyCallout, id: 0 } } : {}),
  });
  return { ...rest, data: strip(object.data || {}) };
};

// #AA0000 and rgba(170, 0, 0, 1) are one colour.
const paint = (value) => {
  const [, r, g, b] = (typeof value === 'string' && value.match(/^rgba\((\d+), (\d+), (\d+), 1\)$/)) || [];
  return b ? `#${[r, g, b].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : value;
};

const differences = (was, now, path = '') => {
  if (typeof was === 'number' && typeof now === 'number') return Math.abs(was - now) < 0.03 ? [] : [`${path}: ${was} -> ${now}`];
  if (was && now && typeof was === 'object' && typeof now === 'object') {
    return [...new Set([...Object.keys(was), ...Object.keys(now)])].flatMap((key) => differences(was[key], now[key], `${path}.${key}`));
  }
  return paint(was) === paint(now) || [was, now].every((v) => v == null || v === false || v === 'none') ? [] : [`${path}: ${JSON.stringify(was)} -> ${JSON.stringify(now)}`];
};

for (const page of [{ width: 600, height: 400, rotation: 0 }, { width: 600, height: 400, rotation: 90 }]) {
  test(`every kind of mark comes back as it was (page turned ${page.rotation})`, () => {
    const was = JSON.parse(JSON.stringify(everyKind()));
    const { objects: now, added, markups } = roundTrip(was, page);
    assert.equal(added, was.length, markups.map((m) => m.shape).join());
    const wrong = was.flatMap((object, i) => differences(seen(object), seen(JSON.parse(JSON.stringify(now[i])))).map((line) => `${object.id} ${line}`));
    assert.deepEqual(wrong, []);
  });
}

test('a job file opened on its own document adds nothing', () => {
  const page = { width: 600, height: 400, rotation: 0 };
  const objects = everyKind();
  const { added, objects: now } = roundTrip(objects, page, { onto: { 1: { objects } } });
  assert.equal(added, 0);
  assert.equal(now.length, objects.length);
});

test('a mark comes back on its layer, by name', () => {
  const page = { width: 600, height: 400, rotation: 0 };
  const [first, second] = everyKind();
  const { objects: [on, off], meta } = roundTrip([{ ...first, layerId: 'l1' }, second], page);
  assert.equal(meta.annotationLayers.layers.find(({ id }) => id === on.layerId).name, 'Demo');
  assert.equal(off.layerId, undefined);
});

const redact = (id, x) => createTextMarkupAnnotation({
  id, pageNumber: 1, markupType: 'redact', selectedText: 'secret code', color: '#000000',
  quads: [{ x1: x, y1: 100, x2: x + 100, y2: 100, x3: x, y3: 120, x4: x + 100, y4: 120 }],
});

async function sendAndOpen(document, { cut } = {}) {
  const page = { width: 600, height: 400, rotation: 0 };
  const file = await exportSurveyJob({
    project: { id: 'p1', name: 'Job' }, documents: [{ id: 'doc', name: 'Plan.pdf' }],
    readDocument: async () => ({ pdf: new Blob(['whole']), markers: {}, ...document }),
    pageSizes: async () => (n) => (n === 1 ? page : null), categoryOf: () => ({}), cut,
  });
  const { manifest, zip } = await openJobFile(await file.arrayBuffer());
  return { manifest, zip, walk: jobToWalk(manifest, null) };
}

test('what a redaction hides is cut from the page and leaves in no mark', async () => {
  const cuts = [];
  const under = buildBoundaryShapeCommitJSON({ ...look, tool: 'rect', id: 'under', start: { x: 110, y: 105 }, end: { x: 150, y: 115 } });
  const clear = buildBoundaryShapeCommitJSON({ ...look, tool: 'rect', id: 'clear', start: { x: 10, y: 300 }, end: { x: 50, y: 340 } });
  const { manifest, zip } = await sendAndOpen({ annotationsByPage: { 1: { objects: [under, redact('r', 100), clear] } } }, {
    cut: async (bytes, pages) => { cuts.push(...pages); return new TextEncoder().encode('cut'); },
  });
  assert.deepEqual(manifest.annotations.map(({ id }) => id), ['clear']);
  assert.equal(cuts[0].pageNumber, 1);
  assert.equal(cuts[0].boxes.length, 1);
  assert.equal(await zip.file(manifest.pages[0].file).async('string'), 'cut');
  assert.doesNotMatch(JSON.stringify(manifest), /secret/);
  await assert.rejects(sendAndOpen({ annotationsByPage: { 1: { objects: [redact('r', 100)] } } }, { cut: async () => { throw new Error('no'); } }));
});

test("a page's plan scale goes out and is set on a page that has none", async () => {
  const { manifest, walk } = await sendAndOpen({ measureScales: { all: scale, pages: {} } });
  assert.deepEqual(manifest.pages[0].scale, scale);
  assert.equal(manifest.pages[0].inPerRealIn, 1 / 48);
  const bring = (markups, meta = {}) => {
    const done = importJobMarkups({ handle: { getByPage: () => ({}), getMeta: (key) => meta[key], setMeta: (key, value) => { meta[key] = value; } }, floor: { markups }, pageSize: () => null, jobId: 'j', newId: () => 'x' });
    return [done.scales, meta.measureScales?.pages?.[1] || meta.measureScales?.all];
  };
  assert.deepEqual(bring(walk.floors[0].markups), [1, scale]);
  const own = { ptPerUnit: 9, unit: 'ft', label: '1/8" = 1\'' };
  assert.deepEqual(bring(walk.floors[0].markups, { measureScales: { all: own, pages: {} } }), [0, own]);
  // Plot says it as paper inches to a real inch.
  const [, plot] = bring([{ mark: { shape: 'pageScale', inPerRealIn: 1 / 256 }, pageNumber: 1 }]);
  assert.deepEqual([plot.label, plot.ptPerUnit], ['3/64" = 1\'', 3.375]);
});

test("checklist answers land on the Category's own checklist and never over an answer given here", () => {
  const template = { id: 't', modules: [{ id: 'm', categories: [{ id: 'cam', name: 'Camera', checklist: [{ id: 'i1', text: 'Mounted' }, { id: 'i2', text: 'Aimed' }] }] }] };
  const node = {
    id: 'n', node_type_id: 'k', suite_device_id: 's1', title: 'C-1',
    checklist_answers: [{ id: 'i1', selection: 'Y' }, { id: 'old', label: 'aimed', selection: 'N' }, { id: 'x', label: 'Gone', selection: 'Y' }],
  };
  const send = (existingMarkers) => buildWalkMarkers({ nodes: [node], nodeTypes: [{ id: 'k', name: 'Camera' }], template, moduleId: 'm', categoryFor: { k: 'cam' }, existingMarkers, newId: () => 'new' });
  const first = send({});
  assert.deepEqual(first.markers.new.checklistResponses, { i1: { selection: 'Y' }, i2: { selection: 'N' } });
  assert.equal(first.answersLeft, 1);
  const kept = { ...first.markers.new, checklistResponses: { i1: { selection: 'N', note: 'loose' } } };
  assert.deepEqual(send({ new: kept }).markers.new.checklistResponses, { i1: { selection: 'N', note: 'loose' }, i2: { selection: 'N' } });
});

test('the message says what an import really did', () => {
  const words = (result) => arrivalWords({ documents: [{}], drawings: 0, ...result }).text;
  assert.equal(words({}), 'Nothing new: all of it was already here.');
  assert.equal(words({ updated: 5, unchanged: 5 }), 'Nothing new: all of it was already here.');
  assert.equal(words({ updated: 5, unchanged: 3 }), '2 devices updated.');
  assert.equal(words({ updated: 5, unchanged: 5, changed: 1 }), '1 drawing updated.');
  assert.equal(words({ drawings: 1, marks: 7, scales: 1 }), '1 drawing, 7 annotations and 1 page scale added.');
  assert.equal(words({ added: 3, drawings: 1, marks: 1, answersLeft: 2 }), '3 devices added. 1 annotation added. 2 checklist answers had no matching item in the template.');
});

test('a mark that came inside the PDF, or was deleted here, is not left in the PDF of a job file', async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([600, 400]);
  const refs = ['Square', 'Circle', 'Link'].map((Subtype) => {
    const ref = pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype, Rect: [10, 10, 60, 60] }));
    page.node.addAnnot(ref);
    return `${ref.objectNumber}R`;
  });
  const bytes = await pdf.save();
  const mark = (at, pdfAnnotationType) => ({ isPdfImported: true, pdfAnnotationId: refs[at], pdfAnnotationType });
  const { manifest, zip } = await sendAndOpen({ pdf: new Blob([bytes]), native: {
    annotationsByPage: { 1: { objects: [mark(0, 'Square'), mark(2, 'Link')] } }, deletedPdfAnnotations: [{ ...mark(1, 'Circle'), pageNumber: 1 }],
  } });
  const sent = await PDFDocument.load(await zip.file(manifest.pages[0].file).async('uint8array'));
  assert.deepEqual(sent.getPage(0).node.Annots().asArray().map((ref) => String(sent.context.lookup(ref).get(PDFName.of('Subtype')))), ['/Link']);
});

test('a Survey job file finds the document it was made from, whatever marks the PDF held', async () => {
  const make = async (words, annot) => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([600, 400]);
    page.drawRectangle({ x: words, y: 10, width: 50, height: 50 });
    if (annot) page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [10, 10, 60, 60] })));
    return new Blob([await pdf.save()]);
  };
  const id = '0ce48ff5-a37d-4ec7-9f19-503ba5acb36b';
  const documents = [{ id, file_path: 'a.pdf', project_id: 'p' }];
  const find = async (blob, extra = {}) => ownDocumentOf({ floor: { id: `pages/${id}.pdf` }, blob, documents, projectId: 'p', readFile: () => make(10, true), ...extra });
  assert.equal((await find(await make(10, false)))?.id, id);
  assert.equal(await find(await make(20, false)), null);
  assert.equal(await find(await make(10, false), { projectId: 'other' }), null);
  assert.equal(await find(await make(10, false), { documents: [] }), null);
});
