// Survey #1878: Two distinct open PDFs must never collide in the module-level
// page raster / thumbnail caches, even when pdf.js produces identical
// `fingerprints[0]` (shared trailer /ID[0], identical first-1024-byte header,
// or missing fingerprints). Meanwhile, page-view operations (rotate, move,
// duplicate) over the SAME base document keep sharing that document's cache.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument, PDFHexString } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { applyPageViewOperation, createPageView } from '../src/utils/pageViewDocument.js';
import { rasterDocBasePrefix, rasterDocKey, rasterPageId } from '../src/utils/pdfRasterDocKey.js';

function fakeBasePdf({ fingerprints = ['shared-fp-0', null], numPages = 2 } = {}) {
  return {
    numPages,
    fingerprints,
    fingerprint: fingerprints?.[0] ?? null,
    getPage: async (n) => ({
      pageNumber: n,
      rotate: 0,
      view: [0, 0, 792, 612],
      getViewport: ({ scale = 1, rotation = 0 } = {}) => {
        const turned = ((rotation % 180) + 180) % 180 !== 0;
        return { width: (turned ? 612 : 792) * scale, height: (turned ? 792 : 612) * scale, scale, rotation };
      },
    }),
  };
}

test('two open documents with identical fingerprints[0] never collide at 0°, 90°, 180°, 270°, or 360° -> 0°', () => {
  const quokka = fakeBasePdf({ fingerprints: ['b44f1bdb335cb34fbb1af5b5bff37726', '11111111111111111111111111111111'] });
  const alpine = fakeBasePdf({ fingerprints: ['b44f1bdb335cb34fbb1af5b5bff37726', '22222222222222222222222222222222'] });

  assert.notEqual(rasterDocBasePrefix(quokka), rasterDocBasePrefix(alpine));
  assert.notEqual(rasterDocKey(quokka, ''), rasterDocKey(alpine, ''));
  assert.notEqual(rasterDocKey(quokka, '~uniform-lines'), rasterDocKey(alpine, '~uniform-lines'));

  // Simulate rotating Alpine through 0° -> 90° -> 180° -> 270° -> 360° (0°)
  let alpineView = createPageView(alpine);
  const quokkaIds = new Set();
  for (const rot of [0, 90, 180, 270]) {
    quokkaIds.add(rasterPageId(quokka, 0, rot, ''));
  }

  const alpineAt0 = rasterPageId(alpineView, 0, 0, '');
  assert.equal(alpineAt0, rasterPageId(alpine, 0, 0, ''), 'page view shares its own base doc namespace');
  assert.equal(quokkaIds.has(alpineAt0), false, 'Alpine at 0° must not collide with Quokka at 0°');

  // 90°
  alpineView = applyPageViewOperation(alpineView, { type: 'rotate', page: 1, delta: 90 });
  const alpineAt90 = rasterPageId(alpineView, 0, 0, '');
  assert.notEqual(alpineAt90, alpineAt0);
  assert.equal(quokkaIds.has(alpineAt90), false);

  // 180°
  alpineView = applyPageViewOperation(alpineView, { type: 'rotate', page: 1, delta: 90 });
  const alpineAt180 = rasterPageId(alpineView, 0, 0, '');
  assert.notEqual(alpineAt180, alpineAt90);
  assert.equal(quokkaIds.has(alpineAt180), false);

  // 270°
  alpineView = applyPageViewOperation(alpineView, { type: 'rotate', page: 1, delta: 90 });
  const alpineAt270 = rasterPageId(alpineView, 0, 0, '');
  assert.notEqual(alpineAt270, alpineAt180);
  assert.equal(quokkaIds.has(alpineAt270), false);

  // 360° -> 0° round-trip: returns to Alpine's own 0° key, never Quokka's
  alpineView = applyPageViewOperation(alpineView, { type: 'rotate', page: 1, delta: 90 });
  const alpineBackAt0 = rasterPageId(alpineView, 0, 0, '');
  assert.equal(alpineBackAt0, alpineAt0, '360° -> 0° reuses Alpine own 0° raster key');
  assert.notEqual(alpineBackAt0, rasterPageId(quokka, 0, 0, ''), '360° -> 0° must never hit Quokka 0° cache');
});

