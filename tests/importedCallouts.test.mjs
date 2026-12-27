// KAL-975: a callout that came with a PDF (another app's, or one Survey wrote)
// keeps its leader line, and leaves the file only when Survey's copy replaces it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { importAnnotationsFromPdf } from '../src/utils/pdfAnnotationImporter.js';
import { importedObjectsWithCallouts } from '../src/utils/calloutImportAdapter.js';
import { deriveCalloutsFromByPage, projectCalloutsIntoByPage } from '../src/utils/calloutAnnotationBridge.js';
import {
  savePDFWithAnnotationsPdfLib,
  savePDFWithFlattenedRegularAnnotationsForPrint,
} from '../src/utils/pdfAnnotationsPdfLib.js';

const SIZES = { 1: { width: 400, height: 300 } };
const quiet = async (run) => {
  const log = console.log; const info = console.info;
  console.log = () => {}; console.info = () => {};
  try { return await run(); } finally { console.log = log; console.info = info; }
};
const fileOf = (bytes) => ({ name: 'a.pdf', arrayBuffer: async () => bytes.slice().buffer });

async function acrobatCalloutPdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const ref = doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'FreeText', IT: 'FreeTextCallout', F: 4,
    Rect: [40, 80, 300, 220], RD: [160, 60, 10, 10], CL: [50, 90, 120, 90, 200, 160], LE: 'OpenArrow',
    C: [1, 1, 1], DA: PDFString.of('1 0 0 rg /Helv 10 Tf'), BS: { W: 1.5 }, Contents: PDFString.of('Check here'),
  }));
  page.node.set(PDFName.of('Annots'), doc.context.obj([ref]));
  return doc.save({ useObjectStreams: false });
}

async function openInApp(bytes) {
  const task = pdfjsLib.getDocument({ data: bytes.slice(), disableWorker: true, verbosity: 0 });
  const pdf = await task.promise;
  const result = await quiet(() => importAnnotationsFromPdf(pdf, { rawPdfBytes: bytes }));
  await task.destroy();
  return { 1: { objects: importedObjectsWithCallouts(result.annotationsByPage[1]?.objects, result.calloutsByPage?.[1], 1, SIZES[1], result.calloutStackByPage?.[1]) } };
}
const exportAnnotated = async (bytes, byPage, extra = {}) => new Uint8Array(await quiet(() => savePDFWithAnnotationsPdfLib(
  fileOf(bytes), byPage, SIZES, null, { returnBytes: true, callouts: deriveCalloutsFromByPage(byPage), ...extra },
)));
const annots = async (bytes) => {
  const doc = await PDFDocument.load(bytes);
  const list = doc.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  return (list?.asArray() || []).map((ref) => doc.context.lookup(ref, PDFDict));
};
const subtypes = async (bytes) => (await annots(bytes)).map((d) => d.get(PDFName.of('Subtype')).decodeText()).sort();
const moved = (byPage) => {
  const callouts = deriveCalloutsFromByPage(byPage)
    .map((c) => ({ ...c, textBoxPosition: { ...c.textBoxPosition, x: c.textBoxPosition.x + 0.1 } }));
  return projectCalloutsIntoByPage(byPage, callouts, SIZES);
};

test('a callout from another app becomes a Survey callout with its leader and arrowhead', async () => {
  const [callout] = deriveCalloutsFromByPage(await openInApp(await acrobatCalloutPdf()));
  assert.equal(callout.text, 'Check here');
  assert.deepEqual(callout.arrowTip, { x: 50 / 400, y: 210 / 300 });
  assert.deepEqual(callout.knee, { x: 120 / 400, y: 210 / 300 });
  assert.equal(callout.style.arrowheadStyle, 'vShape');
  assert.equal(callout.style.fontColor, '#ff0000');
});

test('untouched, the PDF keeps its own callout; moved, Survey\'s copy replaces it', async () => {
  const bytes = await acrobatCalloutPdf();
  const byPage = await openInApp(bytes);
  const [kept, ...rest] = await annots(await exportAnnotated(bytes, byPage));
  assert.equal(rest.length, 0);
  assert.ok(kept.get(PDFName.of('CL')), 'the leader is still there');
  // Leader line, arrow line and text box; the old callout is gone.
  assert.deepEqual(await subtypes(await exportAnnotated(bytes, moved(byPage))), ['FreeText', 'Line', 'Line']);
});

test('a flattened copy draws the callout once and leaves no annotation', async () => {
  const bytes = await acrobatCalloutPdf();
  const byPage = await openInApp(bytes);
  const out = await quiet(() => savePDFWithFlattenedRegularAnnotationsForPrint(fileOf(bytes), byPage, SIZES, {
    returnBytes: true, actionType: 'pdf-export-flattened', callouts: deriveCalloutsFromByPage(byPage), screenAnnotationsByPage: byPage,
  }));
  assert.deepEqual(await subtypes(new Uint8Array(out)), []);
});

