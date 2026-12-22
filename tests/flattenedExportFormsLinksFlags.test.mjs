// KAL-975: Flattened export and Print keep what the page shows. Form fields
// (answered or not) and the marks of an older Survey export (no /F Print flag)
// used to vanish, and every page link was cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFString } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  savePDFWithAnnotationsPdfLib,
  savePDFWithFlattenedRegularAnnotationsForPrint,
} from '../src/utils/pdfAnnotationsPdfLib.js';

const fileOf = (bytes) => ({ name: 'a.pdf', arrayBuffer: async () => new Uint8Array(bytes).slice().buffer });
const fixture = (name) => readFileSync(new URL(`../debug/fixtures/${name}`, import.meta.url));
const flatten = (bytes, annotationsByPage, pageSizes, actionType = 'pdf-export-flattened', extra = {}) => (
  savePDFWithFlattenedRegularAnnotationsForPrint(fileOf(bytes), annotationsByPage, pageSizes, {
    returnBytes: true, actionType, documentId: 'kal975', screenAnnotationsByPage: annotationsByPage, ...extra,
  })
);
const open = async (bytes) => (await pdfjsLib.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, verbosity: 0 }).promise).getPage(1);
const drawnForms = async (page) => {
  const { fnArray } = await page.getOperatorList();
  return fnArray.filter((fn) => fn === pdfjsLib.OPS.paintFormXObjectBegin).length;
};

test('form fields nobody touched in Survey are drawn with the answers the file carries', async () => {
  for (const actionType of ['pdf-export-flattened', 'pdf-print-flattened-regular-annotations']) {
    const bytes = await flatten(fixture('e2e/prog-07-form-fields.pdf'), {}, { 1: { width: 612, height: 792 } }, actionType);
    const page = await open(bytes);
    assert.equal((await page.getAnnotations()).length, 0, 'no live field is left');
    const text = (await page.getTextContent()).items.map((item) => item.str).join(' ');
    assert.match(text, /A\. Surveyor/);
    assert.match(text, /LOCKED-0042/);
    assert.match(text, /Second line of the field value/);
    assert.equal(await drawnForms(page), 7, 'all seven fields, ticked or not');
  }
});

test('an unpicked and a picked radio both draw their own circle, not a ticked box', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 100]);
  const group = doc.getForm().createRadioGroup('state');
  group.addOptionToPage('good', page, { x: 10, y: 10, width: 20, height: 20 });
  group.addOptionToPage('bad', page, { x: 50, y: 10, width: 20, height: 20 });
  group.select('bad');
  const flat = await PDFDocument.load(await flatten(await doc.save(), {}, { 1: { width: 200, height: 100 } }));
  assert.equal(flat.getPage(0).node.Annots()?.size() ?? 0, 0);
  assert.equal(await drawnForms(await open(await flat.save())), 2);
  assert.equal(flat.catalog.has(PDFName.of('AcroForm')), false);
});

test('an answer Helvetica cannot write is still drawn, and so are the other fields', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 200]);
  for (const [i, name] of ['a', 'b'].entries()) {
    doc.getForm().createTextField(name).addToPage(page, { x: 10, y: 20 + i * 60, width: 200, height: 24 });
  }
  const source = await doc.save();
  const refs = (await PDFDocument.load(source)).getPage(0).node.Annots().asArray();
  const answers = { 1: { objects: ['Ωμέγα', 'plain'].map((value, i) => ({
    type: 'form-field',
    data: { type: 'form-field', fieldId: `${refs[i].objectNumber}R`, fieldName: 'ab'[i], fieldType: 'Tx', value },
  })) } };
  const text = (await (await open(await flatten(source, answers, { 1: { width: 300, height: 200 } }))).getTextContent())
    .items.map((item) => item.str).join(' ');
  assert.match(text, /Ωμέγα/);
  assert.match(text, /plain/);
});

const linkedPdf = async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  const second = doc.addPage([200, 200]);
  const link = (extra) => doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 60, 30], Border: [0, 0, 0], ...extra }));
  const uri = link({ A: { S: 'URI', URI: doc.context.obj('x') } });
  doc.context.lookup(uri, PDFDict).lookup(PDFName.of('A'), PDFDict).set(PDFName.of('URI'), (await import('pdf-lib')).PDFString.of('https://example.com/'));
  page.node.set(PDFName.of('Annots'), doc.context.obj([uri, link({ F: 4, Dest: [second.ref, 'Fit'] })]));
  return doc.save();
};

