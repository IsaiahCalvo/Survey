// KAL-1018: "Copy area as image" left out a form's boxes and what was typed in them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { onlyTheseFields, pageFormRenderOptions } from '../src/utils/pdfFormPaint.js';

const [DEPENDENCY, DRAW, BEGIN, END] = [1, 91, 80, 81];
const steps = [[DRAW], [BEGIN, ['7R']], [DEPENDENCY, ['font']], [DRAW], [END], [BEGIN, ['9R']], [DRAW], [END], [DRAW]];
const list = { fnArray: steps.map(([fn]) => fn), argsArray: steps.map(([, args]) => args ?? null) };

test('the page and its form fields are drawn, the PDF\'s other marks are not', () => {
  const run = onlyTheseFields(new Set(['9R']));
  assert.deepEqual(steps.map((_, i) => run(i, list)), [true, false, true, false, false, true, true, true, true]);
});

test('a page with fields is drawn with what was typed; any other page as before', async () => {
  const page = (marks) => ({ getAnnotations: async () => marks });
  const form = await pageFormRenderOptions(page([{ id: '9R', subtype: 'Widget' }, { id: '7R', subtype: 'Highlight' }]));
  assert.equal(form.annotationMode, 3);
  assert.equal(typeof form.operationsFilter, 'function');
  assert.deepEqual(await pageFormRenderOptions(page([{ id: '7R', subtype: 'Highlight' }])), { annotationMode: 0 });
  assert.deepEqual(await pageFormRenderOptions({ getAnnotations: async () => { throw new Error('gone'); } }), { annotationMode: 0 });
  assert.match(readFileSync(new URL('../src/services/thumbnailRender.js', import.meta.url), 'utf8'), /page\.render\(\{ canvasContext: context, viewport, \.\.\.\(await pageFormRenderOptions\(page\)\) \}\)/);
});
