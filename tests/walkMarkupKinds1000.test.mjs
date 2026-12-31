// KAL-1000: a mark drawn in Walkthru reaches Survey as the same kind of mark,
// with its colour, width and settings. It used to come as a thin plain line,
// a tiny circle or not at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { walkMarkups } from '../src/suite/walkMarkup.js';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { jobToWalk } from '../src/suite/jobPackage.js';
import { walkFromJobFile } from '../src/suite/walkSheets.js';
import { isAudioNote } from '../src/utils/audioNote.js';
import { quadTurn } from '../src/utils/textMarkupTurn.js';

const PAGE = { width: 1000, height: 500, rotation: 0 };
const at = (x, y) => ({ xPct: x / 1000, yPct: y / 500 });
const box = (l, t, r, b) => [at(l, t), at(r, t), at(r, b), at(l, b), at(l, t)];
const line = (points, extra) => ({ points, geometry: { type: 'centerline', segments: [points] }, color: '#112233', opacity: 1, widthPx: 4, ...extra });
const ring = (cx, cy, rx, ry, turn = 0) => Array.from({ length: 33 }, (_, i) => {
  const a = ((i % 32) / 32) * Math.PI * 2;
  const [x, y] = [rx * Math.cos(a), ry * Math.sin(a)];
  return at(cx + x * Math.cos(turn) - y * Math.sin(turn), cy + x * Math.sin(turn) + y * Math.cos(turn));
});
const near = (actual, wanted, message) => assert.ok(Math.abs(actual - wanted) < 0.02, `${message || ''} ${actual} should be ${wanted}`);

let next = 0;
const send = (stroke, { kind = 'pen', page = PAGE, linkPage, id = 'm1' } = {}) => {
  const markups = walkMarkups({ id, kind, stroke, created_at: '2026-12-24T00:00:00Z' }, { pageId: 'P01', pageIdOf: (floor, index) => (floor === 'f' ? `P0${index + 1}` : undefined) });
  let byPage = {};
  const meta = {};
  importJobMarkups({
    handle: { getByPage: () => byPage, applyByPage: (all) => { byPage = all; }, getMeta: (key) => meta[key], setMeta: (key, value) => { meta[key] = value; } },
    floor: { markups: JSON.parse(JSON.stringify(markups)).map((mark) => ({ mark, pageNumber: 1, linkPage })) },
    pageSize: () => page, jobId: 'walk', newId: () => `new-${++next}`,
  });
  return { markups, marks: byPage[1]?.objects || [] };
};

test('an ellipse arrives at its own size, turned, filled and dashed', () => {
  const { marks: [mark] } = send(line(ring(300, 200, 100, 40, Math.PI / 6), {
    rotationDeg: 30, lineStyle: 'dashed', opacity: 0.5, shape: { kind: 'ellipse', fillColor: '#abcdef', fillOpacity: 0.25 },
  }));
  assert.equal(mark.type, 'Ellipse');
  near(mark.rx, 100); near(mark.ry, 40); near(mark.left, 200); near(mark.top, 160);
  assert.equal(mark.angle, 30);
  assert.equal(mark.strokeWidth, 3);
  assert.equal(mark.stroke, 'rgba(17, 34, 51, 0.5)');
  assert.equal(mark.fill, 'rgba(171, 205, 239, 0.25)');
  assert.ok(mark.strokeDashArray?.length);
});

test('a rectangle keeps its hatch, a cloud its shape and bumps', () => {
  const { marks: [rect] } = send(line(box(100, 100, 300, 200), { shape: { kind: 'rect', hatch: 'diagonal' }, subject: 'Wall', note: 'Check', groupId: 'g1', locked: true }));
  assert.deepEqual([rect.type, rect.left, rect.top, rect.width, rect.height], ['Rect', 100, 100, 200, 100]);
  assert.equal(rect.data.hatch.pattern, 'diagonal');
  assert.equal(rect.data.subject, 'Wall');
  assert.equal(rect.data.note, 'Check');
  assert.equal(rect.data.groupId, 'g1');
  assert.ok(rect.data.lockedBy);
  const triangle = [at(100, 100), at(300, 100), at(200, 300), at(100, 100)];
  const { markups: [sent], marks: [cloud] } = send(line(triangle, { lineStyle: 'cloud', shape: { kind: 'polygon', cloudIntensity: 5 } }));
  assert.equal(sent.shape, 'cloud');
  assert.equal(cloud.type, 'polygon');
  assert.equal(cloud.points.length, 3);
  assert.equal(cloud.data.pdfCloudIntensity, 5);
});