test('Survey\'s own callout comes back from its export, and is replaced or removed as one piece', async () => {
  const blank = await PDFDocument.create();
  blank.addPage([400, 300]);
  const source = await blank.save();
  const drawn = projectCalloutsIntoByPage({ 1: { objects: [] } }, [{
    id: 'c-1', pageNumber: 1, arrowTip: { x: 0.1, y: 0.8 }, knee: { x: 0.3, y: 0.7 },
    textBoxPosition: { x: 0.5, y: 0.2 }, textBoxWidth: 0.3, textBoxHeight: 0.2, text: 'Hi', style: {},
  }], SIZES);
  const exported = await exportAnnotated(source, drawn);
  const parts = await subtypes(exported);
  assert.deepEqual(parts, ['FreeText', 'Line', 'Line']);

  const reopened = await openInApp(exported);
  const [callout] = deriveCalloutsFromByPage(reopened);
  assert.equal(callout.id, 'c-1');
  assert.deepEqual(await subtypes(await exportAnnotated(exported, reopened)), parts, 'not written twice');
  assert.deepEqual(await subtypes(await exportAnnotated(exported, moved(reopened))), parts, 'the old parts are replaced');
  const root = reopened[1].objects[0];
  assert.deepEqual(await subtypes(await exportAnnotated(exported, { 1: { objects: [] } }, {
    deletedPdfAnnotations: [{ pageNumber: 1, pdfAnnotationId: root.pdfAnnotationId, pdfAnnotationType: root.pdfAnnotationType }],
  })), [], 'a deleted callout takes its leader with it');
});

test('an Acrobat text box keeps the border only its appearance draws', async () => {
  const { readFileSync } = await import('node:fs');
  const bytes = new Uint8Array(readFileSync(new URL('../debug/fixtures/e2e/acrobat-authored-annotations.pdf', import.meta.url)));
  const doc = await pdfjsLib.getDocument({ data: bytes.slice(), disableWorker: true, verbosity: 0 }).promise;
  const imported = await quiet(() => importAnnotationsFromPdf(doc, { rawPdfBytes: bytes }));
  const box = imported.annotationsByPage[1].objects.find((o) => o.type === 'textbox');
  assert.equal(box.strokeWidth, 1);
  assert.equal(box.stroke, '#000000');
});

test('a text box on a turned page keeps its own width and turns with the page', async () => {
  const { readFileSync } = await import('node:fs');
  const bytes = new Uint8Array(readFileSync(new URL('../debug/fixtures/e2e/prog-04-rotated-pages.pdf', import.meta.url)));
  const doc = await pdfjsLib.getDocument({ data: bytes.slice(), disableWorker: true, verbosity: 0 }).promise;
  const imported = await quiet(() => importAnnotationsFromPdf(doc, { rawPdfBytes: bytes }));
  const boxes = [1, 2, 3, 4].map((page) => imported.annotationsByPage[page].objects.find((o) => o.type === 'textbox'));
  assert.deepEqual(boxes.map((box) => Math.abs(Number(box.angle) || 0)), [0, 90, 180, 90]);
  assert.equal(new Set(boxes.map((box) => box.width)).size, 1, 'the wrap width is the same on every page');
});

test('an arrow keeps the size of its head through an export and back', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([400, 300]);
  const arrow = {
    id: 'a1', type: 'line', tool: 'arrow', left: 50, top: 50, width: 100, height: 60, x1: -50, y1: -30, x2: 50, y2: 30,
    stroke: '#ff0000', strokeWidth: 2, data: { id: 'a1', arrowheadStyle: 'vShape', lineEndingSet: 'drawboard', hatch: { pattern: 'grid' } },
  };
  const classic = { ...arrow, id: 'a2', top: 150, data: { id: 'a2', arrowheadStyle: 'vShape' } };
  const bytes = new Uint8Array(await quiet(async () => savePDFWithAnnotationsPdfLib(
    fileOf(await doc.save()), { 1: { objects: [arrow, classic] } }, SIZES, null, { returnBytes: true },
  )));
  const pdf = await pdfjsLib.getDocument({ data: bytes.slice(), disableWorker: true, verbosity: 0 }).promise;
  const imported = await quiet(() => importAnnotationsFromPdf(pdf, { rawPdfBytes: bytes }));
  const back = Object.fromEntries(imported.annotationsByPage[1].objects.map((o) => [o.data.id, o.data]));
  assert.equal(back.a1.lineEndingSet, 'drawboard');
  assert.deepEqual(back.a1.hatch, { pattern: 'grid' });
  assert.equal(back.a2.lineEndingSet, undefined, 'a classic arrow stays classic');
});

test('Survey\'s own callout comes back between the marks it lay between', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([400, 300]);
  const blank = await doc.save();
  const box = (id, left) => ({ type: 'rect', id, left, top: 40, width: 60, height: 40, stroke: '#ff0000', strokeWidth: 1, fill: '#ffffff', data: { id } });
  const [callout] = (await openInApp(await acrobatCalloutPdf()))[1].objects;
  const own = projectCalloutsIntoByPage({ 1: { objects: [] } }, deriveCalloutsFromByPage({ 1: { objects: [callout] } })
    .map(({ pdfAnnotationId, pdfImportSignature, ...c }) => ({ ...c, id: 'callout-own', isPdfImported: false })), SIZES)[1].objects[0];
  const kinds = (byPage) => byPage[1].objects.map((o) => o.id || o.data?.id);
  const byPage = { 1: { objects: [box('under', 60), own, box('over', 120)] } };
  assert.deepEqual(kinds(await openInApp(await exportAnnotated(blank, byPage))), kinds(byPage));
});
