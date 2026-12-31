import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { copyHomeDetails } from '../src/home/copyHomeDetails.js';

const fakeClient = ({ tags = [], review = null, discipline = null, broken = false } = {}) => {
  const wrote = [];
  return {
    wrote,
    from: () => ({
      select: () => ({ eq: () => ({ eq: async () => (broken ? { error: new Error('down') } : { data: tags.map((tag) => ({ tag })) }) }) }),
      upsert: async (rows) => { wrote.push(['labels', rows.map((r) => `${r.document_id}:${r.tag}`)]); return {}; },
    }),
    rpc: async (name, args) => {
      if (broken) return { error: new Error('down') };
      if (name === 'list_document_reviews') return { data: review ? [{ document_id: 'a', status: review, owner_id: 'x', markup_count: 4 }] : [] };
      if (name === 'list_sheet_register') return { data: [{ document_id: 'a', discipline }] };
      wrote.push([name, args]);
      return { data: [] };
    },
  };
};

test('a copy takes the labels, the review status, the mark count and the discipline', async () => {
  const client = fakeClient({ tags: ['Level 2', 'Electrical'], review: 'approved', discipline: 'Electrical' });
  await copyHomeDetails(client, 'me', 'a', 'b');
  const wrote = Object.fromEntries(client.wrote);
  assert.deepEqual(wrote.labels, ['b:Level 2', 'b:Electrical']);
  assert.deepEqual(wrote.set_document_review, { p_document_id: 'b', p_status: 'approved', p_owner_id: null });
  assert.deepEqual(wrote.set_document_markup_count, { p_document_id: 'b', p_count: 4 });
  assert.deepEqual(wrote.set_document_discipline, { p_document_id: 'b', p_discipline: 'Electrical' });
});

test('nothing to take writes nothing, and a failed read never breaks the copy', async () => {
  for (const options of [{}, { broken: true }]) {
    const client = fakeClient(options);
    await copyHomeDetails(client, 'me', 'a', 'b');
    assert.deepEqual(client.wrote, []);
  }
});

test('Paste lands in the project of the row it was picked on', () => {
  const ledger = readFileSync(new URL('../src/home/DocumentsLedger.jsx', import.meta.url), 'utf8');
  assert.match(ledger, /onDuplicate\(\[clipboardDoc\], projectNameById\.has\(doc\.raw\?\.project_id\) \? doc\.raw\.project_id : null\)/);
});