test('a measured line keeps its scale, its ends and its bend', () => {
  const measure = { kind: 'length', scale: { ptPerUnit: 18, unit: 'ft', label: '1/4" = 1\'' }, dim: { leader: 12 } };
  const { marks: [mark] } = send(line([at(100, 100), at(280, 100)], {
    measure, shape: { kind: 'line', arrowheadStyle: 'diamond', startArrowheadStyle: 'slash', midpoint: at(190, 150) },
  }));
  assert.equal(mark.type, 'Line');
  assert.deepEqual(mark.data.measure, measure);
  assert.equal(mark.data.arrowheadStyle, 'diamond');
  assert.equal(mark.data.startArrowheadStyle, 'slash');
  near(mark.data.midpoint.x, 190); near(mark.data.midpoint.y, 150);
  // An arrow from before the endings were a choice.
  const old = line([at(0, 0), at(100, 0)], { shape: { kind: 'arrow' } });
  old.geometry.segments.push([at(90, 5), at(100, 0), at(90, -5)]);
  assert.equal(send(old).marks[0].data.arrowheadStyle, 'vShape');
});

test('highlighter ink stays a highlighter, a varied pen keeps its widths', () => {
  const run = [at(10, 10), at(60, 30), at(120, 20)];
  const { marks: [marker] } = send(line(run, { widthPx: 16, opacity: 0.4 }), { kind: 'highlighter' });
  assert.equal(marker.tool, 'highlighter');
  assert.equal(marker.sourceWidth, 12);
  assert.equal(marker.fill, 'rgba(17, 34, 51, 0.4)');
  const { marks: [pen] } = send(line(run, { penType: 'pro', penWidths: [0.5, 1, 1.5] }));
  assert.equal(pen.tool, 'pen');
  assert.deepEqual(pen.data.penWidths, [0.5, 1, 1.5]);
  assert.equal(pen.data.penType, 'pro');
});

test('ink the eraser cut arrives cut, with its holes, never as the whole line', () => {
  const outer = box(100, 100, 200, 120);
  const hole = box(140, 105, 160, 115);
  const { markups, marks } = send({ ...line([at(100, 110), at(400, 110)]), geometry: { type: 'outline', polygons: [[outer, hole], [box(300, 100, 400, 120)]] } });
  assert.deepEqual(markups.map((m) => [m.id, m.shape]), [['m1', 'polygon'], ['m1:outline:1', 'polygon']]);
  // One stroke in two pieces stays one mark.
  assert.equal(marks.length, 1);
  assert.equal(marks[0].type, 'path');
  assert.equal(marks[0].path.filter(([command]) => command === 'M').length, 3);
  assert.equal(marks[0].paperCenterline, undefined);
  assert.equal(marks[0].width, 300);
});

test('words arrive in the same place with their box, font and turn', () => {
  const { marks: [bare] } = send(line(box(100, 100, 300, 150), { widthPx: 1, text: { kind: 'text', value: 'Pull box here', fontSizePx: 16, format: { bold: true, fontFamily: 'Courier' } } }));
  assert.equal(bare.type, 'Textbox');
  assert.equal(bare.fontSize, 12);
  assert.equal(bare.fontFamily, 'Courier New');
  assert.equal(bare.fontWeight, 'bold');
  assert.equal(bare.strokeWidth, 0);
  // 1.5 pt of room in Walkthru, 6 pt here: the box grows so the words don't move.
  near(bare.left, 95.5); near(bare.width, 209);
  const turned = [at(300, 100), at(300, 300), at(200, 300), at(200, 100), at(300, 100)];
  const { marks: [stamp] } = send(line(turned, {
    rotationDeg: 90,
    text: { kind: 'stamp', value: 'REVISE\nAND RESUBMIT', fontSizePx: 44 / 3, format: { borderColor: '#ff4f68', borderWidth: 8 / 3, lineStyle: 'dashed', textAlign: 'center', verticalAlign: 'middle' } },
  }));
  assert.equal(stamp.angle, 90);
  assert.deepEqual([stamp.left, stamp.top, stamp.width, stamp.height].map(Math.round), [150, 150, 200, 100]);
  assert.equal(stamp.strokeWidth, 2);
  near(stamp.fontSize, 11);
  assert.equal(stamp.textAlign, 'center');
  assert.ok(stamp.strokeDashArray?.length);
  near(stamp.lineHeight * stamp.fontSize * 1.13, 18);
});

