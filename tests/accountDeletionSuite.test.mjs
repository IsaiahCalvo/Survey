// KAL-925: Delete account and Download my data reach their functions and
// cover the whole suite (#2469, #2471, #2491).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planOwnedCompanies, runAccountDeletionStages } from '../supabase/functions/_shared/accountDeletion.ts';
import { groupWalkthruRows, isMissingTable } from '../supabase/functions/_shared/accountExportRows.ts';
import { applyFunctionsUrlOverride, functionsUrlOverride } from '../src/utils/functionsUrlOverride.js';
import { requestAccountExport } from '../src/services/accountExport.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const MIGRATION = 'supabase/migrations/20261212180000_account_deletion_suite.sql';

test('Walkthru is prepared after billing and before any row or file is removed', async () => {
  const order = [];
  const step = (name) => async () => { order.push(name); };
  await runAccountDeletionStages({
    cancelBilling: step('billing'),
    prepareSuite: step('suite'),
    deleteDatabaseRows: step('database'),
    removeStorage: step('storage'),
    deleteAuthUser: step('auth'),
  });
  assert.deepEqual(order, ['billing', 'suite', 'database', 'storage', 'auth']);

  // A refusal from Walkthru leaves every Survey row and file in place.
  const removed = [];
  await assert.rejects(runAccountDeletionStages({
    cancelBilling: async () => {},
    prepareSuite: async () => { throw new Error('organization ownership changed'); },
    deleteDatabaseRows: async () => { removed.push('rows'); },
    removeStorage: async () => { removed.push('files'); },
    deleteAuthUser: async () => { removed.push('auth'); },
  }), /organization ownership changed/);
  assert.deepEqual(removed, []);
});

test('delete-account prepares Walkthru and removes only files still the person\'s', () => {
  const source = read('supabase/functions/delete-account/index.ts');
  assert.match(source, /admin\.rpc\('account_deletion_prepare_suite', \{ target_user_id: userId \}\)/);
  assert.match(source, /prepareSuite: \(\) => prepareSuiteDeletion\(admin, user\.id\)/);
  assert.match(source, /cancelBilling:[\s\S]*prepareSuite:[\s\S]*deleteDatabaseRows:[\s\S]*removeStorage:[\s\S]*deleteAuthUser:/);
  assert.match(source, /'account_deletion_storage_objects_suite'/);
  assert.doesNotMatch(source, /'account_deletion_storage_objects'/);
});

