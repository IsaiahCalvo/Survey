// KAL-971: a drawing (or account) that was synced with Excel can be deleted.
// excel_sync_audit stays append-only for everything but its own foreign keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261222070100_excel_sync_audit_parent_delete.sql', import.meta.url), 'utf8');
const body = sql.slice(sql.indexOf('begin\n  if tg_op'));

test('a delete passes only once the drawing itself is gone', () => {
  assert.match(body, /if tg_op = 'DELETE' then\s+if not exists \(select 1 from public\.documents where id = old\.document_id\) then\s+return old;/);
});

test('an update passes only when it clears the actor of a deleted account', () => {
  assert.match(body, /new\.actor_id is null\s+and old\.actor_id is not null\s+and to_jsonb\(new\) - 'actor_id' = to_jsonb\(old\) - 'actor_id'\s+and not exists \(select 1 from auth\.users where id = old\.actor_id\) then\s+return new;/);
});

test('everything else is still refused', () => {
  assert.match(body, /end if;\s+raise exception 'excel_sync_audit is append-only \(% blocked\)', tg_op;\s+end;/);
});
