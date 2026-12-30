// A file Survey exported holds a copy of every mark. When that file is the
// document's own (uploaded as a new version), each mark must go out once, and
// a mark deleted here must not go out at all. The same for a page duplicated
// in Survey: its marks are new ones, and the page's copy in the file is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDict, PDFDocument, PDFName, PDFString, decodePDFRawStream } from 'pdf-lib';
import {
  buildPrintableRegularAnnotationPayload,
  savePDFWithAnnotationsPdfLib,
  savePDFWithFlattenedRegularAnnotationsForPrint,
  withoutNativeCopies,
} from '../src/utils/pdfAnnotationsPdfLib.js';
import { importAnnotationsFromPdf } from '../src/utils/pdfAnnotationImporter.js';
import { mutatePdfPages } from '../src/utils/pdfPageMutation.js';
import { transformPageState } from '../src/utils/pageAnnotationReindex.js';
import { createTextMarkupAnnotation } from '../src/utils/pdfTextMarkup.js';
import { calloutToAnnotationObject, deriveCalloutsFromByPage } from '../src/utils/calloutAnnotationBridge.js';
import { PDF_APP_ANNOTATION_METADATA_KEY, PDF_APP_LAYER_STATE_KEY } from '../src/utils/pdfAppAnnotationMetadata.js';
import { importedObjectsWithCallouts } from '../src/utils/calloutImportAdapter.js';
import { selectEmbeddedImportObjects } from '../src/utils/embeddedImportGate.js';

const SIZE = { width: 612, height: 792 };
const plain = (value) => JSON.parse(JSON.stringify(value));
const fileOf = (bytes) => ({ name: 'plan.pdf', arrayBuffer: async () => Uint8Array.from(bytes).buffer });
const inNode = async (run) => { const was = globalThis.window; globalThis.window = {}; try { return await run(); } finally { globalThis.window = was; } };
const sizes = (count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, SIZE]));

const blank = async () => { const doc = await PDFDocument.create(); doc.addPage([SIZE.width, SIZE.height]); return doc.save(); };
const annotated = (bytes, annotationsByPage, options = {}) => inNode(async () => new Uint8Array(await savePDFWithAnnotationsPdfLib(
  fileOf(bytes), plain(annotationsByPage), sizes(3), null, { returnBytes: true, actionType: 'pdf-export', documentId: 'doc', callouts: deriveCalloutsFromByPage(plain(annotationsByPage)), ...options },
)));
const flattened = (bytes, annotationsByPage, options = {}) => inNode(async () => {
  const payload = buildPrintableRegularAnnotationPayload({ annotationsByPage: plain(annotationsByPage), callouts: deriveCalloutsFromByPage(plain(annotationsByPage)), surveyMarkers: {}, spaces: [] });
  return new Uint8Array(await savePDFWithFlattenedRegularAnnotationsForPrint(fileOf(bytes), payload.annotationsByPage, sizes(3), {
    returnBytes: true, actionType: 'pdf-export-flattened', documentId: 'doc', callouts: payload.callouts, surveyMarkers: {}, spaces: [],
    printableDiagnostics: payload.diagnostics, screenAnnotationsByPage: plain(annotationsByPage), ...options,
  }));
});

/** The marks in the file, as `<page>:<NM or subtype>`. */
const inFile = async (bytes) => {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().flatMap((page, i) => (page.node.lookup(PDFName.of('Annots'))?.asArray() || []).map((ref) => {
    const dict = doc.context.lookup(ref); const name = dict instanceof PDFDict ? dict.lookup(PDFName.of('NM')) : null;
    return `${i + 1}:${name ? name.decodeText() : dict.get(PDFName.of('Subtype'))}`;
  })).sort();
};
/** How many pictures of marks a flattened page paints. */
const painted = async (bytes) => {
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(0).node.Contents(); const list = contents?.asArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents].filter(Boolean);
  return list.map((stream) => new TextDecoder('latin1').decode(decodePDFRawStream(stream).decode())).join('\n').length;
};
const readIn = async (bytes) => {
  const task = pdfjsLib.getDocument({ data: Uint8Array.from(bytes), disableWorker: true, verbosity: 0 });
  try { return await importAnnotationsFromPdf(await task.promise, { rawPdfBytes: Uint8Array.from(bytes) }); } finally { await task.destroy(); }
};

const box = (id, left) => ({ id, type: 'rect', left, top: 120, width: 60, height: 40, stroke: '#c42747', strokeWidth: 2, fill: 'transparent', data: { id } });
const MARKS = [
  box('box-a', 60), box('box-b', 160),
  createTextMarkupAnnotation({ id: 'words', pageNumber: 1, selectionGroupId: 'g', markupType: 'highlight', selectedText: 'pump', quads: [{ x1: 100, y1: 300, x2: 200, y2: 300, x3: 100, y3: 312, x4: 200, y4: 312 }], color: '#ffcc00', opacity: 0.5 }),
  { id: 'count', type: 'circle', left: 100, top: 500, radius: 12, fill: '#c42747', stroke: '#ffffff', strokeWidth: 1.5, data: { type: 'counter', id: 'count', displayNumber: 1, pointerAngle: 225 } },
  calloutToAnnotationObject({ id: 'note', pageNumber: 1, text: 'Look here', arrowTip: { x: 0.1, y: 0.7 }, knee: { x: 0.2, y: 0.75 }, textBoxPosition: { x: 0.3, y: 0.7 }, textBoxWidth: 0.2, textBoxHeight: 0.05, style: { borderColor: '#c42747', fontColor: '#111111', fontSize: 12, lineThickness: 2 } }, SIZE),
].filter(Boolean);
const DONE = { importedAt: 'then' };

