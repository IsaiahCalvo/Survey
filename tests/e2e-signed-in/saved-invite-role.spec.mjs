// KAL-1046: a Free account that accepts an Editor invite is a Viewer, and the
// app says "Your Editor role is saved and turns on when your plan includes
// it". Going Pro turns it on, in a project and in a document. A role the owner
// set by hand since then stays as the owner set it.
import crypto from 'node:crypto';
import { addDocument, makeUser, must } from './accountFixtures.mjs';
import { adminClient, apiClientFor, expect, test } from './helpers.mjs';

const roleIn = async (admin, table, column, id, userId) => (await must('role', admin.from(table)
  .select('role').eq(column, id).eq('user_id', userId).single())).role;

test('a saved Editor role turns on with Pro, and only where the owner left it alone', async () => {
  const admin = adminClient();
  const owner = await makeUser(admin, 'role-owner');
  const guest = await makeUser(admin, 'role-guest');
  const project = async (name) => (await must('project', admin.from('projects').insert({ user_id: owner.id, name }).select('id').single())).id;
  const left = await project('Pine School');
  const touched = await project('Oak School');
  const doc = await addDocument(admin, owner, { name: 'Pine Level 1.pdf' });
  const invite = async (table, column, id) => {
    const token = crypto.randomBytes(16).toString('hex');
    await must('invite', admin.from(table).insert({
      [column]: id, token, role: 'editor', intended_role: 'editor', target_email: guest.email, created_by: owner.id,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    }));
    return token;
  };
  const api = await apiClientFor(guest);
  for (const [fn, table, column, id] of [
    ['kal31_accept_project_invite', 'project_invites', 'project_id', left],
    ['kal31_accept_project_invite', 'project_invites', 'project_id', touched],
    ['kal31_accept_document_invite', 'document_invites', 'document_id', doc.id],
  ]) {
    const [answer] = await must('accept', api.rpc(fn, { invite_token: await invite(table, column, id) }));
    expect(answer).toMatchObject({ status: 'accepted', effective_role: 'viewer', intended_role: 'editor', upgrade_required: true });
  }
  // The owner makes them an Editor by hand, then thinks better of it.
  for (const role of ['editor', 'viewer']) {
    await must('hand role', admin.from('project_collaborators').update({ role }).eq('project_id', touched).eq('user_id', guest.id));
  }

  // The guest can't call the function that turns roles on.
  expect((await api.rpc('turn_on_saved_invite_roles', { p_user: guest.id })).error).toBeTruthy();
  expect(await roleIn(admin, 'project_collaborators', 'project_id', left, guest.id)).toBe('viewer');

  await must('go Pro', admin.from('user_subscriptions').upsert({ user_id: guest.id, tier: 'pro', status: 'active' }, { onConflict: 'user_id' }));
  expect(await roleIn(admin, 'project_collaborators', 'project_id', left, guest.id)).toBe('editor');
  expect(await roleIn(admin, 'document_collaborators', 'document_id', doc.id, guest.id)).toBe('editor');
  expect(await roleIn(admin, 'project_collaborators', 'project_id', touched, guest.id)).toBe('viewer');
});

test('a Walkthru plan turns a saved Editor role on too', async () => {
  const admin = adminClient();
  const owner = await makeUser(admin, 'walk-owner');
  const guest = await makeUser(admin, 'walk-guest');
  const { id } = await must('project', admin.from('projects').insert({ user_id: owner.id, name: 'Elm School' }).select('id').single());
  const token = crypto.randomBytes(16).toString('hex');
  await must('invite', admin.from('project_invites').insert({
    project_id: id, token, role: 'editor', intended_role: 'editor', target_email: guest.email, created_by: owner.id,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  }));
  const api = await apiClientFor(guest);
  await must('accept', api.rpc('kal31_accept_project_invite', { invite_token: token }));
  expect(await roleIn(admin, 'project_collaborators', 'project_id', id, guest.id)).toBe('viewer');
  await must('Walkthru Pro', admin.auth.admin.updateUserById(guest.id, { app_metadata: { account_plan: 'pro' } }));
  expect(await roleIn(admin, 'project_collaborators', 'project_id', id, guest.id)).toBe('editor');
});
