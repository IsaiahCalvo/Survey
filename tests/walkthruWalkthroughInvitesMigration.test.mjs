// Walkthru invites companion migration test:
// 1) Static checks on supabase/migrations/20261203100000_walkthru_walkthrough_invites.sql
//    (walkthru schema guard, one transaction, grants, no public.*).
// 2) Disposable local Postgres: clean skip without schema walkthru; applied
//    twice over stub walkthru tables with the canonical share guard and RLS.
//    Only the confirmed recipient can claim an invite. Viewer invites cannot
//    write, claimed Editor invites pass both write checks, and removed
//    invites lose access at once.
//    An unopened invite ends after 7 days; the invite-email lookups answer
//    only someone who manages the invite, never the invited person.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migrationName = '20261203100000_walkthru_walkthrough_invites.sql';
const sqlText = readFileSync(join(root, 'supabase/migrations', migrationName), 'utf8');

const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = {
  ...process.env,
  LC_ALL: 'C',
  LANG: 'C',
  PATH: [...pgBinDirs, process.env.PATH].join(':'),
};
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every(
  (bin) => spawnSync('which', [bin], { env }).status === 0,
);

test('Walkthru invites migration text: schema guard, transaction, grants', () => {
  const migrations = readdirSync(join(root, 'supabase/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  assert.equal(migrations.at(-1) >= migrationName, true);
  assert.match(sqlText, /to_regnamespace\('walkthru'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.walkthrough_shares'\)\s+is\s+null/i);
  assert.match(sqlText, /^\s*begin\s*;/im);
  assert.match(sqlText, /^\s*commit\s*;/im);
  assert.match(sqlText, /check \(role in \('viewer', 'editor'\)\)/);
  assert.match(sqlText, /grant execute on function walkthru\.claim_my_walkthrough_shares\(\) to authenticated;/);
  assert.match(sqlText, /grant execute on function walkthru\.current_user_walkthrough_share_role\(uuid\) to authenticated;/);
  assert.doesNotMatch(sqlText, /grant execute on function walkthru_private\./i);
  assert.match(sqlText, /email_confirmed_at is not null/);
  assert.doesNotMatch(sqlText.replace(/--[^\n]*/g, ''), /\bpublic\./i);
});

test(
  'Walkthru invites migration grants the right access in local Postgres',
  { skip: !hasPostgres && 'no local Postgres' },
  async (t) => {
    const temp = mkdtempSync(join(tmpdir(), 'survey-wtinv-'));
    const data = join(temp, 'data');
    const socket = join(temp, 's');
    const port = 59000 + Math.floor(Math.random() * 3000);
    const psqlArgs = ['-h', socket, '-p', String(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'];
    const run = (command, args, input) => {
      const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', env, input });
      if (result.status !== 0) {
        throw new Error(`${command} failed (${result.status})\n${result.stdout}\n${result.stderr}`);
      }
      return String(result.stdout || '').trim();
    };
    const sql = (source) => run('psql', [...psqlArgs, '-f', '-'], source);

    run('mkdir', ['-p', socket]);
    const made = spawnSync('initdb', ['-D', data, '--auth=trust', '--no-locale', '-E', 'UTF8'], {
      encoding: 'utf8',
      env,
    });
    if (made.status !== 0) {
      rmSync(temp, { recursive: true, force: true });
      t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
      return;
    }
    chmodSync(temp, 0o755);
    const started = spawnSync(
      'pg_ctl',
      ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'],
      { encoding: 'utf8', timeout: 15000, env },
    );
    if (started.status !== 0) {
      rmSync(temp, { recursive: true, force: true });
      t.skip('local Postgres would not start here');
      return;
    }
    t.after(() => {
      spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
      rmSync(temp, { recursive: true, force: true });
    });

    // Without schema walkthru the file skips and creates nothing.
    sql(sqlText);
    assert.equal(sql("select to_regnamespace('walkthru') is null;"), 't');

    const OWNER = '11111111-1111-4111-8111-111111111111';
    const VIEWER = '33333333-3333-4333-8333-333333333331';
    const EDITOR = '33333333-3333-4333-8333-333333333332';
    const UNCONFIRMED = '33333333-3333-4333-8333-333333333333';
    const WALK = '22222222-2222-4222-8222-222222222222';
    const DELETED_WALK = '22222222-2222-4222-8222-222222222223';
    const LEGACY_WALK = '22222222-2222-4222-8222-222222222224';

    sql(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      CREATE ROLE authenticator NOLOGIN;
      GRANT authenticated TO authenticator;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
        $$ select jsonb_build_object('email', nullif(current_setting('request.jwt.claim.email', true), '')) $$;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE SCHEMA walkthru;
      CREATE SCHEMA walkthru_private;
      GRANT USAGE ON SCHEMA walkthru TO authenticated;
      CREATE TABLE walkthru.walkthroughs (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL, organization_id uuid, deleted_at timestamptz, name text
      );
      CREATE TABLE walkthru.organization_members (
        organization_id uuid, user_id uuid, status text
      );
      CREATE TABLE walkthru_private.walkthrough_upload_scaffolds (
        walkthrough_id uuid, status text
      );
      CREATE TABLE walkthru.walkthrough_guest_links (
        id uuid PRIMARY KEY, walkthrough_id uuid, revoked_at timestamptz, expires_at timestamptz
      );
      CREATE TABLE walkthru.walkthrough_guests (
        link_id uuid, user_id uuid, walkthrough_id uuid
      );
      CREATE TABLE walkthru.walkthrough_shares (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), walkthrough_id uuid NOT NULL,
        owner_id uuid NOT NULL, invitee_user_id uuid, invitee_email text NOT NULL,
        role text NOT NULL DEFAULT 'viewer',
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        revoked_at timestamptz,
        CONSTRAINT walkthrough_shares_role_check CHECK (role = 'viewer')
      );
      CREATE FUNCTION walkthru_private.user_has_live_guest_grant(p_user_id uuid, p_walkthrough_id uuid)
        RETURNS boolean LANGUAGE sql STABLE AS $$ select false $$;
      CREATE TABLE walkthru.organizations (id uuid PRIMARY KEY, name text);
      CREATE TABLE walkthru.organization_invites (
        id uuid PRIMARY KEY, organization_id uuid, invited_email text, role text,
        token text, status text, expires_at timestamptz
      );
      CREATE FUNCTION walkthru_private.user_can_manage_walkthrough(p_user_id uuid, p_walkthrough_id uuid)
        RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
        $$ select exists (select 1 from walkthru.walkthroughs w
             where w.id = p_walkthrough_id and w.owner_id = p_user_id and w.deleted_at is null) $$;
      CREATE FUNCTION walkthru_private.current_user_can_manage_walkthrough(p_walkthrough_id uuid)
        RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
        $$ select walkthru_private.user_can_manage_walkthrough(auth.uid(), p_walkthrough_id) $$;
      CREATE FUNCTION walkthru_private.can_manage_org(p_organization_id uuid)
        RETURNS boolean LANGUAGE sql STABLE AS
        $$ select exists (select 1 from walkthru.organization_members m
             where m.organization_id = p_organization_id and m.user_id = auth.uid() and m.status = 'admin') $$;

      -- Match the canonical guard that runs on the deployed invite table.
      CREATE FUNCTION walkthru_private.is_trusted_audio_server_request()
        RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
        $$ select session_user = current_user $$;
      CREATE FUNCTION walkthru_private.enforce_share_owner_owns_walkthrough()
        RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
        declare
          v_actor_id uuid := auth.uid();
        begin
          if walkthru_private.is_trusted_audio_server_request() then
            return new;
          end if;
          if exists (
            select 1 from walkthru_private.walkthrough_upload_scaffolds pending
            where pending.walkthrough_id = new.walkthrough_id and pending.status = 'pending'
          ) then
            raise exception 'pending upload scaffold is server-managed' using errcode = '42501';
          end if;
          if v_actor_id is null
             or not walkthru_private.user_can_manage_walkthrough(v_actor_id, new.walkthrough_id) then
            raise exception 'actor cannot manage walkthrough sharing' using errcode = '42501';
          end if;
          if tg_op = 'INSERT' then
            if new.owner_id is distinct from v_actor_id then
              raise exception 'share owner must match actor' using errcode = '42501';
            end if;
          elsif new.id is distinct from old.id
             or new.walkthrough_id is distinct from old.walkthrough_id
             or new.owner_id is distinct from old.owner_id then
            raise exception 'share identity is immutable' using errcode = '42501';
          end if;
          return new;
        end;
        $$;
      CREATE TRIGGER enforce_share_owner_owns_walkthrough
        BEFORE INSERT OR UPDATE ON walkthru.walkthrough_shares
        FOR EACH ROW EXECUTE FUNCTION walkthru_private.enforce_share_owner_owns_walkthrough();
      CREATE FUNCTION walkthru_private.set_updated_at()
        RETURNS trigger LANGUAGE plpgsql AS $$
        begin
          new.updated_at := now();
          return new;
        end;
        $$;
      CREATE TRIGGER set_walkthrough_shares_updated_at
        BEFORE UPDATE ON walkthru.walkthrough_shares
        FOR EACH ROW EXECUTE FUNCTION walkthru_private.set_updated_at();
      ALTER TABLE walkthru.walkthrough_shares ENABLE ROW LEVEL SECURITY;
      GRANT SELECT, INSERT, UPDATE ON walkthru.walkthrough_shares TO authenticated;
      CREATE POLICY walkthrough_shares_canonical_read ON walkthru.walkthrough_shares
        FOR SELECT TO authenticated USING (
          walkthru_private.current_user_can_manage_walkthrough(walkthrough_id)
          OR (revoked_at IS NULL AND lower(invitee_email) = lower(auth.jwt() ->> 'email'))
        );
      CREATE POLICY walkthrough_shares_canonical_update ON walkthru.walkthrough_shares
        FOR UPDATE TO authenticated
        USING (walkthru_private.current_user_can_manage_walkthrough(walkthrough_id))
        WITH CHECK (walkthru_private.current_user_can_manage_walkthrough(walkthrough_id));

      INSERT INTO auth.users VALUES
        ('${OWNER}', 'owner@example.com', now()),
        ('${VIEWER}', 'viewer@example.com', now()),
        ('${EDITOR}', 'editor@example.com', now()),
        ('${UNCONFIRMED}', 'late@example.com', null);
      INSERT INTO walkthru.walkthroughs VALUES ('${WALK}', '${OWNER}', null, null, 'Collier NYC');
      INSERT INTO walkthru.walkthrough_shares (walkthrough_id, owner_id, invitee_email)
        VALUES ('${WALK}', '${OWNER}', 'viewer@example.com');
    `);

    sql(sqlText);
    sql(sqlText);

    // An Editor invite now fits the role rule.
    sql(`
      INSERT INTO walkthru.walkthrough_shares (walkthrough_id, owner_id, invitee_email, role) VALUES
        ('${WALK}', '${OWNER}', 'Editor@Example.com', 'editor'),
        ('${WALK}', '${OWNER}', 'late@example.com', 'editor');
      INSERT INTO walkthru.walkthroughs VALUES
        ('${DELETED_WALK}', '${OWNER}', null, now(), 'Deleted Walk'),
        ('${LEGACY_WALK}', '${OWNER}', null, null, 'Previously linked Walk');
      INSERT INTO walkthru.walkthrough_shares (walkthrough_id, owner_id, invitee_email, revoked_at) VALUES
        ('${DELETED_WALK}', '${OWNER}', 'editor@example.com', null),
        ('${WALK}', '${OWNER}', 'editor@example.com', now());
      INSERT INTO walkthru.walkthrough_shares (walkthrough_id, owner_id, invitee_email, invitee_user_id, expires_at)
        VALUES ('${LEGACY_WALK}', '${OWNER}', 'editor@example.com', '${EDITOR}', now() - interval '1 day');
    `);
    assert.throws(() => sql(`
      INSERT INTO walkthru.walkthrough_shares (walkthrough_id, owner_id, invitee_email, role)
        VALUES ('${WALK}', '${OWNER}', 'x@example.com', 'owner');
    `));

    const as = (uid, email, body) => sql(`
      begin;
      set local session authorization authenticator;
      set local role authenticated;
      select set_config('request.jwt.claim.sub', '${uid}', true);
      select set_config('request.jwt.claim.email', '${email}', true);
      ${body}
      commit;
    `).split('\n').at(-1);

    // RLS calls the private read check as its owner; run it with the claims only.
    const reads = (uid, email) => sql(`
      begin;
      select set_config('request.jwt.claim.sub', '${uid}', true);
      select set_config('request.jwt.claim.email', '${email}', true);
      select walkthru_private.current_user_has_active_walkthrough_share('${WALK}');
      commit;
    `).split('\n').at(-1);

    const canWrite = (uid) => sql(`select walkthru_private.user_can_write_walkthrough('${uid}', '${WALK}');`);
    const lockWrites = (uid) => {
      try {
        sql(`select walkthru_private.lock_actor_walkthrough_write_access('${uid}', '${WALK}');`);
        return true;
      } catch {
        return false;
      }
    };

    // Before claiming: the editor reads as a viewer and cannot write.
    assert.equal(as(EDITOR, 'editor@example.com', `select walkthru.current_user_walkthrough_share_role('${WALK}');`), 'viewer');
    assert.equal(canWrite(EDITOR), 'f');
    assert.equal(lockWrites(EDITOR), false);

    // The invitee can see their share but only the claim RPC can bind it.
    assert.equal(as(EDITOR, 'editor@example.com', `
      select count(*) from walkthru.walkthrough_shares
      where role = 'editor' and invitee_user_id is null;
    `), '1');
    assert.equal(as(EDITOR, 'editor@example.com', `
      with changed as (
        update walkthru.walkthrough_shares
        set invitee_user_id = '${EDITOR}', accepted_at = now()
        where role = 'editor' and invitee_user_id is null returning id
      ) select count(*) from changed;
    `), '0');
    assert.equal(as(VIEWER, 'editor@example.com', 'select walkthru.claim_my_walkthrough_shares();'), '0');
    const openEditorFields = `
      select to_jsonb(s) - array['invitee_user_id', 'accepted_at', 'updated_at']
      from walkthru.walkthrough_shares s where invitee_email = 'Editor@Example.com';
    `;
    const beforeClaim = sql(openEditorFields);
    sql(`insert into walkthru_private.walkthrough_upload_scaffolds values ('${WALK}', 'pending');`);
    assert.throws(
      () => as(EDITOR, 'editor@example.com', 'select walkthru.claim_my_walkthrough_shares();'),
      /pending upload scaffold is server-managed/,
    );
    sql(`delete from walkthru_private.walkthrough_upload_scaffolds where walkthrough_id = '${WALK}';`);
    assert.equal(as(EDITOR, 'editor@example.com', 'select walkthru.claim_my_walkthrough_shares();'), '1');
    assert.equal(sql(openEditorFields), beforeClaim);
    assert.equal(as(EDITOR, 'editor@example.com', `select walkthru.current_user_walkthrough_share_role('${LEGACY_WALK}');`), 'viewer');
    assert.equal(as(EDITOR, 'editor@example.com', 'select walkthru.claim_my_walkthrough_shares();'), '0');
    assert.equal(as(VIEWER, 'viewer@example.com', 'select walkthru.claim_my_walkthrough_shares();'), '1');
    assert.equal(as(UNCONFIRMED, 'late@example.com', 'select walkthru.claim_my_walkthrough_shares();'), '0');
    assert.equal(
      sql(`select count(*) from walkthru.walkthrough_shares where accepted_at is not null;`),
      '2',
    );

    assert.equal(as(EDITOR, 'editor@example.com', `select walkthru.current_user_walkthrough_share_role('${WALK}');`), 'editor');
    assert.equal(as(VIEWER, 'viewer@example.com', `select walkthru.current_user_walkthrough_share_role('${WALK}');`), 'viewer');
    assert.equal(as(UNCONFIRMED, 'nobody@example.com', `select coalesce(walkthru.current_user_walkthrough_share_role('${WALK}'), 'none');`), 'none');

    // Viewer never writes; claimed Editor writes through both checks; owner still writes.
    assert.equal(canWrite(VIEWER), 'f');
    assert.equal(lockWrites(VIEWER), false);
    assert.equal(canWrite(EDITOR), 't');
    assert.equal(lockWrites(EDITOR), true);
    assert.equal(canWrite(OWNER), 't');
    assert.equal(lockWrites(OWNER), true);
    assert.equal(canWrite(UNCONFIRMED), 'f');

    // Removing the invite or making it Viewer stops writes at once.
    assert.throws(
      () => as(OWNER, 'owner@example.com', `
        update walkthru.walkthrough_shares set owner_id = '${VIEWER}'
        where accepted_at is not null and invitee_user_id = '${EDITOR}';
      `),
      /share identity is immutable/,
    );
    as(OWNER, 'owner@example.com', `
      update walkthru.walkthrough_shares set role = 'viewer'
      where accepted_at is not null and invitee_user_id = '${EDITOR}';
    `);
    assert.equal(canWrite(EDITOR), 'f');
    sql(`update walkthru.walkthrough_shares set role = 'editor' where invitee_user_id = '${EDITOR}';`);
    assert.equal(canWrite(EDITOR), 't');
    sql(`update walkthru.walkthrough_shares set revoked_at = now() where invitee_user_id = '${EDITOR}';`);
    assert.equal(canWrite(EDITOR), 'f');
    assert.equal(lockWrites(EDITOR), false);
    assert.equal(as(EDITOR, 'editor@example.com', `select coalesce(walkthru.current_user_walkthrough_share_role('${WALK}'), 'none');`), 'none');

    // New invites end after 7 days unless opened.
    assert.equal(
      sql(`select round(extract(epoch from (expires_at - now())) / 86400) from walkthru.walkthrough_shares where invitee_email = 'late@example.com';`),
      '7',
    );
    // An ended, unopened invite neither reads nor can be claimed.
    sql(`
      update auth.users set email_confirmed_at = now() where id = '${UNCONFIRMED}';
      update walkthru.walkthrough_shares set expires_at = now() - interval '1 minute' where invitee_email = 'late@example.com';
    `);
    assert.equal(reads(UNCONFIRMED, 'late@example.com'), 'f');
    assert.equal(as(UNCONFIRMED, 'late@example.com', `select coalesce(walkthru.current_user_walkthrough_share_role('${WALK}'), 'none');`), 'none');
    assert.equal(as(UNCONFIRMED, 'late@example.com', 'select walkthru.claim_my_walkthrough_shares();'), '0');
    // Sending it again renews it.
    sql(`update walkthru.walkthrough_shares set expires_at = now() + interval '7 days' where invitee_email = 'late@example.com';`);
    assert.equal(reads(UNCONFIRMED, 'late@example.com'), 't');
    // An opened invite keeps working after its date passes.
    sql(`update walkthru.walkthrough_shares set expires_at = now() - interval '1 day' where invitee_user_id = '${VIEWER}';`);
    assert.equal(reads(VIEWER, 'viewer@example.com'), 't');
    assert.equal(as(VIEWER, 'viewer@example.com', `select walkthru.current_user_walkthrough_share_role('${WALK}');`), 'viewer');

    // The invite-email lookup answers the walk's manager, never the invitee.
    const viewerInvite = sql(`select id from walkthru.walkthrough_shares where invitee_user_id = '${VIEWER}';`);
    assert.equal(
      as(OWNER, 'owner@example.com', `select invitee_email || '|' || walkthrough_name || '|' || role from walkthru.walkthrough_invite_mail('${viewerInvite}');`).length > 0,
      true,
    );
    assert.equal(as(VIEWER, 'viewer@example.com', `select count(*) from walkthru.walkthrough_invite_mail('${viewerInvite}');`), '0');
    sql(`update walkthru.walkthrough_shares set revoked_at = now() where id = '${viewerInvite}';`);
    assert.equal(as(OWNER, 'owner@example.com', `select count(*) from walkthru.walkthrough_invite_mail('${viewerInvite}');`), '0');

    // The Company one answers an owner or admin while the invite is open.
    const ORG = '44444444-4444-4444-8444-444444444444';
    const ORG_INVITE = '55555555-5555-4555-8555-555555555555';
    sql(`
      insert into walkthru.organizations values ('${ORG}', 'Kal Voe');
      insert into walkthru.organization_members values ('${ORG}', '${OWNER}', 'admin');
      insert into walkthru.organization_invites values
        ('${ORG_INVITE}', '${ORG}', 'New@Example.com', 'member', 'tok', 'pending', now() + interval '14 days');
    `);
    assert.equal(
      as(OWNER, 'owner@example.com', `select invited_email || '|' || organization_name || '|' || token from walkthru.organization_invite_mail('${ORG_INVITE}');`),
      'new@example.com|Kal Voe|tok',
    );
    assert.equal(as(VIEWER, 'new@example.com', `select count(*) from walkthru.organization_invite_mail('${ORG_INVITE}');`), '0');
    sql(`update walkthru.organization_invites set status = 'revoked' where id = '${ORG_INVITE}';`);
    assert.equal(as(OWNER, 'owner@example.com', `select count(*) from walkthru.organization_invite_mail('${ORG_INVITE}');`), '0');
  },
);
