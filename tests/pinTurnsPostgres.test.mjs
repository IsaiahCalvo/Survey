// KAL-1055: set_pin_turns keeps how a pin's page was turned, and only lets an
// editor move the pin along. On a real PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const migration = (name) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [OWNER, EDITOR, VIEWER, STRANGER, COMMENTER] = [1, 2, 3, 4, 5].map(id);
const [PROJECT, OTHER] = [11, 12].map(id);
// An old version and the new one, a file of two pages, a sheet of its own, a
// drawing in another project, and two with no project.
const [OLD, NEXT, PLANS, SHEET, ELSEWHERE, LOOSE, LOOSE_OF_EDITOR] = [21, 22, 23, 24, 25, 26, 27].map(id);

test('KAL-1055: PostgreSQL keeps the turn of a page pin', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-pin-turns-'));
  const cluster = join(dir, 'db');
  const run = (cmd, args, input) => execFileSync(cmd, args, {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, input, stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
  const sql = (query) => run('psql', ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], query);
  const as = (uid, query) => sql(`set role authenticated; set test.uid = '${uid}'; ${query}`);
  let started = false;
  try {
    run('initdb', ['-D', cluster, '-A', 'trust', '-U', 'postgres', '--no-locale']);
    run('pg_ctl', ['-D', cluster, '-l', join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses=''`, '-w', 'start']);
    started = true;
    sql(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      grant usage on schema auth to public;
      create publication supabase_realtime;
      create table public.feature_flags (key text primary key, mode text, description text);
      create table public.profiles (id uuid primary key, email text, full_name text);
      create table public.projects (id uuid primary key, user_id uuid, user_archived_at timestamptz);
      create table public.project_collaborators (project_id uuid, user_id uuid, status text, role text);
      create table public.documents (id uuid primary key, user_id uuid, project_id uuid, superseded_by uuid, user_archived_at timestamptz);
      create table public.document_collaborators (document_id uuid, user_id uuid, status text, role text);
      create function public.is_guest_session() returns boolean language sql stable as $$ select false $$;
      create function public.is_agent_session() returns boolean language sql stable as $$ select false $$;
      create function public.user_can_access_project(p uuid, r text) returns boolean language sql stable security definer as $$
        select exists (select 1 from public.projects where id = p and user_id = auth.uid())
          or exists (select 1 from public.project_collaborators c where c.project_id = p and c.user_id = auth.uid()
                       and c.status = 'active' and (r = 'viewer' or c.role = r or (r = 'commenter' and c.role = 'editor'))) $$;
      create function public.user_can_access_document(d uuid, r text) returns boolean language sql stable security definer as $$
        select exists (select 1 from public.documents x where x.id = d
          and (x.user_id = auth.uid() or public.user_can_access_project(x.project_id, r))) $$;
      insert into auth.users select x::uuid from unnest(array['${[OWNER, EDITOR, VIEWER, STRANGER, COMMENTER].join("','")}']) x;
      insert into public.projects (id, user_id) values ('${PROJECT}', '${OWNER}'), ('${OTHER}', '${OWNER}');
      insert into public.project_collaborators values ('${PROJECT}', '${EDITOR}', 'active', 'editor'), ('${PROJECT}', '${VIEWER}', 'active', 'viewer');
      insert into public.documents (id, user_id, project_id, superseded_by) values
        ('${NEXT}', '${OWNER}', '${PROJECT}', null), ('${OLD}', '${OWNER}', '${PROJECT}', '${NEXT}'),
        ('${PLANS}', '${OWNER}', '${PROJECT}', null), ('${SHEET}', '${OWNER}', '${PROJECT}', null),
        ('${ELSEWHERE}', '${OWNER}', '${OTHER}', null), ('${LOOSE}', '${OWNER}', null, null), ('${LOOSE_OF_EDITOR}', '${EDITOR}', null, null);
      ${['20261028050000_mark_comments', '20261110138000_carry_mark_comments', '20261110172000_project_items', '20261110178000_comment_pins',
    '20261113001000_mark_comment_resolve', '20261224080000_kal_978_pins_in_issues_list', '20261227190000_comments_stay_with_their_sheet',
    '20261231020000_kal_1055_comments_follow_the_plan',
    '20261231030000_kal_1055_pins_turn_with_their_page', '20261231030000_kal_1055_pins_turn_with_their_page'].map(migration).join('\n')}
    `);
    sql(`insert into public.project_collaborators values ('${PROJECT}', '${COMMENTER}', 'active', 'commenter');
      insert into public.mark_comments (id, document_id, page_number, author_id, body, pin_kind, pin_x, pin_y) values
        ('${id(101)}', '${NEXT}', 1, '${OWNER}', 'door', 'comment', 311.9878992803893, 200.1234567890123),
        ('${id(102)}', '${SHEET}', 1, '${OWNER}', 'other drawing', 'comment', 1, 2);`);
    const set = (uid, pins, doc = NEXT) => as(uid, `select public.set_pin_turns('${doc}', '${JSON.stringify(pins)}');`);
    const row = (n = 101) => sql(`select round(pin_x::numeric, 3) || ',' || round(pin_y::numeric, 3) || ' ' || coalesce(pin_turn::text, 'none') from public.mark_comments where id = '${id(n)}';`);
    const at = { x: 311.987899280389, y: 200.123456789012 };
    const first = { [id(101)]: { turn: 0, ...at, was: { turn: null, ...at } } };

    for (const uid of [VIEWER, STRANGER, '']) assert.throws(() => set(uid, first), /Document not found/);
    assert.throws(() => sql(`set role anon; select public.set_pin_turns('${NEXT}', '{}');`), /permission denied/);
    assert.throws(() => set(OWNER, []), /pins are needed/);
    assert.throws(() => set(OWNER, { [id(101)]: { ...first[id(101)], turn: 45 } }), /pin_turn_quarter/);
    // Only pins of this drawing.
    assert.equal(set(OWNER, { [id(102)]: { turn: 0, x: 1, y: 2, was: { turn: null, x: 1, y: 2 } } }), '0');

    // A commenter names the turn, and moves nothing.
    assert.equal(set(COMMENTER, { [id(101)]: { turn: 90, x: 5, y: 6, was: { turn: null, ...at } } }), '0');
    assert.equal(set(COMMENTER, first), '1');
    assert.equal(row(), '311.988,200.123 0');
    assert.equal(sql(`select pin_x from public.mark_comments where id = '${id(101)}';`), '311.9878992803893');
    const turned = { [id(101)]: { turn: 90, x: 411.876, y: 311.988, was: { turn: 0, ...at } } };
    assert.equal(set(COMMENTER, turned), '0');
    // An editor brings the spot along, once.
    assert.equal(set(EDITOR, turned), '1');
    assert.equal(set(EDITOR, turned), '0');
    assert.equal(row(), '411.876,311.988 90');
    // Someone moved it since: that spot stands, for the page as it is then.
    as(EDITOR, `select public.update_page_pin('${id(101)}', 1, 50, 60);`);
    assert.equal(row(), '50.000,60.000 none');
    assert.equal(set(EDITOR, { [id(101)]: { turn: 180, x: 1, y: 1, was: { turn: 90, x: 411.876, y: 311.988 } } }), '0');
    // A status change moves nothing, so the turn stays.
    assert.equal(set(EDITOR, { [id(101)]: { turn: 90, x: 50, y: 60, was: { turn: null, x: 50, y: 60 } } }), '1');
    sql(`update public.mark_comments set page_number = 2, resolved_at = now() where id = '${id(101)}';`);
    assert.equal(row(), '50.000,60.000 90');
    // Taken to another drawing, or copied to a new version: as that one shows it.
    as(EDITOR, `select public.bring_page_comments('${NEXT}', '${SHEET}', '${JSON.stringify({ [id(101)]: { page: 1 } })}');`);
    assert.equal(row(), '50.000,60.000 none');
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'immediate', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
