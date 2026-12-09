// #2221: the name a screen reader says for a PDF form field. Plain rule: the
// PDF's own alternate name (/TU), else the field's own name. Never words
// printed near it on the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pdfFormFieldAccessibleName } from '../src/components/pdfjsFormFieldName.js';

test('the alternate name wins when the PDF has one', () => {
  assert.equal(pdfFormFieldAccessibleName({ alternativeText: ' Your full name ', fieldName: 'name' }), 'Your full name');
});

test('falls back to the field\'s own name, the last part of its full name', () => {
  assert.equal(pdfFormFieldAccessibleName({ fieldName: 'name' }), 'name');
  assert.equal(pdfFormFieldAccessibleName({ alternativeText: '  ', fieldName: 'contact.phone' }), 'phone');
});

test('no name at all gives none', () => {
  assert.equal(pdfFormFieldAccessibleName({}), null);
  assert.equal(pdfFormFieldAccessibleName({ fieldName: '  ' }), null);
  assert.equal(pdfFormFieldAccessibleName(null), null);
});

test('the form layer names each control and rings a typing field on its section, keyboard only', () => {
  const src = fs.readFileSync(new URL('../src/components/PdfjsFormLayer.jsx', import.meta.url), 'utf8');
  assert.match(src, /accessibleName: pdfFormFieldAccessibleName\(w\)/);
  assert.match(src, /el\.setAttribute\('aria-label', meta\.accessibleName\)/);
  assert.match(src, /html\[data-focus-ring='keyboard'\] \.pdfjsFormLayer section:has\(/);
});