test('a callout keeps its box, leader, head and colours', () => {
  const frame = box(300, 100, 460, 140);
  const leader = [at(100, 300), at(280, 120), at(300, 120)];
  const { marks: [mark] } = send({
    ...line(frame, { text: { kind: 'callout', value: 'Door', fontSizePx: 16, format: { arrowheadStyle: 'openCircle', borderColor: '#00aa00', borderWidth: 4 } } }),
    geometry: { type: 'centerline', segments: [frame, leader] },
  });
  assert.equal(mark.data.type, 'callout');
  const { legacyCallout: callout } = mark.data;
  near(callout.arrowTip.x, 0.1); near(callout.knee.x, 0.28); near(callout.textBoxWidth, 0.16); near(callout.textBoxHeight, 0.08);
  assert.equal(callout.style.arrowheadStyle, 'openCircle');
  assert.equal(callout.style.borderColor, '#00aa00');
  assert.equal(callout.style.lineThickness, 3);
  assert.equal(callout.style.fontColor, '#112233');
  assert.equal(callout.style.fillColor, '#ffffff');
});

const quad = (l, t, r, b) => [at(l, t), at(r, t), at(l, b), at(r, b)];
test('an underline on words up or down the side of a page goes along the words', () => {
  const stroke = (kind, rotationDeg) => line(box(100, 100, 120, 300), {
    rotationDeg, color: '#0000ff', textMarkup: { kind, text: 'STAIR 2', quads: [[at(100, 100), at(120, 100), at(100, 300), at(120, 300)]] },
  });
  // The words' own corners, from their top left: 270 reads up the page, 90 down it.
  const ends = { 0: [100, 100, 120, 100], 90: [120, 100, 120, 300], 180: [120, 300, 100, 300], 270: [100, 300, 100, 100] };
  for (const [turn, [x1, y1, x2, y2]] of Object.entries(ends)) {
    const { markups: [sent], marks: [mark] } = send(stroke('underline', Number(turn) || undefined));
    // Plot reads the way the words run off the points.
    near(sent.points[0].x * 1000, x1); near(sent.points[0].y * 500, y1); near(sent.points[1].x * 1000, x2); near(sent.points[1].y * 500, y2);
    assert.equal(sent.quads?.length, turn === '0' ? undefined : 1);
    assert.equal(sent.rotationDeg, undefined, 'the box itself is upright');
    const [quad] = mark.data.quads;
    near(quad.x1, x1, turn); near(quad.y1, y1, turn); near(quad.x2, x2, turn); near(quad.y2, y2, turn);
    assert.equal(quadTurn(quad), Number(turn));
  }
  // A turn that is no quarter turn, or a redaction's, says nothing about words.
  assert.equal(send(stroke('underline', 30)).markups[0].quads, undefined);
  const [cut] = walkMarkups({ id: 'r', kind: 'highlighter', stroke: stroke('redact', 270) }, { pageId: 'P01' });
  assert.equal(cut.quads, undefined);
  // On a page saved sideways the corners turn with the page, as every other spot does.
  const [turned] = walkMarkups({ id: 'u', kind: 'highlighter', stroke: stroke('underline', 270) }, { pageId: 'P01', turnOf: () => 90 });
  assert.deepEqual(turned.quads[0], turned.points);
  near(turned.points[0].x, 0.6); near(turned.points[0].y, 0.9); near(turned.points[1].x, 0.2); near(turned.points[1].y, 0.9);
});

