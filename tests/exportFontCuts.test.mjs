import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  buildTextFontRuns, collectDrawnTextSamples, embedUnicodeFallbackFonts, widthOfTextRunsAtSize,
} from '../src/utils/pdfUnicodeText.js';

const WORDS = 'Осмотр камеры, Κάμερα, Łódź, Đường';
const boxes = [
  { text: WORDS },
  { text: WORDS, fontWeight: 'bold' },
  { text: WORDS, fontStyle: 'italic' },
  { text: WORDS, style: { bold: true, italic: true } },
];

test('bold and italic words in Russian, Greek, Polish and Vietnamese print bold and italic', async () => {
  const doc = await PDFDocument.create();
  const faces = [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique];
  const fonts = await Promise.all(faces.map((face) => doc.embedFont(face)));
  const texts = collectDrawnTextSamples(boxes.map((object) => ({ object })));
  const fallbacks = await embedUnicodeFallbackFonts(doc, { texts, probeFont: fonts[0] });
  assert.deepEqual(fallbacks.map((record) => record.cut), ['Regular', 'Bold', 'Italic', 'BoldItalic']);
  const drawnIn = fonts.map((font) => {
    const { runs, dropped } = buildTextFontRuns(WORDS, font, fallbacks);
    assert.deepEqual(dropped, []);
    assert.ok(widthOfTextRunsAtSize(runs, 12) > 0);
    return [...new Set(runs.filter((run) => run.font !== font).map((run) => run.font.name))];
  });
  assert.deepEqual(drawnIn, [['SurveySans-Regular'], ['SurveySans-Bold'], ['SurveySans-Italic'], ['SurveySans-BoldItalic']]);
});

test('a plain box fetches one cut, and a cut nobody asked for falls back to the one that is here', async () => {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fallbacks = await embedUnicodeFallbackFonts(doc, { texts: ['Осмотр'], probeFont: bold });
  assert.deepEqual(fallbacks.map((record) => record.cut), ['Regular']);
  const { runs, dropped } = buildTextFontRuns('Осмотр', bold, fallbacks);
  assert.deepEqual([runs.map((run) => run.font.name), dropped], [['SurveySans-Regular'], []]);
});

test('Russian is as wide in the PDF as in Arial on the screen', async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fallbacks = await embedUnicodeFallbackFonts(doc, { texts: ['Камера'], probeFont: font });
  // К 0.583, а 0.556, м 0.688, е 0.556, р 0.556, а 0.556: Arial's own widths.
  assert.ok(Math.abs(widthOfTextRunsAtSize(buildTextFontRuns('Камера', font, fallbacks).runs, 1) - 3.495) < 0.02);
});
