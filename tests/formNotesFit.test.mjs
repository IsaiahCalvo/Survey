import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib';
import { applyFormFieldValuesToPdfDoc } from '../src/utils/pdfFormFieldExport.js';
import { autoMultilineFontSize } from '../src/components/pdfjsFormTextSizing.js';

const drawnBottom = async (fontSize, text) => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const field = doc.getForm().createTextField('notes');
  field.enableMultiline();
  field.addToPage(page, { x: 20, y: 200, width: 300, height: 60 });
  field.setFontSize(fontSize);
  const widget = field.acroField.getWidgets()[0];
  const ref = doc.context.getObjectRef(widget.dict);
  applyFormFieldValuesToPdfDoc(doc, [{ fieldId: `${ref.objectNumber}R`, fieldName: 'notes', value: text }]);
  const stream = doc.context.lookup(widget.dict.lookup(PDFName.of('AP'), PDFDict).get(PDFName.of('N')));
  const body = stream.getContentsString();
  return { size: Number(/ ([\d.]+) Tf/.exec(body)[1]), lowest: Math.min(...[...body.matchAll(/([-\d.]+) Tm/g)].map((m) => Number(m[1]))) };
};

test('every line typed in a notes field is inside the box in the exported PDF', async () => {
  const long = await drawnBottom(40, 'Line one\nLine two\nLine three');
  assert.ok(long.lowest >= long.size * 0.2, `lowest line at ${long.lowest}`);
  assert.ok(long.size < 40);
});

test('text that fits keeps the size the form set', async () => {
  assert.equal((await drawnBottom(12, 'Line one\nLine two')).size, 12);
});

test('an auto-sized notes field shrinks as lines are added', () => {
  assert.ok(autoMultilineFontSize(100, 'a\n'.repeat(23)) < autoMultilineFontSize(100, 'a') / 3);
});
