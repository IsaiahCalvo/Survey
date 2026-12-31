// Signs nobody sees, in words copied from Word, PowerPoint or a file's
// properties: not kept from a paste, never drawn in a PDF (KAL-1053).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { cleanPastedText } from '../src/utils/pastedText.js';
import { buildTextFontRuns, embedUnicodeFallbackFonts, widthOfTextRunsAtSize } from '../src/utils/pdfUnicodeText.js';

test('a paste keeps the words and drops what nobody sees', () => {
  assert.equal(cleanPastedText('\u200e12\u200e/\u200e30\u200e/\u200e2026'), '12/30/2026');
  assert.equal(cleanPastedText('soft\u00adhyphen zero\u200bwidth\ufeff'), 'softhyphen zerowidth');
  assert.equal(cleanPastedText('one\u000btwo\r\nthree\u2028four\u0007'), 'one\ntwo\nthree\nfour');
  assert.equal(cleanPastedText('Tag\tRoom 3:05\u202fPM \u201cok\u201d 👷🏽\u200d♀️'), 'Tag\tRoom 3:05\u202fPM \u201cok\u201d 👷🏽\u200d♀️');
});

test('a language that needs such a sign keeps it', () => {
  assert.equal(cleanPastedText('שלום \u200e(12)\u200e'), 'שלום \u200e(12)\u200e');
  assert.equal(cleanPastedText('ភាសា\u200bខ្មែរ'), 'ភាសា\u200bខ្មែរ');
  assert.equal(cleanPastedText('क्\u200dष'), 'क्\u200dष');
});

test('in the PDF they take no room and no sign', async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pairs = [['\u200e12\u200e/\u200e30', '12/30'], ['soft\u00adhyphen', 'softhyphen'], ['zero\u200bwidth\u200dend', 'zerowidthend'], ['join\u2060ed\u0007', 'joined'], ['a\u2028b', 'a b']];
  const fallbacks = await embedUnicodeFallbackFonts(pdf, { texts: [...pairs.map(([a]) => a), 'Привет'], probeFont: font });
  assert.ok(fallbacks.length > 0);
  for (const [text, seen] of pairs) {
    const { runs, dropped } = buildTextFontRuns(text, font, fallbacks);
    assert.deepEqual(runs.map((run) => run.text), [seen]);
    assert.deepEqual(dropped, []);
    assert.equal(widthOfTextRunsAtSize(runs, 12), font.widthOfTextAtSize(seen, 12));
  }
});
