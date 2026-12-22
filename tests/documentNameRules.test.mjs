import assert from 'node:assert/strict';
import test from 'node:test';
import { DOCUMENT_NAME_MAX, renamedDocumentName } from '../src/home/documentNameRules.js';
import { cleanProjectName } from '../src/home/projectNameRules.js';

test('a renamed PDF keeps its .pdf (#2627)', () => {
  assert.equal(renamedDocumentName('Plan.pdf', 'Plan.docx'), 'Plan.docx.pdf');
  assert.equal(renamedDocumentName('Plan.pdf', ' First floor '), 'First floor.pdf');
  assert.equal(renamedDocumentName('Plan.pdf', 'Plan 2.PDF'), 'Plan 2.PDF');
  assert.equal(renamedDocumentName('Plan', 'Plan 2'), 'Plan 2');
  assert.equal(renamedDocumentName('Plan.pdf', '  '), '');
});

test('names drop marks that flip the reading order (#2543)', () => {
  assert.equal(renamedDocumentName('a.pdf', 'x\u202Edesrever.pdf'), 'xdesrever.pdf');
  assert.equal(cleanProjectName('x\u202Edesrever'), 'xdesrever');
});

test('the limit is the database column (#2662)', () => assert.equal(DOCUMENT_NAME_MAX, 255));