test('after an export comes back as the document\'s own file, each mark goes out once and a deleted one not at all', async () => {
  const first = await annotated(await blank(), { 1: { objects: MARKS } });
  const once = await inFile(first);
  assert.deepEqual(['box-a', 'box-b', 'words', 'count', 'note'].filter((id) => !once.some((name) => name.includes(id))), []);

  const all = { 1: { objects: MARKS } };
  assert.deepEqual(await inFile(await annotated(first, all, { documentMarks: { annotationsByPage: all, importMarker: DONE } })), once);

  const left = { 1: { objects: MARKS.filter((mark) => mark.id !== 'box-a' && mark.id !== 'words') } };
  const after = await inFile(await annotated(first, left, { documentMarks: { annotationsByPage: left, importMarker: DONE } }));
  assert.deepEqual(after, once.filter((name) => !/box-a|words/.test(name)));

  // Nothing left: nothing goes out. A mark on a hidden layer stays out too.
  assert.deepEqual(await inFile(await annotated(first, {}, { documentMarks: { annotationsByPage: {}, importMarker: DONE } })), []);
  assert.deepEqual(await inFile(await annotated(first, {}, { documentMarks: { annotationsByPage: all, importMarker: null } })), []);

  // Flattened: the same drawing as from the plain file. Send: no copies in the PDF.
  assert.equal(await painted(await flattened(first, left, { documentMarks: { annotationsByPage: left, importMarker: DONE } })), await painted(await flattened(await blank(), left)));
  assert.deepEqual(await inFile(await withoutNativeCopies(first, { annotationsByPage: left, importMarker: DONE })), []);
});

test('the file\'s copy stays when it is the mark: read in from the file, or not read yet', async () => {
  const first = await annotated(await blank(), { 1: { objects: MARKS } });
  const once = await inFile(first);
  const back = await readIn(first);
  const read = { 1: { objects: selectEmbeddedImportObjects(importedObjectsWithCallouts(back.annotationsByPage[1].objects, back.calloutsByPage[1], 1, SIZE), 1) } };
  assert.equal(read[1].objects.length, MARKS.length);
  assert.ok(read[1].objects.every((mark) => mark.isPdfImported || mark.pdfAnnotationId));
  assert.deepEqual(await inFile(await annotated(first, read, { documentMarks: { annotationsByPage: read, importMarker: DONE } })), once);
  // Not read in yet, or a page that could not be read: the file keeps its marks.
  assert.deepEqual(await inFile(await annotated(first, {}, { documentMarks: { annotationsByPage: {}, importMarker: null } })), once);
  assert.deepEqual(await inFile(await annotated(first, {}, { documentMarks: { annotationsByPage: {}, importMarker: { ...DONE, incompletePages: [1] } } })), once);
});

test('a page duplicated in Survey sends each of its marks once', async () => {
  // Two boxes from another app: no Survey key on them.
  const doc = await PDFDocument.load(await annotated(await blank(), { 1: { objects: [box('one', 60), box('two', 160)] } }));
  doc.getPage(0).node.lookup(PDFName.of('Annots')).asArray().forEach((ref, i) => { const dict = doc.context.lookup(ref); dict.delete(PDFName.of(PDF_APP_ANNOTATION_METADATA_KEY)); dict.set(PDFName.of('NM'), PDFString.of(`theirs-${i}`)); });
  doc.catalog.delete(PDFName.of(PDF_APP_LAYER_STATE_KEY));
  const theirs = await doc.save();
  const read = { 1: { objects: selectEmbeddedImportObjects((await readIn(theirs)).annotationsByPage[1].objects, 1) } };
  assert.equal(read[1].objects.length, 2);
  let next = 0;
  const step = { type: 'duplicate', page: 1 };
  const bytes = await mutatePdfPages(Uint8Array.from(theirs).buffer, step);
  const { annotationsByPage } = transformPageState({ annotationsByPage: plain(read), surveyMarkers: {}, annotations: {}, pageTransformations: {} }, step, { createId: () => `new-${(next += 1)}` });
  const out = await inFile(await annotated(bytes, annotationsByPage, { documentMarks: { annotationsByPage, importMarker: DONE } }));
  assert.equal(out.filter((name) => name.startsWith('1:')).length, 2);
  assert.equal(out.filter((name) => name.startsWith('2:')).length, 2, out.join(' '));
});
