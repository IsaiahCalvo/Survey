// A Visio drawing comes in as Visio draws it (KAL-1017). The reader is one file set for Survey and Walkthru.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFArray, PDFDocument, decodePDFRawStream } from 'pdf-lib';
import { readVisioXml } from '../src/utils/visio/visio-read.ts';
import { visioPagePdf } from '../src/utils/visio/visio-page-import.ts';

const xml = (text) => readVisioXml(new TextEncoder().encode(text));
const cell = (name, value) => `<Cell N="${name}" V="${value}"/>`;
const row = (kind, x, y, more = '') => `<Row T="${kind}">${cell('X', x)}${cell('Y', y)}${more}</Row>`;
const page = (shapes, settings = cell('PageWidth', 12) + cell('PageHeight', 8), more = {}) => ({
  id: '1', name: 'Page 1', image: () => undefined,
  contents: xml(`<PageContents><Shapes>${shapes}</Shapes></PageContents>`), settings: xml(`<PageSheet>${settings}</PageSheet>`), ...more,
});
const operators = async (part, masters) => {
  const pdf = await PDFDocument.load((await visioPagePdf(part, masters)).bytes);
  const refs = pdf.getPage(0).node.Contents();
  assert.ok(refs instanceof PDFArray);
  return refs.asArray().map((ref) => new TextDecoder().decode(decodePDFRawStream(pdf.context.lookup(ref)).decode())).join('\n');
};
const line = (cells = '', geometry = row('MoveTo', 0, 0) + row('LineTo', 2, 0)) => `<Shape>${cell('Width', 2)}${cell('Height', 2)}${cell('PinX', 1)}${cell('PinY', 1)}${cells}<Section N="Geometry" IX="0">${cell('NoFill', 1)}${geometry}</Section></Shape>`;
const box = (cells = '', words = '') => `<Shape>${cell('Width', 2)}${cell('Height', 1)}${cell('PinX', 1)}${cell('PinY', 0.5)}${cells}<Section N="Geometry" IX="0">${row('MoveTo', 0, 0)}${row('LineTo', 2, 0)}${row('LineTo', 2, 1)}${row('LineTo', 0, 1)}${row('LineTo', 0, 0)}</Section>${words}</Shape>`;

test('a scaled plan comes in at its paper size, with its hidden layer left out', async () => {
  const text = (x) => cell('Width', 96) + cell('Height', 96) + cell('PinX', x) + cell('PinY', 384);
  const part = page(
    `<Shape>${text(576)}${cell('LayerMember', 0)}<Text>Shown</Text></Shape><Shape>${text(576)}${cell('LayerMember', 1)}<Text>Hidden</Text></Shape>`,
    `${cell('PageWidth', 1152)}${cell('PageHeight', 768)}${cell('PageScale', 0.125)}${cell('DrawingScale', 12)}<Section N="Layer"><Row IX="0">${cell('Visible', 1)}</Row><Row IX="1">${cell('Visible', 0)}</Row></Section>`,
  );
  const { width, height } = await visioPagePdf(part);
  assert.deepEqual([width, height], [864, 576]);
  const ink = await operators(part);
  assert.match(ink, /53686F776E/);
  assert.doesNotMatch(ink, /48696464656E/);
});

test('a curve is drawn as a curve', async () => {
  // A quarter circle as one rational curve: every point is 2 inches from the corner.
  const quarter = row('MoveTo', 2, 0) + row('NURBSTo', 0, 2, cell('A', 0) + cell('B', 1) + cell('C', 0) + cell('D', 1) + cell('E', 'NURBS(1,2,1,1,2,2,0,0.70710678)'));
  const points = [...(await operators(page(line('', quarter)))).matchAll(/([\d.]+) ([\d.]+) l\b/g)].map((found) => Math.hypot(Number(found[1]), Number(found[2])));
  assert.ok(points.length > 10);
  for (const far of points) assert.ok(Math.abs(far - 144) < 0.01, `${far}`);
});

