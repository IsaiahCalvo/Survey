// #2000 (High, security): removing someone from a drawing takes back the
// survey template access that drawing gave them. Rows are switched off
// (status 'document_removed'), never deleted; a template invite the person
// accepted stays; a new share turns the row back on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DOCUMENT_REMOVED_STATUS,
  grantDocumentTemplates,
  planTemplateGrants,
} from '../src/services/sharedTemplates.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const MIGRATION = read('supabase/migrations/20261202150000_template_access_follows_document_access.sql');

const A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const C = 'cccccccc-0000-4000-8000-00000000000c';
const E = 'eeeeeeee-0000-4000-8000-00000000000e';
const DOC = 'dddddddd-0000-4000-8000-00000000000d';
const TPL = '11111111-0000-4000-8000-000000000001';

function makeDb() {
  return {
    templates: [{ id: TPL, user_id: A, name: 'Walls', config: { id: 't_a1', name: 'Walls' }, user_archived_at: null }],
    documents: [{ id: DOC, user_id: A, project_id: null }],
    document_collaborators: [
      { document_id: DOC, user_id: B, role: 'editor', email: 'b@example.com', status: 'active' },
      { document_id: DOC, user_id: C, role: 'viewer', email: 'c@example.com', status: 'active' },
    ],
    template_collaborators: [],
    template_invites: [],
    document_templates: [],
    projects: [],
    project_collaborators: [],
    writes: [],
    rpcs: [],
  };
}

const canAccessTemplate = (db, uid, tplId, need) => {
  const tpl = db.templates.find((t) => t.id === tplId);
  if (!tpl) return false;
  if (tpl.user_id === uid) return true;
  const row = db.template_collaborators.find((r) => r.template_id === tplId && r.user_id === uid && r.status === 'active');
  if (!row) return false;
  const rank = { viewer: 1, editor: 2, owner: 3 };
  return rank[row.role] >= rank[need];
};

// resync_template_grants as in the migration, for one drawing: a row its
// drawing no longer backs is switched off; invites and the owner are kept.
function resync(db, uid, templateIds) {
  const mine = templateIds.filter((id) => db.templates.find((t) => t.id === id)?.user_id === uid);
  let n = 0;
  for (const row of db.template_collaborators) {
    if (!mine.includes(row.template_id) || row.status !== 'active') continue;
    if (!['viewer', 'editor'].includes(row.role)) continue;
    if (db.template_invites.some((i) => i.template_id === row.template_id && i.accepted_by === row.user_id)) continue;
    const linked = db.document_templates.filter((l) => l.template_id === row.template_id).map((l) => l.document_id);
    const roles = db.document_collaborators
      .filter((c) => linked.includes(c.document_id) && c.user_id === row.user_id && c.status === 'active')
      .map((c) => c.role);
    const rank = Math.max(0, ...roles.map((r) => (r === 'editor' || r === 'owner' ? 2 : 1)));
    if (rank === 0) { row.status = DOCUMENT_REMOVED_STATUS; n += 1; }
    else if (rank === 1 && row.role === 'editor') { row.role = 'viewer'; n += 1; }
  }
  return n;
}