test('a highlight on words is one here too, never a pen line; a redaction never comes as a mark', () => {
  for (const kind of ['highlight', 'underline', 'strikeout', 'squiggly']) {
    const { markups: [sent], marks: [mark] } = send(line(box(100, 100, 300, 140), {
      color: '#ffcc00', opacity: 0.6, textMarkup: { kind, text: 'fire alarm', quads: [quad(100, 100, 300, 115), quad(100, 125, 200, 140)] },
    }));
    assert.equal(sent.shape, kind);
    assert.equal(mark.data.markupType, kind);
    assert.equal(mark.data.quads.length, 2);
    assert.equal(mark.data.selectedText, 'fire alarm');
    assert.equal(mark.fill, '#ffcc00');
    assert.equal(mark.opacity, 0.6);
  }
  const { markups: [sent], marks } = send(line(box(100, 100, 300, 140), { textMarkup: { kind: 'redact', text: 'secret', quads: [quad(100, 100, 300, 140)] } }));
  assert.equal(sent.shape, 'redact');
  assert.equal(sent.text, undefined);
  assert.ok(!JSON.stringify(sent).includes('secret'));
  assert.deepEqual(marks, []);
});

test('links go to the same web address, page or part of a page', () => {
  const link = (target, extra) => send(line(box(100, 100, 300, 140), { link: target }), extra).marks[0];
  assert.deepEqual(link({ kind: 'url', href: 'https://example.com/', style: 'dashed' }).data.link, { kind: 'url', href: 'https://example.com/' });
  assert.deepEqual(link({ kind: 'page', floorId: 'f', pageIndex: 1 }, { linkPage: 2 }).data.link, { kind: 'page', page: 2 });
  const area = link({ kind: 'area', floorId: 'f', pageIndex: 1, rect: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } }, { linkPage: 2 }).data.link;
  assert.deepEqual([area.kind, area.page], ['area', 2]);
  near(area.rect.x, 100); near(area.rect.y, 100); near(area.rect.width, 300); near(area.rect.height, 200);
  // No such page in this file: the box stays, with nowhere to go.
  const lost = link({ kind: 'page', floorId: 'f', pageIndex: 1 });
  assert.equal(lost.type, 'Rect');
  assert.equal(lost.data.link, undefined);
});

test('a picture and an audio note arrive with their picture and sound', () => {
  const src = 'data:image/png;base64,iVBORw0KGgo=';
  const { marks: [picture] } = send(line(box(100, 100, 300, 200), { opacity: 0.8, shape: { kind: 'rect' }, image: { src, width: 400, height: 200 } }));
  assert.deepEqual([picture.type, picture.src, picture.left, picture.width, picture.height, picture.opacity], ['image', src, 100, 200, 100, 0.8]);
  const audio = { src: 'data:audio/webm;base64,AAAA', durationMs: 1200, name: 'Note' };
  const { marks: [note] } = send(line(box(100, 100, 124, 124), { shape: { kind: 'rect' }, image: { src, width: 32, height: 32 }, audio }));
  assert.ok(isAudioNote(note));
  assert.deepEqual(note.data.audio, audio);
});

test('a count reads the same numbers when only part of it is in this file', () => {
  const pin = (n) => walkMarkups({
    id: `pin-${n}`, kind: 'pen', created_at: '2026-12-24T00:00:00Z',
    stroke: line(ring(100 * n, 100, 14, 14), { color: '#ffffff', shape: { kind: 'ellipse', fillColor: '#22aa55' }, counter: { seriesId: 's', createdAt: n, seriesStart: 1, displayNumber: n, pointerAngle: 225, seriesName: 'Cameras' } }),
  }, { pageId: 'P02' }).map((mark) => ({ mark, pageNumber: 1 }));
  let byPage = {};
  importJobMarkups({
    handle: { getByPage: () => byPage, applyByPage: (all) => { byPage = all; }, getMeta: () => null, setMeta: () => {} },
    floor: { markups: [...pin(4), ...pin(5), ...pin(7)] }, pageSize: () => PAGE, jobId: 'walk', newId: () => `new-${++next}`,
  });
  const pins = byPage[1].objects;
  assert.deepEqual(pins.map((p) => [p.data.displayNumber, p.data.seriesStart, p.data.seriesId]), [[4, 4, 's'], [5, 4, 's'], [7, 7, 's-7']]);
  assert.equal(pins[0].fill, '#22aa55');
  assert.equal(pins[0].data.seriesName, 'Cameras');
  near(pins[0].radius, 14); near(pins[0].left, 386);
});

