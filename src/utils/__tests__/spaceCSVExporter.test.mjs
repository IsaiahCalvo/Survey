import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSpaceCSVContent } from '../spaceCSVExporter.js';
import { buildFreehandCommitJSON } from '../annotationCreationCommit.js';

const annotation = (overrides = {}) => ({
  id: 'a1', type: 'rect', left: 10, top: 20, width: 30, height: 40, ...overrides,
});

test('Space CSV always has a header and includes full-page annotations', () => {
  const empty = buildSpaceCSVContent({ id: 's1', name: 'S', assignedPages: [] }, {});
  assert.equal(empty.split('\n').length, 1);
  const csv = buildSpaceCSVContent(
    { id: 's1', name: 'Space One', assignedPages: [{ pageId: 3, wholePageIncluded: true, regions: [] }] },
    { 3: { objects: [annotation({ id: 'ann-9', type: 'circle' })] } },
  );
  assert.match(csv, /ann-9/);
  assert.match(csv, /Ellipse/);
  assert.match(csv, /Space One/);
});

test('Space CSV excludes annotations belonging to another space', () => {
  const csv = buildSpaceCSVContent(
    { id: 's1', name: 'S', assignedPages: [{ pageId: 1, wholePageIncluded: true, regions: [] }] },
    { 1: { objects: [annotation({ id: 'keep', spaceId: 's1' }), annotation({ id: 'drop', spaceId: 's2' })] } },
  );
  assert.match(csv, /keep/);
  assert.doesNotMatch(csv, /drop/);
});

test('Space CSV appends category summary rows', () => {
  const csv = buildSpaceCSVContent({
    id: 's1', name: 'S', assignedPages: [], categories: [{ name: 'Doors', checklist: ['a', 'b'] }],
  }, {});
  assert.match(csv, /category/);
  assert.match(csv, /Doors/);
});

test('KAL-975: pen and highlighter marks in a region are listed, at their real place, by name', () => {
  const ink = (tool, id) => buildFreehandCommitJSON({
    tool, id, authorId: 'u', points: [{ x: 100, y: 200 }, { x: 150, y: 205 }, { x: 200, y: 200 }],
    strokeColor: '#ff0000', highlightColor: '#ffff00', strokeWidth: 3,
  });
  const csv = buildSpaceCSVContent(
    { id: 's1', name: 'S', assignedPages: [{ pageId: 1, wholePageIncluded: false, regions: [{ regionId: 'r', shapeType: 'rectangular', coordinates: [50, 150, 250, 150, 250, 250, 50, 250] }] }] },
    { 1: { objects: [ink('pen', 'p1'), ink('highlighter', 'h1'), { ...annotation({ id: 'ar', type: 'line', tool: 'arrow', left: 100, top: 180, width: 40, height: 10, x1: -20, y1: -5, x2: 20, y2: 5 }) }, annotation({ id: 'out' })] } },
  );
  const rows = csv.split('\n').slice(1).map((line) => line.replace(/"/g, '').split(','));
  assert.deepEqual(rows.map((r) => [r[4], r[5]]), [['Pen', 'p1'], ['Highlighter', 'h1'], ['Arrow', 'ar']]);
  const left = Number(rows[0][6]);
  const top = Number(rows[0][7]);
  assert.ok(left > 95 && left < 101 && top > 195 && top < 201, `${left}, ${top}`);
});

test('Space CSV lists the Survey Markers in the space with their Tag and Category', () => {
  const marker = (x, extra = {}) => ({
    pageNumber: 1, moduleId: 'm', categoryId: 'c', bounds: { x, y: 10, width: 20, height: 20 }, ...extra,
  });
  const space = {
    id: 's1', name: 'Lobby',
    assignedPages: [{ pageId: 1, wholePageIncluded: false, regions: [{ shapeType: 'rectangular', coordinates: [0, 0, 100, 0, 100, 100, 0, 100] }] }],
  };
  const csv = buildSpaceCSVContent(space, {}, {
    surveyMarkers: {
      in1: marker(10, { name: 'C-101, east', tracking: { status: 'done' } }),
      out1: marker(500, { name: 'C-900' }),
      other: { ...marker(10, { name: 'C-200' }), pageNumber: 2 },
      unplaced: { pageNumber: 1, name: 'C-300' },
    },
    templates: [null, { modules: [{ id: 'other' }] }, { modules: [{ id: 'm', categories: [{ id: 'c', name: 'Camera' }] }] }],
  });
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /Tag,Category$/);
  assert.match(lines[1], /^Lobby,1,region,1,Survey Marker,in1,10\.00,10\.00,20\.00,20\.00,.*Done,,"C-101, east",Camera$/);
});
