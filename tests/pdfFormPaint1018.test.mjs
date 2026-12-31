// KAL-1018: "Copy area as image" left out a form's boxes and what was typed in them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isDrawnWithThePage, onlyTheseFields, pageFormRenderOptions, pageRenderOptions } from '../src/utils/pdfFormPaint.js';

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

// KAL-1053: a signed sheet looked unsigned: nothing drew the signature.
test('what nothing else draws comes with the page: a signature, a button, a watermark, an odd kind', async () => {
  const seen = (mark) => isDrawnWithThePage({ id: '1R', hasAppearance: true, ...mark });
  assert.deepEqual([{ subtype: 'Widget', fieldType: 'Sig' }, { subtype: 'Widget', fieldType: 'Btn', pushButton: true }, { subtype: 'Watermark' }, { subtype: '3D' }, { subtype: 'ADSK_Thing' }].map(seen), Array(5).fill(true));
  assert.deepEqual([{ subtype: 'Widget', fieldType: 'Tx' }, { subtype: 'Widget', fieldType: 'Btn', checkBox: true }, { subtype: 'Highlight' }, { subtype: 'Popup' }, { subtype: 'Link' }, { subtype: 'Widget', fieldType: 'Sig', hasAppearance: false }].map(seen), Array(6).fill(false));
  const importer = readFileSync(new URL('../src/utils/pdfAnnotationImporter.js', import.meta.url), 'utf8');
  for (const [, name] of /const SUPPORTED_SUBTYPES = \[([\s\S]*?)\];/.exec(importer)[1].matchAll(/'(\w+)'/g)) assert.equal(seen({ subtype: name }), false, `${name} would be drawn twice`);
});

test('a page asks once, and is drawn as before when it has none of these', async () => {
  let asked = 0; const page = (marks) => ({ getAnnotations: async () => { asked += 1; return marks; } });
  const plain = page([{ id: '7R', subtype: 'Highlight', hasAppearance: true }]);
  assert.deepEqual(await pageRenderOptions(plain), { annotationMode: 0 }); await pageRenderOptions(plain); assert.equal(asked, 1);
  const signed = await pageRenderOptions(page([{ id: '9R', subtype: 'Widget', fieldType: 'Sig', hasAppearance: true }, { id: '7R', subtype: 'Highlight', hasAppearance: true }]));
  assert.equal(signed.annotationMode, 1);
  assert.deepEqual(steps.map((_, i) => signed.operationsFilter(i, list)), [true, false, true, false, false, true, true, true, true]);
});

test('an app that draws every mark of a PDF by itself keeps them off the page (KAL-1053)', async () => {
  const { leaveFileMarksToTheApp, pageRenderOptions } = await import('../src/utils/pdfFormPaint.js');
  const page = { getAnnotations: async () => [{ id: '7R', subtype: 'Widget', fieldType: 'Sig', hasAppearance: true }] };
  assert.equal((await pageRenderOptions(page)).annotationMode, 1);
  leaveFileMarksToTheApp();
  try { assert.deepEqual(await pageRenderOptions(page), { annotationMode: 0 }); } finally { leaveFileMarksToTheApp(false); }
  assert.equal((await pageRenderOptions(page)).annotationMode, 1);
});
