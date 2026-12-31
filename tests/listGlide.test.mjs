// A list that changes under your eyes makes room in one glide (KAL-1053): when
// somebody else drew a mark, the rows in Annotations snapped down by a row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { endsTheSame, listGlideMoves } from '../src/utils/listGlide.js';

const at = (top) => ({ top, left: 0, height: 38 });

test('a row pushed down starts where it was; a new row fades in where it lands', () => {
  const moves = listGlideMoves(new Map([['a', at(0)], ['b', at(38)]]), new Map([['new', at(0)], ['a', at(38)], ['b', at(76)]]));
  assert.deepEqual(moves, [{ key: 'new', fresh: true }, { key: 'a', x: 0, y: -38 }, { key: 'b', x: 0, y: -38 }]);
});

test('what did not move, or is out of sight, is left alone', () => {
  assert.deepEqual(listGlideMoves(new Map([['a', at(0)], ['z', at(900)]]), new Map([['a', at(0.4)], ['z', at(940)]]), { from: 0, to: 700 }), []);
});

test('Annotations, Comments and History all make room this way', async () => {
  for (const file of ['sidebar/MarkupsPanel.jsx', 'sidebar/CommentsPanel.jsx', 'components/revisions/RevisionsPanel.jsx']) {
    const src = await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.match(src, /useListGlide\(/, file);
    assert.match(src, /data-glide=/, file);
  }
});

test('what stands in a line that moves goes along with it, and moves by itself only for the rest', () => {
  const box = (top, inside) => ({ top, left: 0, height: 38, inside });
  const before = new Map([['one', box(0)], ['add one', box(40, 'one')], ['two', box(90)], ['add two', box(130, 'two')]]);
  const after = new Map([['one', box(0)], ['add one', box(75, 'one')], ['two', box(125)], ['add two', box(165, 'two')], ['three', box(200)], ['add three', box(240, 'three')]]);
  assert.deepEqual(listGlideMoves(before, after), [{ key: 'add one', x: 0, y: -35 }, { key: 'two', x: 0, y: -35 }, { key: 'three', fresh: true }]);
});

test('a line that got taller opens at its foot while the lines under it move away', () => {
  const before = new Map([['a', at(0)], ['b', at(38)]]);
  const after = new Map([['a', { ...at(0), height: 58 }], ['b', at(58)]]);
  assert.deepEqual(listGlideMoves(before, after), [{ key: 'a', x: 0, y: 0, grown: 20 }, { key: 'b', x: 0, y: -20 }]);
});

test('a glide cut short goes on from what is still hidden', () => {
  const before = new Map([['a', { ...at(0), height: 58, shown: 45, fade: 1 }], ['b', { ...at(58), shown: 38, fade: 0.4 }]]);
  assert.deepEqual(listGlideMoves(before, new Map([['a', { ...at(0), height: 58 }], ['b', at(58)]])), [{ key: 'a', x: 0, y: 0, grown: 13 }, { key: 'b', x: 0, y: 0, fade: 0.4 }]);
});

test('a list read again in the middle of a glide goes on with it, and starts nothing over', () => {
  const ends = new Map([['a', at(0)], ['b', at(38)], ['in b', { ...at(50), inside: 'b' }]]);
  for (const key of ends.keys()) assert.ok(endsTheSame(key, ends, new Map(ends)), key);
  const moved = new Map([['a', at(0)], ['b', at(76)], ['in b', { ...at(50), inside: 'b' }]]);
  assert.deepEqual([...ends.keys()].filter((key) => endsTheSame(key, ends, moved)), ['a'], 'a line, and what stands in it, that must go elsewhere gets a new glide');
});
