import test from 'node:test';
import assert from 'node:assert/strict';
import { extractTags } from './extractTags.mjs';

const DICT = ['CAM-2-14', 'D-117', 'Door 4.2', '310H-R1409', 'VAV-12', 'Cat6A', 'IDF', 'mullion'];

const TABLE = [
  { hyp: 'Pull Cat6A to the IDF on level 2.', want: ['Cat6A', 'IDF'] },
  { hyp: 'Camera CAM-2-14 is mounted on the mulion.', want: ['CAM-2-14', 'mullion'] },
  { hyp: 'D-117 lock installed yes.', want: ['D-117'] },
  { hyp: 'The mulioen at Door 4.2 is cracked.', want: ['Door 4.2', 'mullion'] },
  { hyp: '310H-R1400 reader is kind of loose.', want: ['310H-R1409'] },
  { hyp: '310H-R-1409 reader is loose.', want: ['310H-R1409'] },
  { hyp: 'VAV-12 on floor 2 is noisy.', want: ['VAV-12'] },
  { hyp: 'CAM 2 14 on the west mullion is aimed.', want: ['CAM-2-14', 'mullion'] },
  { hyp: 'Nothing to see here.', want: [] },
  { hyp: 'CDM-2-40 is mounted.', want: [] },
];

for (const row of TABLE) {
  test(`extractTags: ${row.hyp}`, () => {
    const got = extractTags(row.hyp, DICT).tags.sort();
    assert.deepEqual(got, [...row.want].sort());
  });
}
