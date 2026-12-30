// KAL-1055, round 47: the internet drops in the middle of a send and the person sends again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hasMoreThan, withMoreFrom } from '../supabase/functions/_shared/suite/walkthruHandoffRun.js';
import { openDeviceMedia } from '../src/suite/deviceMedia.js';
import { arrivalWords } from '../src/suite/suiteArrival.js';

const marker = (over = {}) => ({ suiteId: 'd1', checklistResponses: { a: { selection: 'Yes' } }, note: { text: 'By the door' }, suiteWalkBaseline: { from: 'n1' }, ...over });

test('a device left on its old drawing by a send that was cut off has nothing the new one lacks', () => {
  assert.equal(hasMoreThan(marker(), marker()), false);
  // The sender's own answer and note changed since: the new one has the newer words.
  const old = marker({ suiteWalkBaseline: { from: 'n1', answers: { a: 'Yes' }, note: 'By the door' } });
  assert.equal(hasMoreThan(old, marker({ checklistResponses: { a: { selection: 'No' } }, note: { text: 'By the stair' } })), false);
});

test('what the crew filled in on the old one since keeps it there', () => {
  assert.equal(hasMoreThan(marker({ checklistResponses: { a: { selection: 'Yes' }, b: { selection: 'No' } } }), marker()), true);
  assert.equal(hasMoreThan(marker({ note: { text: 'Ceiling is wet' } }), marker()), true);
  assert.equal(hasMoreThan(marker({ note: { text: 'By the door', media: [{ id: 'crew' }] } }), marker()), true);
  assert.equal(hasMoreThan(marker({ note: { text: 'By the door', media: [{ id: 'x', sourceId: 'p1' }] } }), marker()), false);
});

test('a voice note that did not come in is counted and named', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const recordings = [{ key: 'r1', file: 'media/r1.webm', suiteId: 'd1' }, { key: 'r2', file: 'media/r2.webm', suiteId: 'd1' }];
  const supabase = { from: () => ({ select: () => ({ in: async () => ({ data: [] }) }) }) };
  const media = await openDeviceMedia({
    supabase, recordings, read: async (file) => (file.includes('r1') ? new Blob(['x']) : null),
    upload: async () => { throw new Error('Failed to fetch'); },
  });
  await media.attach({ documentId: 'doc', markers: { m: marker() } });
  assert.deepEqual(media.failed, ['audio', 'audio']);
  const { text, tone } = arrivalWords({ documents: [], photos: { failed: 1 }, mediaFailed: media.failed });
  assert.match(text, /1 photo and 2 voice notes could not be added\. Send the walk again to try once more\./);
  assert.equal(tone, 'warn');
});

test('what the crew filled in on the old drawing while the send ran goes along to the new one (round 48)', () => {
  const before = marker();
  const landed = marker({ name: 'RENAMED', checklistResponses: { a: { selection: 'No' } } });
  assert.deepEqual(withMoreFrom(landed, before, before), landed, 'nothing done since: the new one stays as it is');
  const crew = marker({ checklistResponses: { a: { selection: 'Yes' }, b: { selection: 'No' } }, note: { text: 'Ceiling is wet', media: [{ id: 'crew' }, { id: 'x', sourceId: 'p1' }] } });
  assert.deepEqual(withMoreFrom(landed, crew, before), marker({
    name: 'RENAMED', checklistResponses: { a: { selection: 'No' }, b: { selection: 'No' } }, note: { text: 'Ceiling is wet', media: [{ id: 'crew' }] },
  }));
  const changed = marker({ checklistResponses: { a: { selection: 'N/A' } } });
  assert.equal(withMoreFrom(landed, changed, before).checklistResponses.a.selection, 'N/A');
  assert.equal(withMoreFrom(landed, changed).checklistResponses.a.selection, 'No', 'without the earlier copy only what is missing comes in');
});
