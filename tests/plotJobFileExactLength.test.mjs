import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlotJobFile, MAX_FILE_BYTES } from '../supabase/functions/_shared/plotJobFile.js';
import { presignPut } from '../supabase/functions/_shared/r2.js';

const jobId = '20000000-0000-4000-8000-000000000001';
const key = `jobs/${jobId}/r1.plt`;
const config = { endpoint: 'https://r2.example.invalid', bucket: 'plot-files', region: 'auto', accessKeyId: 'test', secretAccessKey: 'test' };

test('#2050: the PUT signature covers the reserved Content-Length', async () => {
  const now = new Date('2026-12-03T00:00:00Z');
  const [ten, other] = await Promise.all([10, 11].map(async (reservedBytes) => {
    const url = await presignPut(config, key, { reservedBytes, now });
    return new URL(url).searchParams;
  }));
  assert.equal(ten.get('X-Amz-SignedHeaders'), 'content-length;host');
  assert.notEqual(ten.get('X-Amz-Signature'), other.get('X-Amz-Signature'));
});

test('#2050: upload reserves the signed length and commit will not change the reservation', async () => {
  const reserved = new Map();
  const removed = [];
  const committed = [];
  let storedBytes;
  let signedBytes;
  const run = (body) => handlePlotJobFile({
    body: { jobId, ...body }, config,
    state: { corsSet: true },
    roleOf: async () => 'editor',
    reserve: async (objectKey, _jobId, bytes, writes, reads) => {
      if (!objectKey) return reads === 1;
      if (writes === 0) return reserved.get(objectKey) === bytes;
      reserved.set(objectKey, bytes);
      return true;
    },
    commit: async (_jobId, objectKey, bytes) => {
      committed.push([objectKey, bytes]);
      return [];
    },
    r2: {
      presignPut: async (_config, _key, options) => {
        signedBytes = options.reservedBytes;
        return 'https://r2.example.invalid/upload';
      },
      headObject: async () => ({ exists: true, size: storedBytes }),
      deleteObject: async (_config, objectKey) => { removed.push(objectKey); },
    },
  });
  assert.equal((await run({ op: 'upload', revision: 'r1', bytes: 10 })).body.stored, true);
  assert.equal(signedBytes, 10);
  assert.equal(reserved.get(key), 10);

  for (const size of [9, 50000, MAX_FILE_BYTES + 1]) {
    storedBytes = size;
    assert.notEqual((await run({ op: 'commit', key })).body.stored, true);
  }
  assert.deepEqual(removed, [key, key, key]);
  assert.deepEqual(committed, []);

  storedBytes = 10;
  assert.deepEqual((await run({ op: 'commit', key })).body, { stored: true, key, bytes: 10 });
  assert.deepEqual(committed, [[key, 10]]);
});
