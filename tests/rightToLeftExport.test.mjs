// Hebrew and Arabic in an exported PDF read as they do on screen, and a mark
// (an Arabic dot, a Hebrew point, a Thai tone) sits over its letter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, decodePDFRawStream } from 'pdf-lib';
import {
  buildTextFontRuns, drawTextRun, embedUnicodeFallbackFonts, widthOfTextRunsAtSize,
} from '../src/utils/pdfUnicodeText.js';

async function setUp(texts) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fallbacks = await embedUnicodeFallbackFonts(doc, { texts, probeFont: font });
  return { doc, runs: (text) => buildTextFontRuns(text, font, fallbacks).runs };
}

test('words read from the right change places; numbers and Latin names do not', async () => {
  const lines = {
    'שלום עולם': ['עולם', ' ', 'שלום'],
    'غرفة 12 باب': ['باب', ' ', '12', ' ', 'غرفة'],
    'Room שלום (דלת 3) ok': ['Room (3 ', 'דלת', ') ', 'שלום', ' ok'],
  };
  const { runs } = await setUp(Object.keys(lines));
  for (const [text, drawn] of Object.entries(lines)) {
    const parts = runs(text).map((run) => run.text);
    assert.equal(parts.join(''), drawn.join(''), text);
  }
  assert.deepEqual(runs('Room 204').map(({ text }) => text), ['Room 204']);
});

test('a mark is moved over its letter, and the width is the shaped one', async () => {
  const words = ['بَيْتٌ', 'שָׁלוֹם', 'น้ำ'];
  const { doc, runs } = await setUp(words);
  for (const word of words) {
    const page = doc.addPage([300, 100]);
    const [run] = runs(word);
    drawTextRun(page, run, { x: 10, y: 10, size: 20 });
    assert.ok(!Object.hasOwn(run.font, 'encodeText'), 'the font is left as it was');
    const { positions } = run.font.embedder.font.layout(word.replace('\u0e49\u0e33', '\u0e4d\u0e49\u0e32'));
    const units = positions.reduce((sum, { xAdvance }) => sum + xAdvance, 0);
    assert.ok(Math.abs(widthOfTextRunsAtSize([run], 20) - (units * 20) / run.font.embedder.font.unitsPerEm) < 1e-6);
  }
  const saved = await PDFDocument.load(await doc.save());
  for (const page of saved.getPages()) {
    const content = page.node.Contents();
    const stream = content.asArray ? saved.context.lookup(content.get(0)) : content;
    const body = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
    assert.match(body, /\[[^\]]*-?\d[^\]<]*<[0-9A-F]{4}>[^\]]*\] TJ/);
    assert.match(body, /<> Tj/);
  }
});
