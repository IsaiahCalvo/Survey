import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
import { applyFormFieldValuesToPdfDoc } from '../src/utils/pdfFormFieldExport.js';

const make = async (look, { multiline = false, height = 40 } = {}) => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const field = doc.getForm().createTextField('name');
  if (multiline) field.enableMultiline();
  field.addToPage(page, { x: 10, y: 10, width: 200, height });
  const [widget] = field.acroField.getWidgets();
  widget.dict.delete(PDFName.of('DA'));
  field.acroField.setDefaultAppearance(look);
  return PDFDocument.load(await doc.save({ updateFieldAppearances: false }));
};
const drawn = (doc, value) => {
  const ref = doc.getPages()[0].node.Annots().get(0);
  applyFormFieldValuesToPdfDoc(doc, [{ pageNumber: 1, fieldId: `${ref.objectNumber}R`, fieldName: 'name', value }]);
  const field = doc.getForm().getTextField('name');
  const stream = doc.context.lookup(field.acroField.getWidgets()[0].dict.lookup(PDFName.of('AP')).get(PDFName.of('N')));
  const ops = new TextDecoder('latin1').decode(stream.contentsCache ? stream.getUnencodedContents() : decodePDFRawStream(stream).decode());
  return { size: Number(/([\d.]+) Tf/.exec(ops)[1]), look: field.acroField.getDefaultAppearance(), text: field.getText() };
};

test('an answer in a box with automatic text size prints the size it shows', async () => {
  const auto = drawn(await make('/Helv 0 Tf 0 g'), 'North wing');
  assert.equal(auto.size, 9);
  assert.match(auto.look, /\/Helv 0 Tf/);
  assert.equal(auto.text, 'North wing');
  assert.ok(drawn(await make('/Helv 0 Tf 0 g', { height: 10 }), 'Low').size < 7);
  assert.ok(drawn(await make('/Helv 0 Tf 0 g'), 'a long answer that needs more room than its box has at nine points').size < 9);
  assert.ok(drawn(await make('/Helv 0 Tf 0 g', { multiline: true }), 'many words '.repeat(30)).size < 9);
  // The app fills a notes box from the lines it holds, so the file does too.
  const notes = drawn(await make('/Helv 0 Tf 0 g', { multiline: true, height: 80 }), 'Two lines\nof notes').size;
  assert.ok(notes > 20 && notes <= 29.3, `notes ${notes}`);
});

test('a set text size is kept', async () => {
  assert.equal(drawn(await make('/Helv 14 Tf 0 g'), 'North wing').size, 14);
});
