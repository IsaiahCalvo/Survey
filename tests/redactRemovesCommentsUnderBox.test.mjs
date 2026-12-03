// #2032: a permanent redaction removes PDF comments, links, pop-ups, replies
// and form widgets that overlap the box, so none of their text survives in
// the copy and nothing draws over the black fill. Annotations outside stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString, StandardFonts, decodePDFRawStream, rgb } from 'pdf-lib';
import { init } from '@embedpdf/pdfium';
import { PdfEngine, PdfiumNative } from '@embedpdf/engines/pdfium';
import { applyPermanentPdfRedactions } from '../src/utils/permanentPdfRedaction.js';
import { savePDFWithAnnotationsPdfLib } from '../src/utils/pdfAnnotationsPdfLib.js';
import { createTextMarkupAnnotation } from '../src/utils/pdfTextMarkup.js';

const PAGE = { width: 300, height: 200 };
const toArrayBuffer = (v) => v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength);

async function engine() {
  const wasm = readFileSync(fileURLToPath(import.meta.resolve('@embedpdf/pdfium/pdfium.wasm')));
  const module = await init({ wasmBinary: toArrayBuffer(wasm) });
  return new PdfEngine(new PdfiumNative(module, { fontFallback: null }), {
    imageConverter: async () => { throw new Error('no rasterizing'); },
  });
}

async function sourcePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([PAGE.width, PAGE.height]);
  page.drawText('Interactive PDF test', { x: 20, y: 160, size: 14, font, color: rgb(0, 0, 0) });
  page.drawText('Outside the box', { x: 20, y: 60, size: 14, font, color: rgb(0, 0, 0) });
  const ctx = doc.context;
  const add = (dict) => ctx.register(ctx.obj(dict));
  const strike = add({ Type: 'Annot', Subtype: 'StrikeOut', Rect: [20, 156, 90, 174], QuadPoints: [20, 174, 90, 174, 20, 156, 90, 156], Contents: PDFString.of('Interact'), C: [0, 1, 0] });
  const popup = add({ Type: 'Annot', Subtype: 'Popup', Rect: [200, 100, 290, 190], Parent: strike });
  ctx.lookup(strike).set(PDFName.of('Popup'), popup);
  const reply = add({ Type: 'Annot', Subtype: 'Text', Rect: [250, 10, 270, 30], IRT: strike, Contents: PDFString.of('reply quoting Interact') });
  const underline = add({ Type: 'Annot', Subtype: 'Underline', Rect: [100, 156, 140, 174], QuadPoints: [100, 174, 140, 174, 100, 156, 140, 156], Contents: PDFString.of('PDF'), C: [1, 0, 0] });
  const link = add({ Type: 'Annot', Subtype: 'Link', Rect: [20, 150, 160, 178], A: { S: 'URI', URI: PDFString.of('https://example.com/secret') } });
  const keptNote = add({ Type: 'Annot', Subtype: 'Text', Rect: [20, 20, 40, 40], Contents: PDFString.of('KEEP COMMENT') });
  const keptLink = add({ Type: 'Annot', Subtype: 'Link', Rect: [20, 56, 140, 76], A: { S: 'URI', URI: PDFString.of('https://example.com/kept') } });
  page.node.set(PDFName.of('Annots'), ctx.obj([strike, popup, reply, underline, link, keptNote, keptLink]));
  const form = doc.getForm();
  const secret = form.createTextField('secret.field');
  secret.setText('SECRET VALUE');
  secret.addToPage(page, { x: 170, y: 152, width: 60, height: 20, font });
  const kept = form.createTextField('kept.field');
  kept.setText('KEEP VALUE');
  kept.addToPage(page, { x: 170, y: 20, width: 60, height: 20, font });
  return doc.save();
}

test('annotations under a redaction box are removed from the redacted copy (#2032)', async () => {
  const bytes = await sourcePdf();
  // Page units are top-left: the box covers the heading line (PDF y 150 to 180).
  const redaction = createTextMarkupAnnotation({
    id: 'area', pageNumber: 1, selectionGroupId: 'area-g', markupType: 'redact', selectedText: '',
    quads: [{ x1: 10, y1: 20, x2: 240, y2: 20, x3: 10, y3: 50, x4: 240, y4: 50 }],
  });
  const annotationsByPage = { 1: { objects: [redaction] } };
  const annotated = await savePDFWithAnnotationsPdfLib(
    { name: 'r.pdf', async arrayBuffer() { return toArrayBuffer(bytes); } },
    annotationsByPage, { 1: PAGE }, null,
    { returnBytes: true, actionType: 'pdf-apply-redactions-source', documentId: 'redact-comments-test' },
  );
  const out = await applyPermanentPdfRedactions({ annotatedPdfBytes: annotated, annotationsByPage, createEngine: engine });
  const doc = await PDFDocument.load(out);
  const annots = doc.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  const dicts = (annots?.asArray() || []).map((ref) => doc.context.lookup(ref)).filter((d) => d instanceof PDFDict);
  const subtypes = dicts.map((d) => doc.context.lookup(d.get(PDFName.of('Subtype')))?.asString());
  const text = (d, key) => doc.context.lookup(d.get(PDFName.of(key)))?.decodeText?.() || '';
  assert.ok(!subtypes.includes('/StrikeOut'), 'the strike-out under the box is gone');
  assert.ok(!subtypes.includes('/Underline'), 'the underline under the box is gone');
  assert.ok(!subtypes.includes('/Popup'), 'its pop-up goes with it');
  assert.ok(!dicts.some((d) => /Interact/.test(text(d, 'Contents'))), 'no comment text from the box survives, replies included');
  assert.ok(dicts.some((d) => text(d, 'Contents') === 'KEEP COMMENT'), 'a comment outside the box stays');
  const uris = dicts.map((d) => d.lookupMaybe(PDFName.of('A'), PDFDict)).filter(Boolean).map((a) => a.lookup(PDFName.of('URI'))?.decodeText?.());
  assert.deepEqual(uris, ['https://example.com/kept'], 'only the link outside the box stays');
  const fieldNames = doc.getForm().getFields().map((f) => f.getName());
  assert.ok(!fieldNames.includes('secret.field'), 'a form field under the box is removed from the form');
  assert.equal(doc.getForm().getTextField('kept.field').getText(), 'KEEP VALUE');
  assert.doesNotMatch(new TextDecoder('latin1').decode(out), /SECRET VALUE/);

  // Unpacked (object streams opened, every stream decoded), the file holds
  // none of the removed objects' words: removed means deleted, not unlinked.
  const hex = (t) => [...t].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  const utf16 = (t) => [...t].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    let body = object instanceof PDFRawStream ? object.dict.toString() : object.toString();
    if (object instanceof PDFRawStream) {
      try { body += new TextDecoder('latin1').decode(decodePDFRawStream(object).decode()); } catch { /* undecodable */ }
    }
    const lower = body.toLowerCase();
    for (const word of ['Interact', 'SECRET VALUE', 'example.com/secret', 'secret.field']) {
      const forms = [word, hex(word), utf16(word)].filter((form) => lower.includes(form.toLowerCase()));
      assert.deepEqual(forms, [], `${word} found in object ${ref.toString()}`);
    }
  }
});