function clientFor(db, uid) {
  const from = (table) => {
    const filters = [];
    let op = 'select';
    let payload = null;
    let single = false;
    const builder = {
      select() { return builder; },
      eq(col, v) { filters.push((r) => String(r[col]) === String(v)); return builder; },
      in(col, vs) { filters.push((r) => vs.map(String).includes(String(r[col]))); return builder; },
      maybeSingle() { single = true; return builder; },
      insert(rows) { op = 'insert'; payload = rows; return builder; },
      update(patch) { op = 'update'; payload = patch; return builder; },
      upsert(rows) { op = 'upsert'; payload = rows; return builder; },
      then(resolve, reject) { try { resolve(run()); } catch (e) { reject(e); } },
    };
    const visible = (r) => (table === 'templates' ? canAccessTemplate(db, uid, r.id, 'viewer')
      : table === 'template_collaborators' ? canAccessTemplate(db, uid, r.template_id, 'viewer')
        : true);
    const run = () => {
      const rows = db[table];
      const match = (r) => filters.every((f) => f(r)) && visible(r);
      if (op === 'insert') {
        if (payload.some((r) => !canAccessTemplate(db, uid, r.template_id, 'owner'))) {
          return { data: null, error: { message: 'new row violates row-level security policy' } };
        }
        payload.forEach((r, i) => rows.push({ id: `tc-${rows.length + i}`, ...r }));
        db.writes.push({ table, op, n: payload.length });
        return { data: null, error: null };
      }
      if (op === 'upsert') {
        const fresh = payload.filter((r) => !rows.some((x) => x.document_id === r.document_id && x.template_id === r.template_id));
        rows.push(...fresh.map((r) => ({ ...r })));
        db.writes.push({ table, op, n: fresh.length });
        return { data: null, error: null };
      }
      if (op === 'update') {
        let hit = rows.filter(match);
        if (table === 'template_collaborators') hit = hit.filter((r) => canAccessTemplate(db, uid, r.template_id, 'owner'));
        if (table === 'templates') hit = hit.filter((r) => r.user_id === uid || canAccessTemplate(db, uid, r.id, 'editor'));
        hit.forEach((r) => Object.assign(r, payload));
        db.writes.push({ table, op, n: hit.length });
        return { data: null, error: null };
      }
      const out = rows.filter(match).map((r) => ({ ...r }));
      return { data: single ? (out[0] ?? null) : out, error: null };
    };
    return builder;
  };
  const rpc = async (name, args) => {
    db.rpcs.push({ name, args });
    if (name === 'resync_template_grants') return { data: resync(db, uid, args.p_template_ids), error: null };
    return { data: null, error: { message: 'unknown rpc' } };
  };
  return { from, rpc };
}

const grant = (db) => grantDocumentTemplates({ client: clientFor(db, A), documentId: DOC, userId: A, templateRowIds: [TPL] });
const rowOf = (db, uid) => db.template_collaborators.find((r) => r.user_id === uid);

test('plan: a person no longer on the drawing is listed for removal; invites, the owner and switched-off rows are not', () => {
  const plan = planTemplateGrants({
    templateRowIds: [TPL],
    templateOwners: new Map([[TPL, A]]),
    members: [{ userId: C, role: 'viewer' }],
    existing: [
      { id: 'r-b', template_id: TPL, user_id: B, role: 'editor', status: 'active' },
      { id: 'r-c', template_id: TPL, user_id: C, role: 'viewer', status: 'active' },
      { id: 'r-e', template_id: TPL, user_id: E, role: 'editor', status: 'active' },
      { id: 'r-a', template_id: TPL, user_id: A, role: 'owner', status: 'active' },
      { id: 'r-x', template_id: TPL, user_id: 'x', role: 'editor', status: 'removed' },
    ],
    grantedBy: A,
    invitedKeys: new Set([`${TPL}|${E}`]),
  });
  assert.deepEqual(plan.removals.map((r) => r.id), ['r-b']);
  assert.deepEqual([plan.inserts.length, plan.upgrades.length, plan.downgrades.length, plan.reactivations.length], [0, 0, 0, 0]);
});

test('plan: a row the database switched off comes back on when the person is a member again', () => {
  const plan = planTemplateGrants({
    templateRowIds: [TPL],
    templateOwners: new Map([[TPL, A]]),
    members: [{ userId: B, role: 'viewer' }],
    existing: [{ id: 'r-b', template_id: TPL, user_id: B, role: 'editor', status: DOCUMENT_REMOVED_STATUS }],
    grantedBy: A,
  });
  assert.deepEqual(plan.reactivations.map((r) => [r.id, r.role]), [['r-b', 'viewer']]);
  assert.deepEqual(plan.removals, []);
  assert.deepEqual(plan.inserts, []);
});

test('the owner removes an Editor: their template row is switched off (kept, not deleted) and they can no longer edit', async () => {
  const db = makeDb();
  await grant(db);
  assert.equal(rowOf(db, B).role, 'editor');
  db.document_collaborators = db.document_collaborators.filter((r) => r.user_id !== B);

  const res = await grant(db);
  assert.equal(res.removed, 1);
  assert.deepEqual(db.rpcs.map((r) => [r.name, r.args.p_template_ids]), [['resync_template_grants', [TPL]]]);
  assert.equal(db.template_collaborators.length, 2, 'nothing is deleted');
  assert.equal(rowOf(db, B).status, DOCUMENT_REMOVED_STATUS);
  assert.equal(rowOf(db, C).status, 'active');
  await clientFor(db, B).from('templates').update({ name: 'B edit' }).eq('id', TPL);
  assert.equal(db.templates[0].name, 'Walls');
});

