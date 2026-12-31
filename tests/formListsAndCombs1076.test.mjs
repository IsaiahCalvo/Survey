import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  formControlValue, pdfFormFieldFileValue, showFormControlValue,
} from '../src/components/pdfjsFormLocalValueGuard.js';
import { listBoxFontSize } from '../src/components/pdfjsFormTextSizing.js';
import { applyFormFieldValuesToPdfDoc } from '../src/utils/pdfFormFieldExport.js';

const list = (multiple, ...values) => ({
  tagName: 'SELECT',
  multiple,
  options: values.map((value) => ({ value, selected: false })),
  get selectedOptions() { return this.options.filter((option) => option.selected); },
});

test('a list that takes more than one row saves them all, and shows them all again', () => {
  const picked = list(true, 'Basement', 'Ground', 'First');
  picked.options[0].selected = true;
  picked.options[2].selected = true;
  const saved = formControlValue(picked);
  const reopened = list(true, 'Basement', 'Ground', 'First');
  showFormControlValue(reopened, saved);
  assert.deepEqual(reopened.selectedOptions.map((option) => option.value), ['Basement', 'First']);
  showFormControlValue(reopened, '');
  assert.equal(reopened.selectedOptions.length, 0);
  assert.equal(pdfFormFieldFileValue({ fieldValue: ['Basement', 'First'] }), saved);
});

test('every picked row is in the exported PDF', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  const floors = doc.getForm().createOptionList('floors');
  floors.setOptions(['Basement', 'Ground', 'First']);
  floors.enableMultiselect();
  floors.addToPage(page, { x: 20, y: 20, width: 100, height: 60 });
  const ref = doc.context.getObjectRef(floors.acroField.getWidgets()[0].dict);
  const result = applyFormFieldValuesToPdfDoc(doc, [{ fieldId: `${ref.objectNumber}R`, fieldName: 'floors', value: 'Basement\nFirst' }]);
  assert.equal(result.formFieldValuesWritten, 1);
  assert.deepEqual(floors.getSelected(), ['Basement', 'First']);
});

test("a list box's rows take the field's own size", () => {
  const rows = (fontSize, combo = false) => listBoxFontSize({ fieldType: 'Ch', combo, defaultAppearanceData: { fontSize } });
  assert.equal(rows(10), 10);
  assert.equal(rows(0), 12);
  assert.equal(rows(10, true), null);
  assert.equal(listBoxFontSize({ fieldType: 'Tx' }), null);
});