test('Flattened keeps web and page links live; Print does not need them', async () => {
  const source = await linkedPdf();
  const sizes = { 1: { width: 200, height: 200 }, 2: { width: 200, height: 200 } };
  const links = await (await open(await flatten(source, {}, sizes))).getAnnotations();
  assert.deepEqual(links.map((a) => a.subtype), ['Link', 'Link']);
  assert.equal(links[0].url, 'https://example.com/');
  assert.ok(links[1].dest);
  assert.equal((await (await open(await flatten(source, {}, sizes, 'pdf-print-flattened-regular-annotations'))).getAnnotations()).length, 0);
});

test('Flattened keeps a link drawn in Survey as a live link', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  const annotations = { 1: { objects: [{
    id: 'app-link', type: 'group', left: 20, top: 35, width: 140, height: 25, fill: '#2563eb', stroke: '#2563eb', opacity: 1,
    data: { type: 'text-markup', markupType: 'link', linkUrl: 'https://example.com/a', quads: [{
      x1: 20, y1: 35, x2: 160, y2: 35, x3: 20, y3: 60, x4: 160, y4: 60,
    }] },
  }] } };
  const [link] = await (await open(await flatten(await doc.save(), annotations, { 1: { width: 200, height: 200 } }))).getAnnotations();
  assert.equal(link.url, 'https://example.com/a');
});

const RECT = { id: 'r1', type: 'rect', left: 40, top: 40, width: 60, height: 30, stroke: '#c4274a', strokeWidth: 2, fill: 'transparent', data: { id: 'r1' } };

test('annotated export marks carry the Print flag', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  const bytes = await savePDFWithAnnotationsPdfLib(fileOf(await doc.save()), { 1: { objects: [RECT] } }, { 1: { width: 200, height: 200 } }, null, { returnBytes: true, actionType: 'pdf-export' });
  const out = await PDFDocument.load(bytes);
  const annot = out.context.lookup(out.getPage(0).node.Annots().get(0), PDFDict);
  assert.equal(annot.lookup(PDFName.of('F'), PDFNumber).asNumber(), 4);
});

test('marks of an older Survey export, with no Print flag, are still burned in and printed', async () => {
  const source = fixture('e2e/cloud-export-all-shapes.pdf');
  const page = (await PDFDocument.load(source)).getPage(0);
  const id = `${page.node.Annots().get(0).objectNumber}R`;
  const annotations = { 1: { objects: [{ ...RECT, isPdfImported: true, pdfAnnotationId: id, pdfAnnotationType: 'Square' }] } };
  for (const actionType of ['pdf-export-flattened', 'pdf-print-flattened-regular-annotations']) {
    const out = await open(await flatten(source, annotations, { 1: { width: 612, height: 792 } }, actionType));
    const { fnArray } = await out.getOperatorList();
    assert.ok(fnArray.includes(pdfjsLib.OPS.setStrokeRGBColor), `${actionType} draws the mark`);
  }
});

test('a dashed circle stays dashed in a flattened file', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  const marks = { 1: { objects: [{ id: 'c', type: 'ellipse', left: 40, top: 40, rx: 50, ry: 30, stroke: '#ff0000', strokeWidth: 2, strokeDashArray: [6, 3], fill: 'transparent' }] } };
  const page = await open(await flatten(await doc.save(), marks, { 1: { width: 200, height: 200 } }));
  const { fnArray, argsArray } = await page.getOperatorList();
  assert.ok(fnArray.some((fn, i) => fn === pdfjsLib.OPS.setDash && String(argsArray[i][0]) === '6,3'));
});

test('matching marks to annotations stays quick on a page with thousands of them', async () => {
  // Each mark used to decode the name of every annotation on its page (18 s on a real set).
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 600]);
  const refs = Array.from({ length: 1500 }, (_, i) => doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Square', F: 4, Rect: [i % 500, 10, (i % 500) + 20, 30], NM: PDFString.of(`mark-number-${i}-with-a-long-name`),
  })));
  page.node.set(PDFName.of('Annots'), doc.context.obj(refs));
  const objects = refs.map((ref, i) => ({ id: `m${i}`, type: 'rect', left: 1, top: 1, width: 5, height: 5, isPdfImported: true, pdfAnnotationId: `${ref.objectNumber}R`, pdfAnnotationType: 'Square' }));
  const decode = PDFString.prototype.decodeText;
  let decoded = 0;
  PDFString.prototype.decodeText = function counted() { decoded += 1; return decode.call(this); };
  try {
    await savePDFWithAnnotationsPdfLib(fileOf(await doc.save()), { 1: { objects } }, { 1: { width: 600, height: 600 } }, null, { returnBytes: true });
  } finally { PDFString.prototype.decodeText = decode; }
  assert.ok(decoded < 1500 * 10, `${decoded} names read`);
});
