import test from 'node:test';
import assert from 'node:assert/strict';

import {
  KNOWN_DOCUMENT_ROLES,
  createDocumentRoleRefresh,
  fetchMyDocumentRole,
  NO_DOCUMENT_ROLE,
  readMyDocumentRole,
  resolveReadOnlyReason,
} from '../src/lib/collab/documentRole.js';

test('KNOWN_DOCUMENT_ROLES lists owner/editor/commenter/viewer', () => {
  assert.deepEqual([...KNOWN_DOCUMENT_ROLES].sort(), ['commenter', 'editor', 'owner', 'viewer']);
});

test('fetchMyDocumentRole fails open on missing inputs and errors', async () => {
  assert.equal(await fetchMyDocumentRole(null, 'doc'), null);
  assert.equal(await fetchMyDocumentRole({ rpc: async () => ({}) }, null), null);
  assert.equal(await fetchMyDocumentRole({
    rpc: async () => ({ data: null, error: { message: 'boom' } }),
  }, 'doc'), null);
  assert.equal(await fetchMyDocumentRole({
    rpc: async () => {
      throw new Error('network');
    },
  }, 'doc'), null);
  assert.equal(await fetchMyDocumentRole({
    rpc: async () => ({ data: 'admin', error: null }),
  }, 'doc'), null);
});

test('fetchMyDocumentRole returns known roles from the RPC', async () => {
  assert.equal(await fetchMyDocumentRole({
    rpc: async (name, args) => {
      assert.equal(name, 'get_my_document_role');
      assert.equal(args.doc_id, 'doc-1');
      return { data: 'editor', error: null };
    },
  }, 'doc-1'), 'editor');
});

test('resolveReadOnlyReason prefers revoked over viewer', () => {
  assert.equal(resolveReadOnlyReason({ accessRevoked: true, docRole: 'viewer' }), 'revoked');
  assert.equal(resolveReadOnlyReason({ accessRevoked: false, docRole: 'viewer' }), 'viewer');
  assert.equal(resolveReadOnlyReason({ accessRevoked: false, docRole: 'owner' }), null);
  assert.equal(resolveReadOnlyReason(), null);
});

test('an open editor becomes read-only and a failed refresh cannot restore edit access', async () => {
  const answers = ['editor', 'viewer', null];
  const changes = [];
  const watch = createDocumentRoleRefresh(async () => answers.shift(), (role) => changes.push(role));
  await watch.refresh();
  await watch.refresh();
  await watch.refresh();
  assert.deepEqual(changes, ['editor', 'viewer']);
  assert.equal(resolveReadOnlyReason({ docRole: watch.role }), 'viewer');
});

test('a late editor response cannot undo a newer viewer role', async () => {
  let finishOld;
  const oldRole = new Promise((resolve) => { finishOld = resolve; });
  const answers = [oldRole, Promise.resolve('viewer')];
  const changes = [];
  const watch = createDocumentRoleRefresh(() => answers.shift(), (role) => changes.push(role));
  const pending = watch.refresh();
  await watch.refresh();
  finishOld('editor');
  await pending;
  assert.deepEqual(changes, ['viewer']);
});

test('an open document learns its person was removed, but not from a failed read or a signed-out one', async () => {
  const client = (reply, user = { id: 'u' }) => ({ rpc: async () => reply, auth: { getSession: async () => ({ data: { session: user ? { user } : null } }) } });
  assert.equal(await readMyDocumentRole(client({ data: null, error: null }), 'doc'), NO_DOCUMENT_ROLE);
  assert.equal(await readMyDocumentRole(client({ data: null, error: null }, null), 'doc'), null);
  assert.equal(await readMyDocumentRole(client({ data: null, error: { message: 'offline' } }), 'doc'), null);
  assert.equal(await readMyDocumentRole(client({ data: 'editor', error: null }), 'doc'), 'editor');
});

test('access counts as lost after two refusals in a row, and comes back with a role', async () => {
  const answers = [NO_DOCUMENT_ROLE, NO_DOCUMENT_ROLE, 'editor', NO_DOCUMENT_ROLE, 'editor', NO_DOCUMENT_ROLE, null, NO_DOCUMENT_ROLE, NO_DOCUMENT_ROLE, 'viewer'];
  const heard = []; const roles = [];
  const watch = createDocumentRoleRefresh(async () => answers.shift(), (role) => roles.push(role), undefined, undefined, (lost) => heard.push(lost));
  while (answers.length) await watch.refresh();
  assert.deepEqual(heard, [true, false]);
  assert.deepEqual(roles, ['editor', 'viewer']);
});