test('line ends sit at the ends they belong to, and a plain line has none', async () => {
  assert.equal([...(await operators(page(line()))).matchAll(/ m\b/g)].length, 1);
  const arrow = await operators(page(line(cell('EndArrow', 4))));
  // The filled arrow's tip is the line's end, and it opens back toward the start.
  const tip = arrow.match(/144 0 m\s+([\d.]+) (-?[\d.]+) l\s+([\d.]+) (-?[\d.]+) l/);
  assert.ok(tip, arrow);
  assert.ok(Number(tip[1]) < 144 && Number(tip[3]) < 144 && Number(tip[2]) * Number(tip[4]) < 0);
  assert.match(arrow, /f\*/);
  assert.match(await operators(page(line(cell('BeginArrow', 4)))), /(^|\s)0 0 m[\s\S]*\s0 0 m\s+[\d.]+ -?[\d.]+ l/);
  // The dot (10) and the crow's foot with a ring (29).
  assert.ok([...(await operators(page(line(cell('EndArrow', 10))))).matchAll(/ l\b/g)].length > 40);
  assert.match(await operators(page(line(cell('EndArrow', 29)))), /1 1 1 rg/);
});

test('a connector with no path of its own runs between its ends', async () => {
  const connector = `<Shape>${cell('Width', 3)}${cell('Height', 1)}${cell('BeginX', 1)}${cell('BeginY', 1)}${cell('EndX', 4)}${cell('EndY', 2)}</Shape>`;
  assert.match(await operators(page(connector)), /72 72 m\s+288 144 l/);
});

test('dashes, hatches, see-through fills and rounded corners', async () => {
  assert.match(await operators(page(line(cell('LinePattern', 19) + cell('LineWeight', 0.02)))), /\[15\.84 7\.\d+ 1\.44 7\.\d+ 1\.44 7\.\d+\] 0 d/);
  const hatched = await operators(page(box(cell('FillPattern', 2) + cell('FillForegnd', '#0000ff') + cell('FillBkgnd', '#ffffff'))));
  assert.match(hatched, /1 1 1 rg/);
  assert.match(hatched, /W\*\s+n\s+0 0 1 RG/);
  assert.match(await operators(page(box(cell('FillForegndTrans', 0.6)))), /\/GS\S* gs/);
  assert.doesNotMatch(await operators(page(box())), / gs\b/);
  const round = await operators(page(box(cell('Rounding', 0.25))));
  assert.doesNotMatch(round, /(^|\s)0 0 [ml]\b/);
  assert.match(round, /(^|\s)18(\.0\d*)? 0 l\b/);
});

test('words outside plain Latin are written, not question marks', async () => {
  const ink = await operators(page(box('', '<Text>12\u2032 6\u2033 \u0414\u0432\u0435\u0440\u044c</Text>')));
  assert.doesNotMatch(ink, /3F/);
  assert.ok([...ink.matchAll(/ Tj/g)].length > 1);
});

test('a picture that a PDF can’t hold leaves a box with words, never a silent gap (KAL-1016)', async () => {
  const shape = `<Shape>${cell('Width', 3)}${cell('Height', 2)}${cell('PinX', 4)}${cell('PinY', 5)}${cell('LocPinX', 1)}${cell('LocPinY', 0.5)}<ForeignData><Rel r:id="rId1"/></ForeignData></Shape>`;
  // An old Windows drawing (EMF): no browser can draw it.
  const emf = Uint8Array.of(1, 0, 0, 0, 108, 0, 0, 0);
  const ink = await operators(page(shape, undefined, { image: () => emf }));
  assert.match(ink, /216 324 m\s+432 324 l\s+432 468 l\s+216 468 l\s+h\s+S/);
  assert.ok(ink.includes(Buffer.from('Picture not shown').toString('hex').toUpperCase()));
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGxoAAAAASUVORK5CYII=', 'base64'));
  const drawn = await operators(page(shape, undefined, { image: () => png }));
  assert.match(drawn, / Do/);
  assert.ok(!drawn.includes(Buffer.from('Picture not shown').toString('hex').toUpperCase()));
});