test('the only owner of a company with people or a paid plan is refused; an empty unpaid company goes too (KAL-1016)', () => {
  const company = (rest) => ({ id: 'c1', billingStatus: null, otherOwners: 0, otherPeople: 0, ...rest });
  assert.deepEqual(planOwnedCompanies([]), { refuse: false, remove: [] });
  assert.deepEqual(planOwnedCompanies([company({})]), { refuse: false, remove: ['c1'] });
  assert.equal(planOwnedCompanies([company({ otherPeople: 2 })]).refuse, true);
  for (const billingStatus of ['active', 'trialing', 'past_due']) {
    assert.deepEqual(planOwnedCompanies([company({ billingStatus })]), { refuse: true, remove: [] });
  }
  // Someone else still owns it: it stays, and the person may go.
  assert.deepEqual(planOwnedCompanies([company({ billingStatus: 'active', otherOwners: 1, otherPeople: 1 })]), { refuse: false, remove: [] });
  const source = read('supabase/functions/delete-account/index.ts');
  assert.match(source, /if \(companies\.refuse\) return json\(409[\s\S]*await runAccountDeletionStages\(/);
});

test('migration: a metric for a deleted person is skipped instead of failing the Auth delete', () => {
  const sql = read(MIGRATION);
  const fn = sql.match(/create or replace function public\.record_usage_metric[\s\S]*?\n\$\$;/)[0];
  assert.match(fn, /security definer/);
  assert.match(fn, /set search_path to 'public'/);
  assert.match(fn, /not exists \(select 1 from auth\.users u where u\.id = p_user_id\)[\s\S]*return null;[\s\S]*insert into usage_metrics/);
  assert.match(sql, /revoke execute on function public\.record_usage_metric\(uuid, character varying, bigint, jsonb\) from public, anon, authenticated;/);
  assert.match(sql, /grant execute on function public\.record_usage_metric\(uuid, character varying, bigint, jsonb\) to service_role;/);
});

test('migration: Walkthru preparation runs only where its guard would ask, and only for the service role', () => {
  const sql = read(MIGRATION);
  const fn = sql.match(/create or replace function public\.account_deletion_prepare_suite[\s\S]*?\n\$\$;/)[0];
  assert.match(fn, /auth\.role\(\) is distinct from 'service_role'[\s\S]*raise exception 'service role required'/);
  assert.match(fn, /to_regprocedure\('walkthru\.prepare_account_deletion\(uuid\)'\) is null then\s+return;/);
  assert.match(fn, /walkthru_private\.skip_delete_cascade_for_non_walkthru_user\(\$1\)/);
  assert.match(fn, /needs_prepare := not coalesce\(needs_prepare, false\);/);
  assert.match(fn, /walkthru\.prepare_account_deletion\(\$1\)/);
  for (const name of ['account_deletion_prepare_suite', 'account_deletion_storage_objects_suite', 'account_export_walkthru_rows']) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${name}\\(uuid\\) from public, anon, authenticated;`));
    assert.match(sql, new RegExp(`grant execute on function public\\.${name}\\(uuid\\) to service_role;`));
  }
});

test('migration: files Walkthru handed to another member are not removed', () => {
  const sql = read(MIGRATION);
  const fn = sql.match(/create or replace function public\.account_deletion_storage_objects_suite[\s\S]*?\n\$\$;/)[0];
  assert.match(fn, /from public\.account_deletion_storage_objects\(\$1\) o/);
  assert.match(fn, /walkthru\.walkthrough_storage_ledger l[\s\S]*l\.owner_id is distinct from \$1/);
  // A stack without Walkthru's ledger still gets Survey's list.
  assert.match(fn, /to_regclass\('walkthru\.walkthrough_storage_ledger'\) is null/);
  assert.doesNotMatch(sql, /\b(drop|truncate|alter table)\b/i);
  assert.doesNotMatch(sql, /^\s*(delete from|update)\s/im);
});

test('migration: the Walkthru export walks every owned table and leaves share tokens out', () => {
  const sql = read(MIGRATION);
  const fn = sql.match(/create or replace function public\.account_export_walkthru_rows[\s\S]*?\n\$\$;/)[0];
  assert.match(fn, /c\.confrelid = 'auth\.users'::regclass[\s\S]*owner_column\.attname = 'owner_id'[\s\S]*namespace\.nspname = 'walkthru'/);
  assert.match(fn, /to_jsonb\(t\) - ''token'' - ''token_hash'' - ''token_prefix''/);
  assert.match(fn, /walkthru\.profiles p where p\.id = \$1/);
});

test('export-account gathers issues, walk links, suite transfers and Walkthru rows', () => {
  const source = read('supabase/functions/export-account/index.ts');
  assert.match(source, /readByIds\(admin, 'project_items', '\*', 'project_id', projectIds\)/);
  assert.match(source, /from\('project_items'\)\.select\('\*'\)\.eq\('created_by', userId\)/);
  assert.match(source, /project_item_comments:/);
  // project_walkthroughs exists only where Walkthru's schema does.
  assert.match(source, /optionalTable\(\(\) => readByIds\(admin, 'project_walkthroughs', '\*', 'project_id', projectIds, 'walkthrough_id'\)\)/);
  assert.match(source, /if \(isMissingTable\(error\)\) return \[\];/);
  assert.match(source, /throw Object\.assign\(new Error\(error\.message\), \{ code: error\.code \}\)/);
  assert.match(source, /from\('suite_transfers'\)/);
  assert.doesNotMatch(source.match(/from\('suite_transfers'\)[\s\S]*?\.eq/)[0], /r2_key/);
  assert.match(source, /admin\.rpc\('account_export_walkthru_rows', \{ target_user_id: userId \}\)/);
  assert.match(source, /walkthru: await collectWalkthruRows\(admin, userId\)/);
});

test('Walkthru export rows are grouped by table, in order', () => {
  assert.deepEqual(groupWalkthruRows([
    { table_name: 'profiles', row_data: { id: 'u' } },
    { table_name: 'walkthroughs', row_data: { id: 'w1' } },
    { table_name: 'nodes', row_data: { id: 'n1' } },
    { table_name: 'walkthroughs', row_data: { id: 'w2' } },
  ]), {
    profiles: [{ id: 'u' }],
    walkthroughs: [{ id: 'w1' }, { id: 'w2' }],
    nodes: [{ id: 'n1' }],
  });
  assert.deepEqual(groupWalkthruRows([]), {});
});

test('only a missing table is skipped in the export; other errors still fail it', () => {
  assert.equal(isMissingTable({ code: 'PGRST205' }), true);
  assert.equal(isMissingTable({ code: '42P01' }), true);
  for (const other of [{ code: '42501' }, { code: 'PGRST301' }, new Error('timeout'), null, undefined]) {
    assert.equal(isMissingTable(other), false);
  }
});

test('VITE_SUPABASE_FUNCTIONS_URL points every functions.invoke at hand-served functions', () => {
  assert.equal(functionsUrlOverride({}), null);
  assert.equal(functionsUrlOverride({ VITE_SUPABASE_FUNCTIONS_URL: '  ' }), null);
  assert.equal(functionsUrlOverride({ VITE_SUPABASE_FUNCTIONS_URL: 'http://127.0.0.1:8000/functions/v1/' }), 'http://127.0.0.1:8000/functions/v1');
  for (const bad of ['javascript:alert(1)', 'file:///tmp/x', 'not a url', 'https://u:p@x.test/functions/v1', 'https://x.test/f?k=1']) {
    assert.equal(functionsUrlOverride({ VITE_SUPABASE_FUNCTIONS_URL: bad }), null, bad);
  }

  const client = { functionsUrl: new URL('https://abc.supabase.co/functions/v1') };
  applyFunctionsUrlOverride(client, {});
  assert.equal(client.functionsUrl.href, 'https://abc.supabase.co/functions/v1');
  applyFunctionsUrlOverride(client, { VITE_SUPABASE_FUNCTIONS_URL: 'http://127.0.0.1:8000/functions/v1' });
  assert.equal(client.functionsUrl.href, 'http://127.0.0.1:8000/functions/v1');
  assert.equal(applyFunctionsUrlOverride(null, { VITE_SUPABASE_FUNCTIONS_URL: 'http://127.0.0.1:8000' }), null);

  const src = read('src/supabaseClient.js');
  assert.match(src, /applyFunctionsUrlOverride\(enableCheckpointBodySubstitution\(createClient\(/);
  assert.match(src, /\}\)\), env\)\n\s*: null;/);
});

test('the local stack writes the functions URL for the app when functions are hand-served', () => {
  const src = read('scripts/e2e-local-supabase.mjs');
  assert.match(src, /export function functionsUrlLines\(env = \{\}\)/);
  assert.match(src, /`VITE_SUPABASE_FUNCTIONS_URL=\$\{url\}`/);
  assert.match(src, /\.\.\.functionsUrlLines\(process\.env\),/);
  const serve = read('scripts/e2e-serve-functions.ts');
  assert.match(serve, /const names = Deno\.args\.length \? Deno\.args : allFunctionNames\(\);/);
  assert.match(serve, /!entry\.name\.startsWith\('_'\)/);
});

test('Download my data fetches stored files from the Supabase URL, not the functions host', async () => {
  const client = {
    url: 'http://127.0.0.1:8000/functions/v1',
    invoke: async () => ({
      data: { format: 1, files: [{ bucket: 'documents', path: 'u/a.pdf', url: 'http://kong:8000/storage/v1/object/sign/documents/u/a.pdf?token=t' }] },
      error: null,
    }),
  };
  const withBase = await requestAccountExport(client, { storageBase: 'http://127.0.0.1:54421/' });
  assert.equal(withBase.files[0].url, 'http://127.0.0.1:54421/storage/v1/object/sign/documents/u/a.pdf?token=t');
  // Without one, the functions host is still the fallback (unchanged behavior).
  const fallback = await requestAccountExport(client);
  assert.equal(fallback.files[0].url, 'http://127.0.0.1:8000/storage/v1/object/sign/documents/u/a.pdf?token=t');

  assert.match(read('src/components/SettingsPages.jsx'), /functionsClient: supabase\.functions,\s*storageBase: import\.meta\.env\.VITE_SUPABASE_URL,/);
  assert.match(read('src/components/AccountSettings.jsx'), /the Walkthru walks you own/);
});
