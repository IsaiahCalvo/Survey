// KAL-1055: bring_page_comments copies comments onto a new version at their new
// spots, and moves the ones whose page became a drawing of its own. On a real PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const migration = (name) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [OWNER, EDITOR, VIEWER, STRANGER] = [1, 2, 3, 4].map(id);
const [PROJECT, OTHER] = [11, 12].map(id);
// An old version and the new one, a file of two pages, a sheet of its own, a
// drawing in another project, and two with no project.
const [OLD, NEXT, PLANS, SHEET, ELSEWHERE, LOOSE, LOOSE_OF_EDITOR] = [21, 22, 23, 24, 25, 26, 27].map(id);

test('KAL-1055: PostgreSQL brings the comments of a drawing to where its page went', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-comments-follow-'));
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
                       and c.status = 'active' and (r = 'viewer' or c.role = r)) $$;
      create function public.user_can_access_document(d uuid, r text) returns boolean language sql stable security definer as $$
        select exists (select 1 from public.documents x where x.id = d
          and (x.user_id = auth.uid() or public.user_can_access_project(x.project_id, r))) $$;
      insert into auth.users select x::uuid from unnest(array['${[OWNER, EDITOR, VIEWER, STRANGER].join("','")}']) x;
      insert into public.projects (id, user_id) values ('${PROJECT}', '${OWNER}'), ('${OTHER}', '${OWNER}');
      insert into public.project_collaborators values ('${PROJECT}', '${EDITOR}', 'active', 'editor'), ('${PROJECT}', '${VIEWER}', 'active', 'viewer');
      insert into public.documents (id, user_id, project_id, superseded_by) values
        ('${NEXT}', '${OWNER}', '${PROJECT}', null), ('${OLD}', '${OWNER}', '${PROJECT}', '${NEXT}'),
        ('${PLANS}', '${OWNER}', '${PROJECT}', null), ('${SHEET}', '${OWNER}', '${PROJECT}', null),
        ('${ELSEWHERE}', '${OWNER}', '${OTHER}', null), ('${LOOSE}', '${OWNER}', null, null), ('${LOOSE_OF_EDITOR}', '${EDITOR}', null, null);
      ${['20261028050000_mark_comments', '20261110138000_carry_mark_comments', '20261110172000_project_items', '20261110178000_comment_pins',
    '20261113001000_mark_comment_resolve', '20261224080000_kal_978_pins_in_issues_list', '20261227190000_comments_stay_with_their_sheet',
    '20261231020000_kal_1055_comments_follow_the_plan', '20261231020000_kal_1055_comments_follow_the_plan'].map(migration).join('\n')}
    `);
    const put = (n, doc, page, body, kind, x = null, y = null) => sql(`
      insert into public.mark_comments (id, document_id, page_number, author_id, body, mark_id, pin_kind, pin_x, pin_y, pin_status, pin_number)
      values ('${id(n)}', '${doc}', ${page}, '${OWNER}', '${body}', ${kind ? 'null' : "'m1'"}, ${kind ? `'${kind}'` : 'null'}, ${x}, ${y}, ${kind === 'issue' ? "'open', 1" : 'null, null'});`);
    const reply = (n, to, doc, body) => sql(`insert into public.mark_comments (id, document_id, thread_id, page_number, author_id, body) values ('${id(n)}', '${doc}', '${id(to)}', 1, '${EDITOR}', '${body}');`);
    const bring = (from, to, spots) => `select public.bring_page_comments('${from}', '${to}', '${JSON.stringify(spots)}');`;
    const on = (doc) => sql(`select string_agg(body || ' ' || page_number || coalesce(' ' || pin_x || ',' || pin_y, ''), '; ' order by body) from public.mark_comments where document_id = '${doc}';`);

    put(101, OLD, 1, 'door', 'comment', 400, 200);
    put(102, OLD, 1, 'leak', 'issue', 10, 20);
    put(103, OLD, 1, 'mark', null);
    put(104, OLD, 1, 'not named', 'comment', 5, 5);
    put(105, OLD, 1, 'taken back', 'comment', 5, 5);
    put(106, OLD, 1, 'page gone', 'comment', 5, 5);
    sql(`update public.mark_comments set deleted_at = now() where id = '${id(105)}'; update public.mark_comments set sheet_gone = true where id = '${id(106)}';`);
    reply(111, 101, OLD, 'reply one');
    const spots = { [id(101)]: { page: 1, x: 300, y: 300 }, [id(102)]: { page: 1, x: 105, y: 210 }, [id(103)]: { page: 1 }, [id(105)]: { page: 1 }, [id(106)]: { page: 1 } };

    // Only for people who can edit both, inside one project.
    for (const uid of [VIEWER, STRANGER]) assert.throws(() => as(uid, bring(OLD, NEXT, spots)), /Document not found/);
    assert.throws(() => as('', bring(OLD, NEXT, spots)), /Not signed in/);
    assert.throws(() => sql(`set role anon; ${bring(OLD, NEXT, spots)}`), /permission denied/);
    assert.throws(() => as(OWNER, bring(OLD, ELSEWHERE, spots)), /same project/);
    assert.throws(() => as(OWNER, bring(OLD, LOOSE, spots)), /same project/);
    assert.throws(() => as(EDITOR, bring(LOOSE_OF_EDITOR, LOOSE, {})), /Document not found/);
    assert.throws(() => as(OWNER, bring(OLD, NEXT, [])), /comments to bring/);

    // A new version gets a copy at the new spot, once; the old one stays as it was.
    const before = on(OLD);
    assert.equal(as(EDITOR, bring(OLD, NEXT, spots)), '4');
    assert.equal(on(NEXT), 'door 1 300,300; leak 1 105,210; mark 1; reply one 1');
    assert.equal(on(OLD), before);
    assert.equal(as(EDITOR, bring(OLD, NEXT, spots)), '0');
    reply(112, 101, OLD, 'reply two');
    assert.equal(as(EDITOR, bring(OLD, NEXT, spots)), '1');
    assert.equal(on(NEXT), 'door 1 300,300; leak 1 105,210; mark 1; reply one 1; reply two 1');
    // The Issue is one row in the project's list, on both.
    const links = () => sql(`select title || ': ' || (select string_agg(l->>'document_id', ' ' order by l->>'document_id') from jsonb_array_elements(links) l) from public.project_items order by title;`);
    assert.equal(links(), `leak: ${OLD} ${NEXT}`);

    // A page that became a drawing: its threads go there with their replies.
    put(201, PLANS, 2, 'crack', 'issue', 600, 400);
    put(202, PLANS, 1, 'stays', 'comment', 1, 2);
    reply(211, 201, PLANS, 'seen');
    assert.equal(as(EDITOR, bring(PLANS, SHEET, { [id(201)]: { page: 1, x: 400, y: 400 }, [id(211)]: { page: 1 } })), '2');
    assert.equal(on(SHEET), 'crack 1 400,400; seen 1');
    assert.equal(on(PLANS), 'stays 1 1,2');
    assert.equal(sql(`select thread_id from public.mark_comments where body = 'seen';`), id(201));
    assert.equal(links(), `crack: ${SHEET}\nleak: ${OLD} ${NEXT}`);
    assert.equal(as(EDITOR, bring(PLANS, SHEET, { [id(201)]: { page: 1, x: 1, y: 1 } })), '0');
    // The list and the pin still follow each other.
    sql("update public.project_items set status = 'closed' where title = 'crack';");
    assert.equal(sql(`select pin_status from public.mark_comments where id = '${id(201)}';`), 'closed');
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'immediate', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
