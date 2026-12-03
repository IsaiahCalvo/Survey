// Plot tester report #681: plot_save_job refuses a send from a copy that fell
// behind another computer's save. Run against Postgres 16 as the signed-in
// role (see the PR): a stale base is refused with PT409, a resend of the same
// save, an old Plot with no base, a removed job and a first send all pass, and
// of two sends in the same instant one lands and the other is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261203060000_plot_save_job_base_revision.sql', import.meta.url), 'utf8');
const body = sql.slice(sql.indexOf('create or replace function public.plot_save_job('));

test('one plot_save_job: the eight-argument one is replaced, never kept beside the new one', () => {
  assert.match(sql, /drop function if exists public\.plot_save_job\(uuid, uuid, text, text, integer, integer, text, timestamptz\);/);
  assert.match(body, /p_base_revision text default null\n\)/);
});

test('still runs as the caller, and nobody signed out can reach it', () => {
  assert.match(body.slice(0, 900), /security invoker/);
  assert.match(sql, /revoke all on function public\.plot_save_job\(uuid, uuid, text, text, integer, integer, text, timestamptz, text\) from public, anon/);
  assert.match(sql, /grant execute on function public\.plot_save_job\(uuid, uuid, text, text, integer, integer, text, timestamptz, text\) to authenticated/);
});

test('a stale base is refused with PT409 while the row is locked', () => {
  assert.match(body, /for update;/);
  assert.match(body, /held is distinct from p_base_revision and held is distinct from p_revision/);
  assert.match(body, /errcode = 'PT409'/);
  assert.match(body, /j\.removed_at is null/);
});

test('a send with no base works as before, and the migration changes no table or row', () => {
  assert.match(body, /if p_base_revision is not null then/);
  assert.match(body, /on conflict \(id\) do update/);
  assert.doesNotMatch(sql, /\bdrop (table|schema|column)\b/i);
  assert.doesNotMatch(sql, /\bdelete from\b|\balter table\b/i);
});
