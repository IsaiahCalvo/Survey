import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { failureWords } from '../src/utils/failureWords.js';

// Exercise the real query builder with a synthetic transport. The app client
// and JSX module otherwise require the Vite runtime.
const read = (path) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
const service = read('services/documentAnnotationService.js');
const editor = read('home/TemplatesEditor.jsx');
const countSource = service.slice(
  service.indexOf('export async function countSurveyMarkersReferencingChecklistItem('),
  service.indexOf('export async function deleteAnnotations('),
).replace('export async', 'async');
const deleteSource = editor.slice(editor.indexOf('const deleteItemInModule ='), editor.indexOf('const deleteItem = (ci'));

function probe(responses) {
  const calls = [];
  const supabase = createClient('https://test.invalid', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, opts) => {
      calls.push({ method: opts.method, query: new URL(url).searchParams });
      return responses.shift() ?? new Response(null, { status: 403 });
    } },
  });
  const count = new Function('supabase', 'SURVEY_MARKER_TYPE_VALUES', 'SUPABASE_PAGE_SIZE',
    countSource + '\nreturn countSurveyMarkersReferencingChecklistItem;')(supabase, ['marker'], 1000);
  return { calls, count };
}

const counted = (n) => new Response(null, { headers: { 'Content-Range': '*/' + n } });
const batch = (rows) => new Response(JSON.stringify(rows), { headers: { 'Content-Type': 'application/json' } });

test('the primary count includes current and legacy answers across all documents', async () => {
  const { calls, count } = probe([counted(2)]);
  assert.equal(await count('i_abc'), 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'HEAD');
  assert.equal(calls[0].query.get('or'),
    '(checklist_responses->i_abc.not.is.null,annotation_data->checklistResponses->i_abc.not.is.null)');
  assert.equal(calls[0].query.has('document_id'), false);
});

test('fallback reads past short pages and counts a marker once even when both answer maps match', async () => {
  const { calls, count } = probe([
    new Response(null, { status: 400 }),
    batch([{ id: 1, checklist_responses: { other: {} } }]),
    batch([{ id: 2, checklist_responses: { i_x: {} }, legacy: { i_x: {} } }]),
    batch([{ id: 3, legacy: { i_x: { selection: '' } } }]),
    batch([]),
  ]);
  assert.equal(await count('i_x'), 2);
  assert.deepEqual(calls.slice(1).map(({ query }) => query.get('id')), [null, 'gt.1', 'gt.2', 'gt.3']);
  assert.equal(calls[1].query.get('select'), 'id,checklist_responses,legacy:annotation_data->checklistResponses');
});

test('missing count and failed or stalled fallback never count as zero', async () => {
  const first = [{ id: 1, checklist_responses: {} }];
  assert.equal(await probe([new Response(null), batch(first)]).count('i_a'), null);
  assert.equal(await probe([new Response(null), batch(first), batch(first)]).count('i_a'), null);
  assert.equal(await probe([]).count('i_a'), null);
  assert.equal(await probe([counted(0)]).count('i_a'), 0);
});

test('an unreadable answer map is not evidence that an item is unused', async () => {
  for (const malformed of [{}, { checklist_responses: '{"x":1}' }, { legacy: [] }]) {
    const { count } = probe([new Response(null), batch([{ id: 1, ...malformed }]), batch([])]);
    assert.equal(await count('x'), null);
  }
  const empty = probe([new Response(null), batch([{ id: 1, checklist_responses: null, legacy: null }]), batch([])]);
  assert.equal(await empty.count('x'), 0);
});

test('imported keys with punctuation are looked up literally', async () => {
  const key = 'a,b.c';
  const { calls, count } = probe([batch([{ id: 5, checklist_responses: { [key]: {} } }]), batch([])]);
  assert.equal(await count(key), 1);
  assert.equal(calls[0].query.has('or'), false);
});

function deletion(getCount) {
  const events = [];
  const item = { id: 'i_x', text: 'Inspect' };
  const remove = new Function('orderedMods', 'getChecklistItemUsageCount', 'showToast', 'setArchiveConfirm',
    'hardDeleteItemInModule', 'console', 'failureWords', deleteSource + '\nreturn deleteItemInModule;')(
    [{ categories: [{ items: [item] }] }], getCount,
    message => events.push(message), info => events.push(['archive', info.usage]), () => events.push('delete'), { warn() {} }, failureWords);
  return { events, run: () => remove(0, 0, item.id) };
}

test('failed checks leave the item untouched, retry can show archive, verified zero still deletes', async () => {
  for (const bad of [null, undefined, -1, NaN, '0', false, new Error('offline')]) {
    let first = true;
    const { events, run } = deletion(async () => {
      if (!first) return 4;
      first = false;
      if (bad instanceof Error) throw bad;
      return bad;
    });
    await run();
    assert.equal(events.length, 1);
    assert.match(events[0], /still here.*try again/i);
    await run();
    assert.deepEqual(events.slice(1), [['archive', 4]]);
  }
  for (const check of [() => 0, null]) {
    const { events, run } = deletion(check);
    await run();
    assert.deepEqual(events, ['delete']);
  }
});
