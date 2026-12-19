import assert from 'node:assert/strict';
import test from 'node:test';
import { disconnectMicrosoft } from '../src/services/disconnectMicrosoft.js';

function client(remove, check) {
  return { from(table) {
    assert.equal(table, 'connected_services');
    const filters = [];
    const scope = {
      eq(key, value) { filters.push([key, value]); return this; },
    };
    const verify = () => assert.deepEqual(filters, [['user_id', 'self'], ['service_name', 'microsoft']]);
    return {
      delete: () => ({ ...scope, select(column) {
        assert.equal(column, 'id'); verify(); return remove();
      } }),
      select(column) {
        assert.equal(column, 'id');
        return { ...scope, maybeSingle() { verify(); return check(); } };
      },
    };
  } };
}

test('an offline, denied or unconfirmed disconnect stops before the local cache is cleared', async () => {
  let clears = 0;
  const denied = () => ({ error: new Error('Permission denied') });
  const empty = () => ({ data: [] });
  for (const db of [
    null,
    client(denied),
    client(async () => { throw new Error('Offline'); }),
    client(empty, denied),
    client(empty, () => ({ data: { id: 'still connected' } })),
  ]) {
    await assert.rejects(disconnectMicrosoft(db, 'self', () => { clears++; return { success: true }; }));
  }
  assert.equal(clears, 0);
});

test('desktop sign-out must succeed even after a confirmed removal, and can retry with no remaining row', async () => {
  const first = client(() => ({ data: [{ id: 'marker' }] }));
  const retry = client(() => ({ data: [] }), () => ({ data: null }));
  await assert.rejects(disconnectMicrosoft(first, 'self', async () => ({ success: false, error: 'Blocked' })), /Blocked/);
  await assert.rejects(disconnectMicrosoft(retry, 'self', async () => { throw new Error('Busy'); }), /Busy/);
  let cleared = false;
  await disconnectMicrosoft(retry, 'self', () => { cleared = true; return { success: true }; });
  assert.equal(cleared, true);
  await disconnectMicrosoft(first, 'self');
});
