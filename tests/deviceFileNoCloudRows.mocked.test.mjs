// A file kept on this device ("device-…" id) has no row in the cloud. Its
// presence and history writes were sent anyway and came back 400 on every beat.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const asked = [];
const chain = (table) => {
  asked.push(table);
  const done = { eq: () => done, then: (ok) => Promise.resolve({ error: null }).then(ok) };
  return { upsert: () => done, delete: () => done };
};
mock.module('../src/supabaseClient.js', { namedExports: { supabase: { from: chain } } });
const { recordDocumentHistoryEvent } = await import('../src/services/documentHistoryService.js');
const { updateDocumentPresence, removeDocumentPresence } = await import('../src/services/documentAnnotationService.js');

const writes = async (id) => {
  asked.length = 0;
  await updateDocumentPresence(id, 'user-1');
  await removeDocumentPresence(id, 'user-1');
  await recordDocumentHistoryEvent({ document_id: id, client_event_id: 'e1' });
  return [...asked];
};

test('a device file sends no presence or history to the cloud', async () => {
  assert.deepEqual(await writes('device-1'), []);
});

test('a cloud file still sends both', async () => {
  assert.deepEqual(await writes('5dcb0374-73ef-4c6f-a702-8c4d485ca4b8'),
    ['document_presence', 'document_presence', 'document_history_events']);
});