test('a link still finds its page after the pages go back into one drawing', () => {
  const page = (n) => ({ pageId: `P0${n}`, file: `pages/P0${n}.pdf`, pageIndex: 0, widthPt: 1000, heightPt: 500, title: `Plans, page ${n}`, source: { app: 'walkthru', nativeId: `f:${n - 1}` } });
  const [mark] = walkMarkups({ id: 'l', stroke: line(box(1, 1, 50, 50), { link: { kind: 'page', floorId: 'f', pageIndex: 1 } }) }, { pageId: 'P01', pageIdOf: (_floor, index) => `P0${index + 1}` });
  const manifest = { format: 'kalvoe.job', version: 1, sourceApp: 'walkthru', job: { suiteJobId: 'w', name: 'Walk' }, pages: [page(1), page(2)], items: [], annotations: [mark], media: [] };
  const alone = jobToWalk(manifest);
  assert.equal(alone.floors[0].markups[0].linkPage, undefined);
  const { walk } = walkFromJobFile(alone, manifest, async () => ({ data: null }));
  assert.equal(walk.floors.length, 1);
  assert.equal(walk.floors[0].markups[0].linkPage, 2);
});

test('every mark of a page with a turn lands where it was drawn', () => {
  const { marks: [mark] } = send(line(box(100, 100, 300, 200), { shape: { kind: 'rect' } }), { page: { width: 500, height: 1000, rotation: 90 } });
  // Page 1000 x 500 shown turned right: x runs down, y runs left.
  assert.deepEqual([mark.left, mark.top, mark.width, mark.height].map(Math.round), [300, 100, 100, 200]);
});

test('KAL-1044: a snug callout from Plot (words 1.77 pt off its sides) takes the difference; a roomy one keeps its size', async () => {
  const { walkMarkToSurvey } = await import('../src/suite/walkMarkToSurvey.js');
  const page = { width: 600, height: 800, rotation: 0 };
  const boxOf = (right) => walkMarkToSurvey({
    kind: 'markup', shape: 'callout', text: 'See note', color: '#112233', style: { fontSize: 12, padding: 1.77 },
    points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.3 }, { x: 0.5, y: 0.4 }],
    box: [{ x: 0.5, y: 0.4 }, { x: right, y: 0.4 }, { x: right, y: 0.43 }, { x: 0.5, y: 0.43 }],
  }, { page, pageNumber: 1, id: 'c1' }).data.legacyCallout;
  near(boxOf(0.6).textBoxWidth * 600, 60 + 2 * 4.23);
  near(boxOf(0.6).textBoxPosition.x * 600, 300 - 4.23);
  near(boxOf(0.7).textBoxWidth * 600, 120);
});

test('a sticky note that went through Walkthru comes back as a sticky note, with the words it has now (KAL-1055)', () => {
  const square = line(box(100, 100, 122, 122), { shape: { kind: 'rect', fillColor: '#74c0fc', fillOpacity: 1, sticky: true }, note: 'Ask the owner' });
  const [note] = walkMarkups({ id: 'm1', kind: 'pen', stroke: square }, { pageId: 'P01' });
  assert.deepEqual([note.shape, note.text, note.note, note.style.sticky, note.box.length], ['text', 'Ask the owner', undefined, '#74c0fc', 4]);
  const plain = { ...square, shape: { kind: 'rect', fillColor: '#74c0fc', fillOpacity: 1 } };
  assert.deepEqual(walkMarkups({ id: 'm1', kind: 'pen', stroke: plain }, { pageId: 'P01' }).map((mark) => [mark.shape, mark.note]), [['rectangle', 'Ask the owner']]);
});

test('Survey is told which of a walk\u2019s marks somebody changed in Walkthru (KAL-1055)', () => {
  const said = (version) => walkMarkups({ id: 'm1', kind: 'pen', stroke: line(box(0, 0, 10, 10), { shape: { kind: 'rect' } }), version }, { pageId: 'P01' })[0].changedHere;
  assert.deepEqual([said(undefined), said(1), said(2), said('3')], [undefined, undefined, true, true]);
});
