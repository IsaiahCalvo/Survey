// Cells copied from Excel into a text box have tabs between them. No font has
// a sign for a tab, so the PDF left it out: "Tag, Type" read "TagType".
import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { buildTextFontRuns, widthOfTextRunsAtSize } from '../src/utils/pdfUnicodeText.js';

const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
const stop = font.widthOfTextAtSize(' ', 12) * 8;
const startOfLast = (text) => widthOfTextRunsAtSize(buildTextFontRuns(text, font).runs.slice(0, -1), 12);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('a tab goes to the next stop, so columns line up as on screen', () => {
  near(startOfLast('C-1\tDome'), stop);
  near(startOfLast('Tag\tType'), stop);
  near(startOfLast('C-1204\tPTZ'), stop * 2);
  near(startOfLast('Tag\tType\tRoom'), startOfLast('C-1\tDome\tLobby'));
  near(startOfLast('\t\tx'), stop * 2);
});

test('a tab is drawn as a space and is not reported as a lost sign', () => {
  const { runs, dropped } = buildTextFontRuns('Tag\tType', font);
  assert.deepEqual(runs.map((run) => run.text), ['Tag', ' ', 'Type']);
  assert.deepEqual(dropped, []);
});

test('a line with no tab is still one run', () => {
  assert.deepEqual(buildTextFontRuns('two  spaces', font).runs.map((run) => run.text), ['two  spaces']);
});
