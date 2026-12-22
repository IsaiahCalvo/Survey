// KAL-974 data walls migration (20261222060000): in a disposable local
// Postgres, one person cannot reach another's data by naming it in a row of
// their own. Documents only enter a Project through an editor and never change
// owner; a Walkthru row cannot name another walk's stored file; a template
// share opens only its sender's files and cannot be rewritten; a walk is linked
// to a Project only by someone who may edit it; a company's paid fields are the
// server's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const sqlText = readFileSync(join(root, 'supabase/migrations/20261222060000_kal_974_data_walls.sql'), 'utf8');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('migration text: guarded, one transaction, nothing dropped but its own names', () => {
  const code = sqlText.replace(/--[^\n]*/g, '');
  assert.match(code, /to_regnamespace\('walkthru'\)\s+is\s+null/i);
  assert.match(code, /^\s*begin\s*;/im);
  assert.match(code, /^\s*commit\s*;/im);
  assert.doesNotMatch(code, /\b(drop table|drop column|delete from|truncate)\b/i);
});

test('one account cannot reach another\'s data in local Postgres', { skip: !hasPostgres && 'no local Postgres' }, async (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-k974-'));
  const data = join(temp, 'data');
  const socket = join(temp, 's');
  const port = 59000 + Math.floor(Math.random() * 3000);
  const psql = (source) => spawnSync('psql', ['-h', socket, '-p', String(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq', '-f', '-'], { encoding: 'utf8', env, input: source });
  const sql = (source) => {
    const result = psql(source);
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  spawnSync('mkdir', ['-p', socket]);
  const made = spawnSync('initdb', ['-D', data, '--auth=trust', '--no-locale', '-E', 'UTF8'], { encoding: 'utf8', env });
  if (made.status !== 0) {
    rmSync(temp, { recursive: true, force: true });
    t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
    return;
  }
  chmodSync(temp, 0o755);
  const started = spawnSync('pg_ctl', ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'], { encoding: 'utf8', timeout: 15000, env });
  if (started.status !== 0) {
    rmSync(temp, { recursive: true, force: true });
    t.skip('local Postgres would not start here');
    return;
  }
  t.after(() => {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
    rmSync(temp, { recursive: true, force: true });
  });

  const id = (group, n) => `${String(group).repeat(8)}-${String(group).repeat(4)}-4${String(group).repeat(3)}-8${String(group).repeat(3)}-${String(n).padStart(12, '0')}`;
  const OWNER = id(1, 1);
  const EDITOR = id(1, 2);
  const VIEWER = id(1, 3);
  const STRANGER = id(1, 4);
  const PROJECT = id(2, 1);
  const STRANGER_PROJECT = id(2, 2);
  const DOC = id(3, 1);
  const EDITOR_DOC = id(3, 2);
  const VIEWER_DOC = id(3, 3);
  const WALK = id(4, 1);
  const STRANGER_WALK = id(4, 2);
  const SHARED_WALK = id(4, 3);
  const ORG = id(5, 1);
  const secret = `${OWNER}/walkthroughs/${WALK}/media/secret.jpg`;
  const strangerIcon = `${STRANGER}/icon.png`;

  sql(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
      $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ select (auth.jwt() ->> 'sub')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;

    CREATE TABLE public.projects (id uuid PRIMARY KEY, user_id uuid NOT NULL);
    CREATE TABLE public.project_collaborators (project_id uuid, user_id uuid, role text);
    CREATE FUNCTION public.user_can_access_project(proj_id uuid, required_role text DEFAULT 'viewer')
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
      SELECT EXISTS (SELECT 1 FROM public.projects WHERE id = proj_id AND user_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.project_collaborators
                      WHERE project_id = proj_id AND user_id = auth.uid()
                        AND (role = 'editor' OR role = required_role)) $$;
    CREATE TABLE public.documents (id uuid PRIMARY KEY, user_id uuid NOT NULL, project_id uuid, name text);
    GRANT SELECT, INSERT, UPDATE ON public.documents TO authenticated;
    CREATE FUNCTION public.app_moves_document(doc uuid, proj uuid) RETURNS void LANGUAGE sql SECURITY DEFINER
      AS $$ update public.documents set project_id = proj where id = doc $$;
    INSERT INTO public.projects VALUES ('${PROJECT}', '${OWNER}'), ('${STRANGER_PROJECT}', '${STRANGER}');
    INSERT INTO public.project_collaborators VALUES ('${PROJECT}', '${EDITOR}', 'editor'), ('${PROJECT}', '${VIEWER}', 'viewer');
    INSERT INTO public.documents VALUES ('${DOC}', '${OWNER}', '${PROJECT}', 'plan'), ('${EDITOR_DOC}', '${EDITOR}', null, 'e'), ('${VIEWER_DOC}', '${VIEWER}', null, 'v');
  `);

  // Without schema walkthru the Walkthru half does nothing and does not fail.
  sql(sqlText);

  sql(`
    CREATE SCHEMA walkthru;
    CREATE SCHEMA walkthru_private;
    CREATE SCHEMA storage;
    GRANT USAGE ON SCHEMA walkthru, walkthru_private, storage TO authenticated;
    CREATE TABLE walkthru.walkthroughs (id uuid PRIMARY KEY, owner_id uuid NOT NULL, viewer_id uuid, deleted_at timestamptz);
    CREATE TABLE walkthru.organizations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text, slug text, plan text DEFAULT 'enterprise',
      billing_status text DEFAULT 'pending', stripe_customer_id text, stripe_subscription_id text, seat_count int DEFAULT 3,
      created_by uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), survey_company_id uuid);
    CREATE TABLE walkthru.organization_members (organization_id uuid, user_id uuid);
    CREATE FUNCTION walkthru_private.is_org_member(org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
      $$ select exists (select 1 from walkthru.organization_members where organization_id = org and user_id = auth.uid()) $$;
    CREATE FUNCTION walkthru_private.current_user_can_write_walkthrough(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
      $$ select exists (select 1 from walkthru.walkthroughs where id = p and owner_id = auth.uid() and deleted_at is null) $$;
    -- The live one also trusts session_user postgres, which is what this test signs in as.
    CREATE FUNCTION walkthru_private.is_trusted_audio_server_request() RETURNS boolean LANGUAGE sql STABLE AS
      $$ select coalesce(auth.jwt() ->> 'role', '') = 'service_role' $$;
    CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS
      $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    CREATE FUNCTION walkthru_private.walkthrough_id_for_storage_path(p text) RETURNS uuid LANGUAGE plpgsql IMMUTABLE AS $$
      declare f text[] := storage.foldername(p); c text := case when f[2] = 'walkthroughs' then f[3] else f[2] end;
      begin
        if c is null or c !~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then return null; end if;
        return c::uuid;
      end $$;
    ${['floor_assets', 'media_assets', 'audio_recordings', 'transcripts', 'tts_assets'].map((table) => `
    CREATE TABLE walkthru.${table} (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, walkthrough_id uuid, storage_path text, deleted_at timestamptz);`).join('')}
    CREATE TABLE walkthru.movement_paths (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, walkthrough_id uuid, path_storage_path text, deleted_at timestamptz);
    CREATE TABLE walkthru.node_types (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, walkthrough_id uuid, organization_id uuid, icon_storage_path text, deleted_at timestamptz);
    CREATE TABLE walkthru.template_share_invites (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sender_id uuid, sender_email text, recipient_email text, kind text, payload jsonb, status text DEFAULT 'pending', accepted_by uuid);
    GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA walkthru TO authenticated;
    ALTER TABLE walkthru.organizations ENABLE ROW LEVEL SECURITY;
    CREATE POLICY organizations_insert_creator ON walkthru.organizations FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid());
    CREATE POLICY organizations_select ON walkthru.organizations FOR SELECT TO authenticated USING (created_by = auth.uid());
    CREATE POLICY organizations_update_owner ON walkthru.organizations FOR UPDATE TO authenticated USING (created_by = auth.uid());
    CREATE TABLE public.project_walkthroughs (project_id uuid, walkthrough_id uuid, updated_at timestamptz, PRIMARY KEY (project_id, walkthrough_id));
    ALTER TABLE public.project_walkthroughs ENABLE ROW LEVEL SECURITY;
    CREATE POLICY project_walkthroughs_select ON public.project_walkthroughs FOR SELECT TO authenticated USING (public.user_can_access_project(project_id, 'viewer'));
    CREATE POLICY project_walkthroughs_insert ON public.project_walkthroughs FOR INSERT TO authenticated WITH CHECK (true);
    GRANT SELECT, INSERT, UPDATE ON public.project_walkthroughs TO authenticated;
    CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON storage.objects TO authenticated;

    INSERT INTO walkthru.walkthroughs VALUES ('${WALK}', '${OWNER}', null, null), ('${STRANGER_WALK}', '${STRANGER}', null, null), ('${SHARED_WALK}', '${OWNER}', '${STRANGER}', null);
    INSERT INTO walkthru.media_assets (owner_id, walkthrough_id, storage_path) VALUES ('${OWNER}', '${WALK}', '${secret}');
    INSERT INTO walkthru.organizations (id, name, created_by) VALUES ('${ORG}', 'Acme', '${OWNER}');
    INSERT INTO walkthru.organization_members VALUES ('${ORG}', '${OWNER}'), ('${ORG}', '${EDITOR}');
    INSERT INTO walkthru.node_types (owner_id, organization_id, icon_storage_path) VALUES ('${OWNER}', '${ORG}', '${OWNER}/library/icon.png');
    INSERT INTO storage.objects (bucket_id, name) VALUES ('walkthrough-assets', '${secret}'), ('walkthrough-assets', '${strangerIcon}');
  `);
  sql(sqlText);
  sql(sqlText);

  const run = (user, query, role = 'authenticated') => psql(`
    begin;
    set local role authenticated;
    select 'claims' from set_config('request.jwt.claims', '${JSON.stringify({ sub: user, role, email: `${user}@example.com` })}', true);
    ${query}
    commit;
  `);
  const allowed = (user, query, role) => {
    const result = run(user, query, role);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split('\n').at(-1).replace(/^claims$/, '');
  };
  const refused = (user, query, reason) => {
    const result = run(user, query);
    assert.notEqual(result.status, 0, `went through: ${query}`);
    assert.match(result.stderr, reason);
  };

  // 1 and 2. Documents.
  const addDoc = (user, n, project) => `insert into public.documents values ('${id(6, n)}', '${user}', ${project ? `'${project}'` : 'null'}, 'x');`;
  refused(STRANGER, addDoc(STRANGER, 1, PROJECT), /Only an editor or owner/);
  refused(VIEWER, addDoc(VIEWER, 2, PROJECT), /Only an editor or owner/);
  refused(VIEWER, `update public.documents set project_id = '${PROJECT}' where id = '${VIEWER_DOC}';`, /Only an editor or owner/);
  refused(OWNER, `update public.documents set user_id = '${STRANGER}' where id = '${DOC}';`, /owner_cannot_change/);
  allowed(STRANGER, addDoc(STRANGER, 3, null));
  allowed(OWNER, addDoc(OWNER, 4, PROJECT));
  allowed(EDITOR, `update public.documents set project_id = '${PROJECT}' where id = '${EDITOR_DOC}';`);
  allowed(EDITOR, `update public.documents set project_id = null where id = '${EDITOR_DOC}';`);
  allowed(VIEWER, `update public.documents set name = 'new', user_id = user_id, project_id = project_id where id = '${DOC}';`);
  allowed(VIEWER, `select public.app_moves_document('${VIEWER_DOC}', '${PROJECT}');`);

  // 3. Stored files.
  for (const [table, column] of [['floor_assets', 'storage_path'], ['media_assets', 'storage_path'], ['audio_recordings', 'storage_path'], ['transcripts', 'storage_path'], ['tts_assets', 'storage_path'], ['movement_paths', 'path_storage_path']]) {
    const add = (user, walk, path) => `insert into walkthru.${table} (owner_id, walkthrough_id, ${column}) values ('${user}', '${walk}', ${path ? `'${path}'` : 'null'});`;
    refused(STRANGER, add(STRANGER, STRANGER_WALK, secret), /another walkthrough/);
    allowed(STRANGER, add(STRANGER, STRANGER_WALK, null));
    refused(STRANGER, `update walkthru.${table} set ${column} = '${secret}' where owner_id = '${STRANGER}';`, /another walkthrough/);
    allowed(STRANGER, add(STRANGER, STRANGER_WALK, `${STRANGER}/walkthroughs/${STRANGER_WALK}/a.pdf`));
    // The same walk's file, first stored by someone else on it.
    allowed(OWNER, add(OWNER, WALK, `${EDITOR}/walkthroughs/${WALK}/b.pdf`));
    allowed(EDITOR, `update walkthru.${table} set deleted_at = now() where owner_id = '${OWNER}';`);
    allowed(STRANGER, add(STRANGER, STRANGER_WALK, secret), 'service_role');
  }
  const icon = (user, walk, path) => allowed(user, `insert into walkthru.node_types (owner_id, walkthrough_id, icon_storage_path) values ('${user}', '${walk}', '${path}') returning coalesce(icon_storage_path, 'none');`);
  assert.equal(icon(STRANGER, STRANGER_WALK, secret), 'none');
  assert.equal(icon(STRANGER, STRANGER_WALK, strangerIcon), strangerIcon);
  assert.equal(icon(STRANGER, STRANGER_WALK, `${OWNER}/library/icon.png`), 'none');
  assert.equal(icon(EDITOR, WALK, `${OWNER}/library/icon.png`), `${OWNER}/library/icon.png`);

  // Template shares.
  const share = (sender, to, path) => `insert into walkthru.template_share_invites (sender_id, sender_email, recipient_email, kind, payload)
    values ('${sender}', 'ceo@example.com', '${to}@example.com', 'category', '${JSON.stringify({ nodeType: { icon_storage_path: path } })}');`;
  allowed(STRANGER, share(STRANGER, STRANGER, secret));
  const files = (user) => allowed(user, "select coalesce(string_agg(name, ','), 'none') from storage.objects;");
  assert.equal(files(STRANGER), 'none');
  assert.equal(sql("select string_agg(distinct sender_email, ',') from walkthru.template_share_invites;"), `${STRANGER}@example.com`);
  refused(STRANGER, `update walkthru.template_share_invites set sender_id = '${OWNER}';`, /cannot be changed/);
  allowed(STRANGER, share(STRANGER, VIEWER, strangerIcon));
  assert.equal(files(VIEWER), strangerIcon);
  allowed(VIEWER, `update walkthru.template_share_invites set status = 'accepted', accepted_by = '${VIEWER}' where recipient_email = '${VIEWER}@example.com';`);
  assert.equal(files(VIEWER), 'none');

  // 4. Linking a walk to a Project.
  const link = (project, walk) => `insert into public.project_walkthroughs (project_id, walkthrough_id) values ('${project}', '${walk}')
    on conflict (project_id, walkthrough_id) do update set updated_at = now();`;
  refused(STRANGER, link(STRANGER_PROJECT, SHARED_WALK), /row-level security/);
  refused(STRANGER, link(PROJECT, STRANGER_WALK), /row-level security/);
  allowed(STRANGER, link(STRANGER_PROJECT, STRANGER_WALK));
  allowed(OWNER, link(PROJECT, WALK));
  allowed(OWNER, link(PROJECT, WALK));

  // A company's paid fields.
  refused(OWNER, 'update walkthru.organizations set seat_count = 500;', /permission denied/);
  refused(OWNER, "update walkthru.organizations set billing_status = 'active';", /permission denied/);
  allowed(OWNER, "update walkthru.organizations set name = 'Acme 2', updated_at = now();");
  const company = (seats, billing) => `insert into walkthru.organizations (name, slug, plan, billing_status, seat_count, created_by) values ('N', 'n', 'enterprise', '${billing}', ${seats}, '${EDITOR}');`;
  allowed(EDITOR, company(3, 'pending'));
  refused(EDITOR, company(3, 'active'), /row-level security/);
  refused(EDITOR, company(50, 'pending'), /row-level security/);
});
