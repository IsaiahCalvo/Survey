import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { stripMarkupAnnotations } from '../src/utils/exportPdfBytes.js';

const fixture = readFileSync(new URL('../debug/fixtures/kal441-form-fields.pdf', import.meta.url));
const answer = (fieldId, value) => ({ type: 'form-field', data: { type: 'form-field', fieldId, value } });

test('Plain writes and clears form answers, keeping the fields editable', async () => {
  let source = fixture;
  for (const [name, approved] of [['Alice', true], ['', false]]) {
    source = await stripMarkupAnnotations(source, {
      annotationsByPage: { 1: { objects: [answer('11R', name), answer('22R', approved)] } },
    });
    const doc = await PDFDocument.load(source);
    const form = doc.getForm();
    assert.equal(form.getTextField('surveyor.name').getText() ?? '', name);
    assert.equal(form.getCheckBox('approved').isChecked(), approved);
    assert.equal(form.getTextField('surveyor.name').isReadOnly(), false);
  }
});

test('Plain removes indirect comments and hidden layer data from saved objects', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  const ctx = doc.context;
  const comment = ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 20, 20], Contents: PDFString.of('private-comment'),
  }));
  page.node.set(PDFName.of('Annots'), ctx.register(ctx.obj([comment])));
  doc.catalog.set(PDFName.of('SurveyAppLayerState'), ctx.register(PDFString.of('private-layer')));
  const reopened = await PDFDocument.load(await stripMarkupAnnotations(await doc.save()));
  assert.equal(reopened.getPage(0).node.Annots(), undefined);
  for (const [, value] of reopened.context.enumerateIndirectObjects()) {
    assert.doesNotMatch(String(value), /private-comment|private-layer/);
  }
});

test('Annotated and Flattened discard the deleted original, including its indirect contents', async () => {
  const { savePDFWithAnnotationsPdfLib, savePDFWithFlattenedRegularAnnotationsForPrint } =
    await import('../src/utils/pdfAnnotationsPdfLib.js');
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  const ctx = doc.context;
  const ref = ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Square', F: 4, Rect: [10, 10, 40, 40], P: page.ref,
    Contents: ctx.register(PDFString.of('removed-from-drawing')),
  }));
  page.node.set(PDFName.of('Annots'), ctx.obj([ref]));
  const file = new File([await doc.save()], 'drawing.pdf');
  const sizes = { 1: { width: 200, height: 200 } };
  const options = {
    returnBytes: true,
    deletedPdfAnnotations: [{ pageNumber: 1, pdfAnnotationId: ref.objectNumber + 'R', pdfAnnotationType: 'Square' }],
  };
  for (const bytes of [
    await savePDFWithAnnotationsPdfLib(file, {}, sizes, null, options),
    await savePDFWithFlattenedRegularAnnotationsForPrint(file, {}, sizes, options),
  ]) {
    const pdf = await PDFDocument.load(bytes);
    assert.equal(pdf.getPage(0).node.Annots()?.size() ?? 0, 0);
    for (const [, value] of pdf.context.enumerateIndirectObjects()) {
      assert.doesNotMatch(String(value), /removed-from-drawing/);
    }
  }
});

test('a deleted markup leaves no popup or reference from a surviving reply', async () => {
  const { savePDFWithAnnotationsPdfLib } = await import('../src/utils/pdfAnnotationsPdfLib.js');
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);
  const ctx = doc.context;
  const add = fields => ctx.register(ctx.obj({ Type: 'Annot', Rect: [0, 0, 24, 24], P: page.ref, ...fields }));
  const parent = add({ Subtype: 'Square', Contents: PDFString.of('deleted-parent') });
  const popup = add({ Subtype: 'Popup', Parent: parent });
  ctx.lookup(parent).set(PDFName.of('Popup'), popup);
  const reply = add({ Subtype: 'Text', IRT: parent, RT: 'R', Contents: PDFString.of('surviving-comment') });
  page.node.set(PDFName.of('Annots'), ctx.obj([parent, popup, reply]));
  const bytes = await savePDFWithAnnotationsPdfLib(new File([await doc.save()], 'replies.pdf'),
    {}, { 1: { width: 200, height: 200 } }, null, {
      returnBytes: true,
      deletedPdfAnnotations: [{ pageNumber: 1, pdfAnnotationId: parent.objectNumber + 'R', pdfAnnotationType: 'Square' }],
    });
  const reopened = await PDFDocument.load(bytes);
  const annots = reopened.getPage(0).node.Annots();
  assert.equal(annots.size(), 1);
  const surviving = reopened.context.lookup(annots.get(0));
  assert.equal(surviving.get(PDFName.of('Contents')).decodeText(), 'surviving-comment');
  assert.equal(surviving.has(PDFName.of('IRT')), false);
  assert.equal(surviving.has(PDFName.of('RT')), false);
  for (const [, value] of reopened.context.enumerateIndirectObjects()) {
    assert.doesNotMatch(String(value), /deleted-parent|\/Subtype \/Popup/);
  }
});
