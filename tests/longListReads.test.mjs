// The server hands back at most 1,000 rows a read, whatever a query asks for.
// These lists read on until the end instead of stopping there without a word.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readLibraryRows } from '../src/home/homeLibrary.js';

const capped = (all) => { let order = null; const q = { order: (by) => { order = by; return q; }, range: async (from, to) => { assert.ok(order, 'pages need an order'); return { data: all.slice(from, Math.min(to + 1, from + 1000)) }; } }; return q; };

test('reads every row past the cap', async () => {
  const all = Array.from({ length: 2300 }, (_, i) => ({ id: i }));
  assert.equal((await readLibraryRows(() => capped(all).order('id'))).data.length, 2300);
});

test('the earlier-sheet check and a person\u2019s activity read this way too; so does Shared by me', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.match(read('../src/home/homeLibraryData.js'), /readLibraryRows\(\(\) => client\.rpc\('my_shared_document_ids'\)\)/);
  assert.match(read('../src/Dashboard.jsx'), /readLibraryRows\(\(\) => \{\s*const q = supabase\.from\('documents'\)\.select\('id, name, sheet_number, sheet_revision'\)/);
  assert.match(read('../src/services/memberActivity.js'), /readLibraryRows\(\(\) => supabase\s*\.from\('documents'\)/);
});