test('an explicit template invite survives being removed from the drawing', async () => {
  const db = makeDb();
  await grant(db);
  db.template_invites = [{ template_id: TPL, accepted_by: B }];
  db.document_collaborators = db.document_collaborators.filter((r) => r.user_id !== B);
  await grant(db);
  assert.deepEqual([rowOf(db, B).role, rowOf(db, B).status], ['editor', 'active']);
});

test('removing the last member still takes their template access back', async () => {
  const db = makeDb();
  await grant(db);
  db.document_collaborators = [];
  const res = await grant(db);
  assert.equal(res.skipped, 'not shared');
  assert.equal(res.removed, 2);
  assert.deepEqual(db.template_collaborators.map((r) => r.status), [DOCUMENT_REMOVED_STATUS, DOCUMENT_REMOVED_STATUS]);
});

test('shared again: the switched-off row comes back with the new role', async () => {
  const db = makeDb();
  await grant(db);
  db.document_collaborators = db.document_collaborators.filter((r) => r.user_id !== B);
  await grant(db);
  db.document_collaborators.push({ document_id: DOC, user_id: B, role: 'viewer', email: 'b@example.com', status: 'active' });
  const res = await grant(db);
  assert.equal(res.granted, 1);
  assert.deepEqual([rowOf(db, B).role, rowOf(db, B).status], ['viewer', 'active']);
});

test('nothing changed: no database check and no template writes', async () => {
  const db = makeDb();
  await grant(db);
  const tcWrites = () => db.writes.filter((w) => w.table === 'template_collaborators').length;
  const writes = tcWrites();
  await grant(db);
  assert.equal(db.rpcs.length, 0);
  assert.equal(tcWrites(), writes);
});

test('Manage access: removing someone re-checks the drawing\'s templates', () => {
  const modal = read('src/home/AccessManagementModal.jsx');
  const remove = modal.slice(modal.indexOf('const handleRemove'), modal.indexOf('const handleRevoke'));
  assert.match(remove, /grantRememberedDocumentTemplates\(\{ client: supabase, documentId, user: currentUser \}\)/);
});

test('migration: triggers switch rows off on removal, never delete, and keep invites', () => {
  assert.match(MIGRATION, /AFTER DELETE OR UPDATE OF status, role, user_id, document_id ON public\.document_collaborators/);
  assert.match(MIGRATION, /AFTER DELETE OR UPDATE OF status, role, user_id, project_id ON public\.project_collaborators/);
  assert.match(MIGRATION, /AFTER DELETE ON public\.document_templates/);
  assert.match(MIGRATION, /SET status = 'document_removed'/);
  assert.doesNotMatch(MIGRATION, /DELETE\s+FROM\s+public\.template_collaborators/i);
  assert.match(MIGRATION, /i\.accepted_by = p_user/);
  assert.match(MIGRATION, /t\.user_id <> p_user/);
  // Only the owner-checked entry point is callable from the app.
  assert.match(MIGRATION, /REVOKE ALL ON FUNCTION public\.sync_document_template_grants\(UUID, UUID\[\]\) FROM PUBLIC, anon, authenticated;/);
  assert.match(MIGRATION, /GRANT EXECUTE ON FUNCTION public\.resync_template_grants\(UUID\[\]\) TO authenticated;/);
  assert.match(MIGRATION, /AND t\.user_id = auth\.uid\(\);/);
  // A new share turns the row back on; guests still get nothing.
  assert.match(MIGRATION, /OR public\.template_collaborators\.status = 'document_removed';/);
  assert.match(MIGRATION, /IF public\.is_guest_session\(\) OR public\.document_access_is_guest_only\(p_document_id\) THEN/);
  assert.equal(DOCUMENT_REMOVED_STATUS, 'document_removed');
});
