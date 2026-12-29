/**
 * KAL-441 — unit cover for the AcroForm value writer: which stored objects it
 * picks up, how it resolves a widget back to its field, and what it does when a
 * value cannot be written.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument, PDFName, PDFString, decodePDFRawStream } from 'pdf-lib';
import {
  applyFormFieldValuesToPdfDoc,
  fontsForAnswers,
  collectFormFieldValues,
  isFormFieldObject,
} from '../pdfFormFieldExport.js';

const FIXTURE_BYTES = readFileSync(new URL('../../../debug/fixtures/kal441-form-fields.pdf', import.meta.url));

// Widget object references in the fixture, which is exactly what pdf.js hands
// the app as each field's annotation id ("<objectNumber>R").
const WIDGET = {
  name: '11R',
  date: '16R',
  notes: '19R',
  approved: '22R',
  conditionGood: '28R',
  conditionFair: '33R',
  conditionPoor: '38R',
  discipline: '44R',
};

const carrier = (fieldId, value, extra = {}) => ({
  type: 'form-field',
  data: { type: 'form-field', id: `form-field:1:${fieldId}`, fieldId, value, ...extra },
  pageNumber: 1,
});

test('isFormFieldObject only matches the persisted form-field carrier', () => {
  assert.equal(isFormFieldObject(carrier(WIDGET.name, 'x')), true);
  assert.equal(isFormFieldObject({ type: 'rect' }), false);
  assert.equal(isFormFieldObject(null), false);
});

test('collectFormFieldValues keeps the last value stored for a field', () => {
  const values = collectFormFieldValues({
    1: {
      objects: [
        carrier(WIDGET.name, 'first'),
        { type: 'circle' },
        carrier(WIDGET.name, 'second'),
      ],
    },
  });
  assert.equal(values.length, 1);
  assert.equal(values[0].value, 'second');
  assert.equal(values[0].pageNumber, 1);
});

test('a ticked radio option is resolved from the widget, not from the stored true/false', async () => {
  const doc = await PDFDocument.load(FIXTURE_BYTES);
  const diagnostics = applyFormFieldValuesToPdfDoc(doc, collectFormFieldValues({
    1: {
      objects: [
        carrier(WIDGET.conditionGood, false),
        carrier(WIDGET.conditionFair, false),
        carrier(WIDGET.conditionPoor, true),
      ],
    },
  }));
  assert.equal(diagnostics.formFieldValuesWritten, 3);
  assert.equal(doc.getForm().getRadioGroup('condition').getSelected(), 'Poor');
  // A reader told to redraw every field (NeedAppearances) loses other scripts and ticks.
  assert.equal(doc.catalog.getOrCreateAcroForm().dict.get(PDFName.of('NeedAppearances')), undefined);
  applyFormFieldValuesToPdfDoc(doc, collectFormFieldValues({ 1: { objects: [carrier(WIDGET.conditionPoor, false)] } }));
  assert.equal(doc.getForm().getRadioGroup('condition').getSelected(), undefined);
});

test('clearing a text field and unticking a checkbox are written too', async () => {
  const doc = await PDFDocument.load(FIXTURE_BYTES);
  const form = doc.getForm();
  form.getTextField('surveyor.name').setText('stale');
  form.getCheckBox('approved').check();

  applyFormFieldValuesToPdfDoc(doc, collectFormFieldValues({
    1: { objects: [carrier(WIDGET.name, ''), carrier(WIDGET.approved, false)] },
  }));

  assert.equal(form.getTextField('surveyor.name').getText(), undefined);
  assert.equal(form.getCheckBox('approved').isChecked(), false);
});

test('a value whose widget is not in this PDF is reported, never thrown', async () => {
  const doc = await PDFDocument.load(FIXTURE_BYTES);
  const diagnostics = applyFormFieldValuesToPdfDoc(doc, collectFormFieldValues({
    1: { objects: [carrier('9999R', 'ghost'), carrier('not-a-ref', 'ghost')] },
  }));
  assert.equal(diagnostics.formFieldValuesWritten, 0);
  assert.equal(diagnostics.formFieldValuesSkipped, 2);
  assert.equal(diagnostics.formFieldSkipReasons['widget-not-found-in-pdf'], 2);
});

test('a dropdown value the document does not offer still lands in the field', async () => {
  const doc = await PDFDocument.load(FIXTURE_BYTES);
  const diagnostics = applyFormFieldValuesToPdfDoc(doc, collectFormFieldValues({
    1: { objects: [carrier(WIDGET.discipline, 'Structural')] },
  }));
  assert.equal(diagnostics.formFieldValuesWritten, 1);
  assert.deepEqual(doc.getForm().getDropdown('discipline').getSelected(), ['Structural']);
});

test('a document with no form fields is left alone', async () => {
  const empty = await PDFDocument.create();
  empty.addPage([200, 200]);
  const diagnostics = applyFormFieldValuesToPdfDoc(empty, []);
  assert.equal(diagnostics.formFieldValuesConsidered, 0);
  assert.equal(diagnostics.formFieldValuesWritten, 0);
});

// What the exported Notes box draws: its words, size and lowest line.
const drawnNote = async (note, da) => {
  const doc = await PDFDocument.load(FIXTURE_BYTES);
  const field = () => doc.getForm().getTextField('surveyor.notes');
  if (da) {
    [field().acroField.dict, field().acroField.getWidgets()[0].dict].forEach((dict) => dict.set(PDFName.of('DA'), PDFString.of(da)));
  }
  const ownSetting = field().acroField.getDefaultAppearance();
  applyFormFieldValuesToPdfDoc(doc, collectFormFieldValues({ 1: { objects: [carrier(WIDGET.notes, note)] } }));
  assert.equal(field().acroField.getDefaultAppearance(), ownSetting, 'the field keeps its own size setting');
  const saved = await PDFDocument.load(await doc.save({ updateFieldAppearances: false }));
  const [widget] = saved.getForm().getTextField('surveyor.notes').acroField.getWidgets();
  const drawn = Buffer.from(decodePDFRawStream(saved.context.lookup(widget.getAppearances().normal)).decode()).toString('latin1');
  return {
    words: [...drawn.matchAll(/<([0-9A-F]+)> Tj/gi)].map((m) => Buffer.from(m[1], 'hex').toString('latin1').trim()).join(' '),
    size: Number(/ ([\d.]+) Tf/.exec(drawn)[1]),
    lowest: Math.min(...[...drawn.matchAll(/1 0 0 1 [\d.-]+ ([\d.-]+) Tm/g)].map((m) => Number(m[1]))),
  };
};

test('a note too big for its box is drawn smaller, so no word is cut off', async () => {
  const drawn = await drawnNote('North door sticks.');
  assert.equal(drawn.words, 'North door sticks.');
  assert.ok(drawn.size < 58, `size ${drawn.size}`);
  assert.ok(drawn.lowest >= 0, `last line at ${drawn.lowest}`);
});

test('an auto-sized box draws a short note at 12 pt and shrinks a long one until it fits', async () => {
  const auto = '0 0 0 rg /Helvetica 0 Tf';
  assert.equal((await drawnNote('North door sticks.', auto)).size, 12);
  const long = await drawnNote('The north door sticks on the frame and the closer leaks oil below. '.repeat(12).trim(), auto);
  assert.ok(long.size < 12 && long.size >= 4, `size ${long.size}`);
  assert.ok(long.lowest >= 0, `last line at ${long.lowest}`);
});

test('a letter the font lacks does not blank the answers after it', async () => {
  const doc = await PDFDocument.load(FIXTURE_BYTES);
  const diagnostics = applyFormFieldValuesToPdfDoc(doc, collectFormFieldValues({
    1: { objects: [carrier(WIDGET.name, 'Jane \u4f60'), carrier(WIDGET.date, '2026-12-27'), carrier(WIDGET.discipline, 'Structural')] },
  }));
  assert.equal(diagnostics.formFieldValuesWritten, 3);
  assert.match(diagnostics.formFieldAppearanceError, /WinAnsi/);
  const form = doc.getForm();
  assert.equal(form.getTextField('surveyor.name').getText(), 'Jane \u4f60');
  assert.equal(form.getDropdown('discipline').needsAppearancesUpdate(), false);
  assert.equal(String(doc.catalog.getOrCreateAcroForm().dict.get(PDFName.of('NeedAppearances'))), 'true');
});

test('an answer in Chinese, Arabic or with a tick is drawn in the PDF, in fonts that have the letters', async () => {
  const doc = await PDFDocument.load(FIXTURE_BYTES);
  const values = collectFormFieldValues({
    1: {
      objects: [
        carrier(WIDGET.name, '\u673a\u623f 2\u53f7\u95e8'),
        carrier(WIDGET.notes, '\u0645\u0636\u062e\u0629 12 \u0141\u00f3d\u017a \u2013 \u00bd\u2033\nsecond line \u2713'),
        carrier(WIDGET.discipline, 'Structural \u2713'),
        carrier(WIDGET.approved, true),
      ],
    },
  });
  const diagnostics = applyFormFieldValuesToPdfDoc(doc, values, { fallbacks: await fontsForAnswers(doc, values) });
  assert.equal(diagnostics.formFieldAppearanceError, null);
  assert.equal(doc.catalog.getOrCreateAcroForm().dict.get(PDFName.of('NeedAppearances')), undefined);
  const saved = await PDFDocument.load(await doc.save({ updateFieldAppearances: false }));
  const fontsIn = (name) => {
    const [widget] = saved.getForm().getField(name).acroField.getWidgets();
    const look = saved.context.lookup(widget.getAppearances().normal);
    const inLook = look.dict.lookup(PDFName.of('Resources')).lookup(PDFName.of('Font'));
    const drawn = Buffer.from(decodePDFRawStream(look).decode()).toString('latin1');
    // Every font the words are set in is one the field's own look carries.
    [...drawn.matchAll(/\/(\S+) [\d.]+ Tf/g)].forEach(([, font]) => assert.ok(inLook.get(PDFName.of(font)), `${name}: ${font}`));
    return inLook.keys().length;
  };
  assert.equal(fontsIn('surveyor.name'), 2);
  assert.ok(fontsIn('surveyor.notes') >= 4);
  assert.equal(fontsIn('discipline'), 2);
});

test('answers a plain font can write load no other font', async () => {
  const doc = await PDFDocument.load(FIXTURE_BYTES);
  assert.deepEqual(await fontsForAnswers(doc, collectFormFieldValues({ 1: { objects: [carrier(WIDGET.name, 'Dana V\u00e9lez')] } })), []);
});

test('a word wider than its box goes on to the next line', async () => {
  const drawn = await drawnNote('NORTH-DOOR-CLOSER-'.repeat(12), '0 0 0 rg /Helvetica 12 Tf');
  assert.equal(drawn.words.replaceAll(' ', ''), 'NORTH-DOOR-CLOSER-'.repeat(12));
  assert.ok(drawn.words.includes(' '), 'more than one line');
});
