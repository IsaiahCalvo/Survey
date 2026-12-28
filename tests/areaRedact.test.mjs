import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectPendingRedactions } from '../src/utils/permanentPdfRedaction.js';
import { createTextMarkupAnnotation } from '../src/utils/pdfTextMarkup.js';
import { buildTextMarkupGroupCreateTransaction } from '../src/utils/textMarkupGroupTransactions.js';
import { resolveToolBarGroup } from '../src/utils/toolbarRows.js';

const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const boxQuad = ({ left, top, right, bottom }) => ({ x1: left, y1: top, x2: right, y2: top, x3: left, y3: bottom, x4: right, y4: bottom });

test('a dragged box becomes a one-quad redaction the Apply redactions path picks up', () => {
  const box = { left: 40, top: 100, right: 220, bottom: 130 };
  const mark = createTextMarkupAnnotation({ id: 'r1', pageNumber: 1, selectionGroupId: 'g1', markupType: 'redact', selectedText: '', applied: false, quads: [boxQuad(box)] });
  assert.ok(mark, 'a redaction with no words under it is still a mark');
  assert.equal(mark.data.markupType, 'redact');
  assert.deepEqual([mark.left, mark.top, mark.width, mark.height], [40, 100, 180, 30]);
  const tx = buildTextMarkupGroupCreateTransaction({ 1: { objects: [] } }, [mark]);
  assert.equal(tx.created.length, 1);
  assert.equal(tx.nextByPage[1].objects[0].data.applied, false);
  const { count, byPage } = collectPendingRedactions(tx.nextByPage);
  assert.equal(count, 1);
  assert.equal(byPage[1][0].data.quads[0].x2, 220);
});

test('the host maps the box through the page layer and wires into the Text row', () => {
  const host = src('components/AreaRedactHost.jsx');
  assert.match(host, /getScreenCTM/);
  assert.match(host, /pointerMayUseTool\(event\.pointerType\)/, 'Pencil only keeps a finger panning');
  assert.match(src('mobile/MobilePdfViewerChrome.jsx'), /\{ id: 'area-redact', label: 'Redact area', icon: 'areaRedactTool', flag: 'area-redact' \}/, 'phones get it too');
  assert.match(host, /export const boxQuad = /);
  const viewer = src('PDFViewer.jsx');
  assert.match(viewer, /areaRedactEnabled \? \[\{ id: 'area-redact', label: 'Redact area', iconName: 'areaRedactTool' \}\]/);
  const handler = viewer.slice(viewer.indexOf('const handleRedactArea'), viewer.indexOf('const textDragKind'));
  assert.match(handler, /applied: false/);
  assert.match(handler, /commitTextMarkupDocumentTransaction\(transaction,[\s\S]*queuePermanentRedactionConfirmation\(transaction, mark\.data\.id\)/);
  assert.match(viewer, /selectedTextMarkupActionSelection\?\.pendingRedaction && selectedMarkup/);
  assert.match(src('featureFlags.js'), /'area-redact': Object\.freeze\(\{[^}]*stage: 'rollout'/);
  assert.equal(resolveToolBarGroup({ activeTool: 'area-redact' }), 'review');
  const migration = readFileSync(new URL('../supabase/migrations/20261114041000_area_redact_flag.sql', import.meta.url), 'utf8');
  assert.match(migration, /'area-redact', 'off'/);
});

test('unapplied area marks stay hollow in the canvas render spec', async () => {
  const { buildTextMarkupRenderSpec } = await import('../src/utils/textMarkupRenderSpec.js');
  const mark = createTextMarkupAnnotation({
    id: 'area', pageNumber: 1, markupType: 'redact', applied: false,
    quads: [boxQuad({ left: 10, top: 20, right: 80, bottom: 50 })],
  });
  const spec = buildTextMarkupRenderSpec(mark);
  assert.equal(spec.fill, null);
  assert.equal(spec.stroke, '#d0021b');
});

test('area redactions export safely and retain their interior only in the Apply source', async () => {
  const { PDFDocument, PDFName, decodePDFRawStream } = await import('pdf-lib');
  const { savePDFWithAnnotationsPdfLib, savePDFWithFlattenedRegularAnnotationsForPrint } =
    await import('../src/utils/pdfAnnotationsPdfLib.js');
  const source = await PDFDocument.create();
  source.addPage([100, 100]);
  const bytes = await source.save();
  const pdf = { name: 'area.pdf', arrayBuffer: async () => bytes.buffer };
  const mark = createTextMarkupAnnotation({
    id: 'area', pageNumber: 1, markupType: 'redact', applied: false,
    quads: [boxQuad({ left: 10, top: 20, right: 80, bottom: 50 })],
  });
  const annotations = { 1: { objects: [mark] } };
  const sizes = { 1: { width: 100, height: 100 } };
  const exportPdf = async (actionType, input = pdf, marks = annotations) => PDFDocument.load(
    await savePDFWithAnnotationsPdfLib(input, marks, sizes, null, { returnBytes: true, actionType }),
  );
  const redaction = (doc) => doc.getPage(0).node.lookup(PDFName.of('Annots')).asArray()
    .map((ref) => doc.context.lookup(ref))
    .find((dict) => dict.get(PDFName.of('Subtype')) === PDFName.of('Redact'));

  const applySource = await exportPdf('pdf-apply-redactions-source');
  assert.equal(redaction(applySource).get(PDFName.of('IC')).toString(), '[ 0 0 0 ]');
  assert.ok(redaction(applySource).has(PDFName.of('QuadPoints')));
  assert.equal(redaction(await exportPdf('pdf-export')).has(PDFName.of('IC')), false);

  const applyBytes = await applySource.save();
  const imported = await exportPdf('pdf-export', { ...pdf, arrayBuffer: async () => applyBytes.buffer }, {});
  assert.equal(redaction(imported).has(PDFName.of('IC')), false);

  const printed = await PDFDocument.load(await savePDFWithFlattenedRegularAnnotationsForPrint(pdf, annotations, sizes));
  const streams = printed.getPage(0).node.Contents()?.asArray() || [];
  const ink = streams.map((ref) => Buffer.from(decodePDFRawStream(printed.context.lookup(ref)).decode()).toString()).join('');
  // The print pass may add an empty graphics-state wrapper.
  assert.doesNotMatch(ink, /(?:^|\s)(?:S|s|f\*?|B\*?)(?:\s|$)/);
});

test('every shown box is redacted; Cancel takes only its own box away', async () => {
  const { buildTextMarkupIdRemoveTransaction, shownRedactionEntries } = await import('../src/utils/textMarkupGroupTransactions.js');
  const box = (id, extra = {}) => ({ type: 'text-markup', data: { type: 'text-markup', markupType: 'redact', id, selectionGroupId: id, quads: [{}] }, ...extra });
  const byPage = { 1: { objects: [box('a'), { type: 'rect', data: { id: 'r' } }] }, 2: { objects: [box('b'), box('hidden', { off: true })] } };
  assert.deepEqual(shownRedactionEntries(byPage, (mark) => !mark.off).map((e) => e.annotation.data.id), ['a', 'b']);
  const { nextByPage } = buildTextMarkupIdRemoveTransaction(byPage, 'b');
  assert.deepEqual(nextByPage[2].objects.map((o) => o.data.id), ['hidden']);
  assert.equal(nextByPage[1], byPage[1]);
  assert.equal(buildTextMarkupIdRemoveTransaction(byPage, 'none'), null);
});