test('two open documents with missing/null fingerprints never collide on a shared fallback key', () => {
  const docA = fakeBasePdf({ fingerprints: null });
  const docB = fakeBasePdf({ fingerprints: [] });
  assert.notEqual(rasterDocKey(docA, ''), rasterDocKey(docB, ''));
  assert.notEqual(rasterPageId(docA, 0, 0, ''), rasterPageId(docB, 0, 0, ''));
});

test('real pdf-lib PDFs sharing trailer /ID[0] produce identical pdf.js fingerprints[0] yet isolated raster keys', async () => {
  const makePdf = async (secondId) => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    doc.context.trailerInfo.ID = doc.context.obj([
      PDFHexString.of('B44F1BDB335CB34FBB1AF5B5BFF37726'),
      PDFHexString.of(secondId),
    ]);
    return new Uint8Array(await doc.save({ useObjectStreams: false }));
  };
  const bytesA = await makePdf('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  const bytesB = await makePdf('BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB');

  const taskA = pdfjs.getDocument({ data: bytesA, isEvalSupported: false, verbosity: 0 });
  const taskB = pdfjs.getDocument({ data: bytesB, isEvalSupported: false, verbosity: 0 });
  try {
    const pdfA = await taskA.promise;
    const pdfB = await taskB.promise;
    assert.equal(pdfA.fingerprints[0], pdfB.fingerprints[0], 'precondition: pdf.js fingerprints[0] collide');
    assert.notEqual(rasterDocKey(pdfA, ''), rasterDocKey(pdfB, ''), 'rasterDocKey must stay isolated');
    assert.notEqual(rasterPageId(pdfA, 0, 0, ''), rasterPageId(pdfB, 0, 0, ''));
  } finally {
    await taskA.destroy().catch(() => {});
    await taskB.destroy().catch(() => {});
  }
});

test('base prefix clearing isolates tabs, clears both line-weight looks, and avoids doc:1 vs doc:10 prefix collision', () => {
  const docs = Array.from({ length: 12 }, () => fakeBasePdf({ fingerprints: ['same-fp', null] }));
  const first = docs[0];
  const tenth = docs[9];
  const prefixFirst = rasterDocBasePrefix(first);
  const normalFirst = `${rasterPageId(first, 0, 0, '')}@1.00000`;
  const uniformFirst = `${rasterPageId(first, 0, 0, '~uniform-lines')}@1.00000`;
  const normalTenth = `${rasterPageId(tenth, 0, 0, '')}@1.00000`;

  assert.equal(normalFirst.startsWith(prefixFirst), true, 'clears normal look of unloading doc');
  assert.equal(uniformFirst.startsWith(prefixFirst), true, 'clears uniform-lines look of unloading doc');
  assert.equal(normalTenth.startsWith(prefixFirst), false, 'delimiter prevents doc:N| from matching doc:N0|');

  // PAGE_THUMB_LISTENERS guard (`pageId.startsWith(`${docKey}:`)`) cannot cross-fire across tabs
  const keyA = rasterDocKey(docs[0], '');
  const keyB = rasterDocKey(docs[1], '');
  const emittedByA = rasterPageId(docs[0], 0, 0, '');
  assert.equal(emittedByA.startsWith(`${keyA}:`), true);
  assert.equal(emittedByA.startsWith(`${keyB}:`), false, 'Tab B listener must ignore Tab A thumb offers');
});

test('PdfjsViewerContainer delegates rasterDocKey to pdfRasterDocKey and never keys cache on fingerprints[0]', () => {
  const src = readFileSync(new URL('../src/components/PdfjsViewerContainer.jsx', import.meta.url), 'utf8');
  assert.match(src, /from '\.\.\/utils\/pdfRasterDocKey\.js'/);
  assert.match(src, /return buildRasterDocKey\(pdf, uniformLineWeightKeySuffix\(\)\);/);
  assert.match(src, /pageRasterCacheClearDocument\(rasterDocBasePrefix\(prev\)\);/);
  assert.doesNotMatch(src, /base\?\.fingerprints && base\.fingerprints\[0\]/);
});
