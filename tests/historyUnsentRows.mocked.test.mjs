/**
 * KAL-1018: work done with no signal reaches the document's History once the
 * signal is back. Requires --experimental-test-module-mocks.
 */
import { mock, test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const state = { answer: null, sent: [], userId: 'me' };
const memory = new Map();
const DOC = '11111111-1111-4111-8111-111111111111';
let service;

before(async () => {
  globalThis.window = {
    localStorage: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) },
    addEventListener() {},
    dispatchEvent() {},
  };
  mock.module(pathToFileURL(resolve('src/supabaseClient.js')).href, {
    namedExports: {
      supabase: {
        auth: { getSession: async () => ({ data: { session: { user: { id: state.userId } } } }) },
        from: () => ({
          upsert: async (row) => {
            if (state.answer) return state.answer;
            state.sent.push(row);
            return { error: null, status: 201 };
          },
        }),
      },
    },
  });
  service = await import('../src/services/documentHistoryService.js');
});

beforeEach(() => { memory.clear(); state.answer = null; state.sent = []; state.userId = 'me'; });

const NO_SIGNAL = { error: { message: 'TypeError: Load failed', code: '' }, status: 0 };
const row = (id, minute = 0, user = 'me') => ({
  id, client_event_id: id, document_id: DOC, user_id: user, event_type: 'annotation_deleted',
  summary: 'x', payload: {}, occurred_at: new Date(Date.now() - 3600000 + minute * 60000).toISOString(),
});

test('rows made with no signal go out later, oldest first, once each', async () => {
  state.answer = NO_SIGNAL;
  await service.recordDocumentHistoryEvent(row('a', 1));
  await service.recordDocumentHistoryEvent(row('b', 2));
  assert.equal(await service.sendUnsentHistoryRows(), 0);
  state.answer = null;
  assert.equal(await service.sendUnsentHistoryRows(), 2);
  assert.deepEqual(state.sent.map((r) => r.client_event_id), ['a', 'b']);
  assert.ok(state.sent.every((r) => !('__unsent' in r) && !('__local' in r)));
  assert.equal(await service.sendUnsentHistoryRows(), 0);
});

test('a row the server refuses is not sent for ever', async () => {
  state.answer = { error: { message: 'no', code: '42501' }, status: 403 };
  await service.recordDocumentHistoryEvent(row('a'));
  state.answer = null;
  assert.equal(await service.sendUnsentHistoryRows(), 0);
});

test("another person's rows wait for them", async () => {
  state.answer = NO_SIGNAL;
  await service.recordDocumentHistoryEvent(row('a', 0, 'someone'));
  state.answer = null;
  assert.equal(await service.sendUnsentHistoryRows(), 0);
  state.userId = 'someone';
  assert.equal(await service.sendUnsentHistoryRows(), 1);
});
