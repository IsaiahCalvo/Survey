// The exported callout is the callout on the page: same box, border, fill and
// opacity. And every mark says what it is, when it was made, how it is dashed
// and how see-through it is, for apps that redraw it (Acrobat, Bluebeam).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFNumber, decodePDFRawStream } from 'pdf-lib';
import { savePDFWithAnnotationsPdfLib } from '../src/utils/pdfAnnotationsPdfLib.js';

const PAGE_SIZES = { 1: { width: 200, height: 200 } };

const exportDicts = async (annotations, callouts = []) => {
  const source = await PDFDocument.create();
  source.addPage([200, 200]);
  const raw = await source.save();
  const bytes = await savePDFWithAnnotationsPdfLib(
    { name: 'a.pdf', arrayBuffer: async () => raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) },
    annotations, PAGE_SIZES, null, { returnBytes: true, callouts },
  );
  const doc = await PDFDocument.load(bytes);
  const annots = doc.getPage(0).node.lookup(PDFName.of('Annots'));
  return { doc, dicts: annots.asArray().map((ref) => doc.context.lookup(ref)) };
};

const text = (dict, key) => dict.lookup(PDFName.of(key))?.decodeText?.() ?? dict.lookup(PDFName.of(key))?.toString?.();
const inkOf = (dict) => Buffer.from(decodePDFRawStream(
  dict.lookup(PDFName.of('AP')).lookup(PDFName.of('N')),
).decode()).toString('latin1');

const callout = (style = {}) => ({
  id: 'c1',
  pageNumber: 1,
  createdAt: '2026-01-02T03:04:05.000Z',
  arrowTip: { x: 0.1, y: 0.1 },
  knee: { x: 0.2, y: 0.2 },
  textBoxPosition: { x: 0.3, y: 0.2 },
  textBoxWidth: 0.4,
  textBoxHeight: 0.1,
  text: 'Move wall',
  style: { fontColor: '#1e293b', fontSize: 20, borderColor: '#ff0000', lineThickness: 2, ...style },
});

const textPart = ({ dicts }) => dicts.find((dict) => text(dict, 'Subtype') === 'FreeText');

test('a callout with no fill does not paint white over the plan', async () => {
  const ink = inkOf(textPart(await exportDicts({}, [callout({ fillColor: 'transparent' })])));
  assert.doesNotMatch(ink, /1 1 1 rg/);
});

test('a callout keeps the fill, the border and the descender room the page shows', async () => {
  const part = textPart(await exportDicts({}, [callout({ fillColor: '#00ff00', fillOpacity: 1 })]));
  const ink = inkOf(part);
  assert.match(ink, /0 1 0 rg/);
  assert.match(ink, /1\.4 w/);
  // Stored box 20 pt tall, 20 pt text: the page draws it 27 pt tall.
  const rect = part.lookup(PDFName.of('Rect')).asArray().map((n) => n.asNumber());
  const rd = part.lookup(PDFName.of('RD')).asArray().map((n) => n.asNumber());
  assert.ok(Math.abs((rect[3] - rect[1] - rd[1] - rd[3]) - 27) < 0.01);
});

test('callout parts and counters carry a date and a subject people can read', async () => {
  const { dicts } = await exportDicts({ 1: { objects: [
    { type: 'circle', id: 'n1', left: 20, top: 150, radius: 10, fill: '#ff0000', data: { type: 'counter', id: 'n1', displayNumber: 1 } },
  ] } }, [callout()]);
  assert.equal(dicts.length, 4);
  for (const dict of dicts) {
    assert.match(text(dict, 'M'), /^D:\d{14}/);
    assert.match(text(dict, 'CreationDate'), /^D:\d{14}/);
  }
  assert.deepEqual(new Set(dicts.map((dict) => text(dict, 'Subj'))), new Set(['Counter', 'Callout']));
  const part = dicts.find((dict) => text(dict, 'Subj') === 'Callout');
  assert.match(text(part, 'CreationDate'), /^D:20260102030405/);
});

test('a dashed or see-through shape says so in its own entries', async () => {
  const { dicts } = await exportDicts({ 1: { objects: [
    { type: 'rect', id: 'r1', left: 20, top: 20, width: 50, height: 30, stroke: '#ff0000', strokeWidth: 2, strokeDashArray: [6, 4], fill: 'transparent' },
    { type: 'line', id: 'l1', x1: 20, y1: 100, x2: 90, y2: 120, stroke: 'rgba(255, 0, 0, 0.4)', strokeWidth: 2 },
    { type: 'rect', id: 'r2', left: 100, top: 20, width: 50, height: 30, stroke: '#ff0000', strokeWidth: 2, fill: 'transparent' },
  ] } });
  const byName = Object.fromEntries(dicts.map((dict) => [text(dict, 'NM'), dict]));
  const border = byName.r1.lookup(PDFName.of('BS'));
  assert.equal(border.get(PDFName.of('S')).toString(), '/D');
  assert.deepEqual(border.lookup(PDFName.of('D')).asArray().map((n) => n.asNumber()), [6, 4]);
  assert.equal(byName.l1.lookup(PDFName.of('CA'), PDFNumber).asNumber(), 0.4);
  assert.equal(byName.r2.get(PDFName.of('BS')), undefined);
  assert.equal(byName.r2.get(PDFName.of('CA')), undefined);
});
