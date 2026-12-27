// KAL-975: every surface names a mark through markKind.js. Each of these used
// to read as the shape it is drawn with.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MARK_KIND_KEYS, markKindOf, markKindTitle, markKindPhrase } from '../src/utils/markKind.js';
import { buildMarkupRows, markupRowsToCsv, markupTotals } from '../src/utils/markupList.js';
import { readableMarkSubject } from '../src/utils/pdfOutsideEdits.js';
import { buildPdfAppAnnotationMetadata } from '../src/utils/pdfAppAnnotationMetadata.js';
import { stampMeasure } from '../src/utils/measure/measureScale.js';

const MARKS = [
  ['Hyperlink', { type: 'rect', data: { link: { type: 'url', url: 'https://example.com' } } }],
  ['Stamp', { type: 'textbox', text: 'APPROVED', data: { stampPreset: 'approved' } }],
  ['Stamp', { type: 'group', data: { type: 'stamp' } }],
  ['Signature', { type: 'image', data: { signature: true } }],
  ['Image', { type: 'image' }],
  ['Image', { type: 'image', pdfAnnotationType: 'Stamp', data: { insertedImage: true } }],
  ['Redaction', { type: 'text-markup', data: { type: 'text-markup', markupType: 'redact' } }],
  ['Text highlight', { type: 'text-markup', data: { type: 'text-markup', markupType: 'highlight' } }],
  ['Underline', { type: 'text-markup', pdfAnnotationType: 'Underline', data: { type: 'text-markup' } }],
  ['Strikethrough', { type: 'text-markup', pdfAnnotationType: 'StrikeOut' }],
  ['Squiggle', { type: 'text-markup', pdfAnnotationType: 'Squiggly' }],
  ['Note', { type: 'rect', pdfAnnotationType: 'Text', data: { pdfNoteGlyph: 'note' } }],
  ['Cloud', { type: 'rect', data: { pdfCloudIntensity: 2 } }],
  ['Text box', { type: 'textbox', data: { pdfCloudIntensity: 2 } }],
  ['Highlighter', { type: 'path', tool: 'highlighter' }],
  ['Tape', { type: 'path', tool: 'highlighter', data: { tape: true } }],
  ['Pen', { type: 'path', tool: 'pen' }],
  ['Arrow', { type: 'line', tool: 'arrow' }],
  ['Line', { type: 'line', data: { arrowheadStyle: 'none' } }],
  ['Counter', { type: 'circle', data: { type: 'counter' } }],
  ['Callout', { type: 'group', data: { type: 'callout' } }],
  ['Measurement', { type: 'polygon', data: { measure: { kind: 'area' } } }],
  ['Survey Marker', { type: 'highlight-survey' }],
];

test('a mark is named for what it is, not for the shape it is drawn with', () => {
  for (const [name, mark] of MARKS) assert.equal(markKindTitle(markKindOf(mark)), name, JSON.stringify(mark));
});

test('a mark that is gone is named from the logged type word alone', () => {
  assert.equal(markKindPhrase(markKindOf(null, 'Rect')), 'a rectangle');
  assert.equal(markKindPhrase(markKindOf(null, 'counter')), 'a counter');
  assert.equal(markKindPhrase(markKindOf(null, 'who-knows')), 'a mark');
});

test('every kind has all its words', () => {
  for (const key of MARK_KIND_KEYS) assert.match(markKindPhrase(key), /^an? \S/);
});

test('the PDF subject uses the same names', () => {
  const subject = (mark, subtype) => {
    const meta = buildPdfAppAnnotationMetadata({ id: 'x', ...mark }, { pageNumber: 1 });
    return readableMarkSubject({ subtype, appType: meta.appType, markKind: meta.flags.markKind });
  };
  assert.equal(subject({ type: 'path', tool: 'highlighter' }, 'Ink'), 'Highlighter');
  assert.equal(subject({ type: 'path', tool: 'pen' }, 'Ink'), 'Pen');
  assert.equal(subject({ type: 'textbox', data: { stampPreset: 'approved' } }, 'FreeText'), 'Stamp');
  assert.equal(subject({ type: 'rect', data: { link: { type: 'page', page: 2 } } }, 'Square'), 'Hyperlink');
});

test('an angle is degrees, whatever the page scale, and is never added up', () => {
  const corner = { type: 'polyline', id: 'n1', points: [{ x: 100, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 100 }] };
  const scale = { ptPerUnit: 18, unit: 'ftin' };
  const rows = buildMarkupRows({ 1: { objects: [stampMeasure(corner, 'angle', scale)] } });
  assert.equal(rows[0].measure.name, 'Angle');
  assert.equal(rows[0].measure.quantity, 90);
  assert.equal(rows[0].measure.unit, 'degrees');
  assert.deepEqual(markupTotals(rows), []);
  assert.match(markupRowsToCsv(rows), /,90,degrees,/);
});
