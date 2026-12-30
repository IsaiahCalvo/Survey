// A list that changes under your eyes makes room in one glide (KAL-1053): when
// somebody else drew a mark, the rows in Annotations snapped down by a row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { listGlideMoves } from '../src/utils/listGlide.js';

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
