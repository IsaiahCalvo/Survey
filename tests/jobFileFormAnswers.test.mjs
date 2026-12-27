// KAL-1025: what people typed into a PDF's form boxes went missing from the
// job file, so Plot and Walkthru got the form back empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { exportSurveyJob } from '../src/suite/surveyJobExport.js';
import { buildFormFieldObject } from '../src/hooks/usePdfjsFormFieldPersistence.js';

const FORM = readFileSync(new URL('../debug/fixtures/kal441-form-fields.pdf', import.meta.url));

async function sentPdf(annotationsByPage) {
  const blob = await exportSurveyJob({
    project: { id: 'p', name: 'Job' }, documents: [{ id: 'doc', name: 'Form.pdf' }],
    pageSizes: async () => (index) => (index === 1 ? { width: 480, height: 380 } : null),
    categoryOf: () => null,
    readDocument: async () => ({ pdf: new Blob([FORM]), markers: {}, annotationsByPage }),
  });
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  return { bytes: await zip.file('pages/doc.pdf').async('nodebuffer'), manifest: JSON.parse(await zip.file('package.json').async('string')) };
}

test('typed form answers travel in the job file, still editable', async () => {
  const source = await PDFDocument.load(FORM);
  const field = source.getForm().getTextField('surveyor.name');
  const widget = field.acroField.getWidgets()[0].dict;
  const ref = source.context.getObjectRef(widget);
  const fieldId = `${ref.objectNumber}R${ref.generationNumber || ''}`;
  const typed = buildFormFieldObject(1, { fieldId, fieldName: 'surveyor.name', fieldType: 'Tx', value: 'A. Tester' });
  const { bytes, manifest } = await sentPdf({ 1: { objects: [typed] } });
  const form = (await PDFDocument.load(bytes)).getForm();
  assert.equal(form.getTextField('surveyor.name').getText(), 'A. Tester');
  assert.equal(manifest.annotations.length, 0, 'an answer is not a mark');
});

test('a form nobody filled in goes out byte for byte', async () => {
  const { bytes } = await sentPdf({});
  assert.ok(bytes.equals(FORM));
});
