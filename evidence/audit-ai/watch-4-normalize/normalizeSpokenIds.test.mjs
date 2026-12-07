import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSpokenIds } from './normalizeSpokenIds.mjs';

const DICT = ['CAM-2-14', 'D-117', 'Door 4.2', '310H-R1409', 'VAV-12', 'Cat6A', 'IDF', 'mullion'];

const TABLE = [
  {
    hyp: 'Camera CAM two dash fourteen is mounted on the mullion.',
    want: /CAM-2-14/,
  },
  {
    hyp: 'CM two dash fourteen under waste mullion is named.',
    want: /CAM-2-14/,
  },
  {
    hyp: 'The one hundred seventeen lock installed yes.',
    want: /D-117/,
  },
  {
    hyp: 'Confirm fire door D one hundred and seventeen.',
    want: /D-117/,
  },
  {
    hyp: 'Three hundred ten HR one thousand four hundred nine reader is kind of loose.',
    want: /310H-R1409/,
  },
  {
    hyp: 'The AV twelve on floor two is noisy.',
    want: /VAV-12/,
  },
  {
    hyp: 'The cat six A run in the IDF is labeled CM two dash fourteen.',
    want: /Cat6A/,
    want2: /CAM-2-14/,
  },
  {
    hyp: 'The mullion at door 4.2 is cracked.',
    want: /Door 4\.2|door 4\.2/,
  },
  {
    hyp: 'Camera CAM-2-14 is mounted on the mullion.',
    want: /CAM-2-14/,
  },
  {
    hyp: '310 HR1409 reader is kind of loose.',
    want: /310H-R1409/,
  },
];

for (const row of TABLE) {
  test(`normalize: ${row.hyp.slice(0, 48)}`, () => {
    const got = normalizeSpokenIds(row.hyp, DICT);
    assert.match(got, row.want);
    if (row.want2) assert.match(got, row.want2);
  });
}

test('CDM-2-40 does not become CAM-2-14', () => {
  const got = normalizeSpokenIds('CDM-2-40 is mounted.', DICT);
  assert.equal(/CAM-2-14/.test(got), false);
  assert.match(got, /CDM-2-40/);
});
