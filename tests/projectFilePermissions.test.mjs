// Projects file menu: Delete and Share are greyed out for viewers/editors of a
// shared project unless they uploaded the file (the server blocks them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canManageProjectFile } from '../src/home/projectFilePermissions.js';

const owned = { id: 'p1', user_id: 'owner' };

test('uploader and project owner can manage; others cannot', () => {
  assert.equal(canManageProjectFile({ user_id: 'me' }, owned, 'me'), true);
  assert.equal(canManageProjectFile({ user_id: 'x' }, owned, 'owner'), true);
  assert.equal(canManageProjectFile({ user_id: 'x', my_role: 'owner' }, owned, 'me'), true);
  assert.equal(canManageProjectFile({ user_id: 'owner', my_role: 'viewer' }, owned, 'me'), false);
  assert.equal(canManageProjectFile({ user_id: 'owner', my_role: 'editor' }, owned, 'me'), false);
  assert.equal(canManageProjectFile({ user_id: 'owner' }, null, 'me'), false);
  assert.equal(canManageProjectFile({ user_id: 'me' }, owned, null), false);
});

test('file menu wires Delete and Share to the check', () => {
  const src = readFileSync(new URL('../src/home/ProjectsFolderTree.jsx', import.meta.url), 'utf8');
  assert.match(src, /canManageProjectFile\(f, open, user\?\.id\)/);
  assert.match(src, /label: 'Delete', danger: true, reason: canManage \? lockedBlock\(\[f\], 'delete'\) : noManageTitle/);
  assert.match(src, /label: 'Invite people or copy link…', reason: canManage \? null : noManageTitle/);
  // The rows (and the reason tip on a greyed-out row) come from MenuRows.
  assert.match(src, /<MenuRows items=\{items\} tip=\{tip\}/);
  assert.match(readFileSync(new URL('../src/components/MenuRows.jsx', import.meta.url), 'utf8'), /tip\(it\.reason, tipSide\)/);
  // Select bar uses the same rule.
  assert.match(src, /can=\{manageCan\(selectedFiles, open, user\?\.id\)\}/);
});

test('project menu: Share and Delete are owner-only', async () => {
  const { canManageProject } = await import('../src/home/projectFilePermissions.js');
  assert.equal(canManageProject(owned, 'owner'), true);
  assert.equal(canManageProject({ user_id: 'x', my_role: 'owner' }, 'me'), true);
  assert.equal(canManageProject(owned, 'me'), false);
  assert.equal(canManageProject(owned, null), false);
  const src = readFileSync(new URL('../src/home/ProjectsFolderTree.jsx', import.meta.url), 'utf8');
  assert.match(src, /canManageProject\(proj, user\?\.id\)/);
  assert.match(src, /label: 'Share', reason: ownerOnly/);
  assert.match(src, /label: 'Delete', danger: true, reason: ownerOnly/);
  // Share adds a member and makes a link; the menu doesn't say it three times (KAL-1076).
  assert.doesNotMatch(src, /label: 'Add member'|label: 'Get link'/);
});

test('projects select bar: Share/Delete are owner-only (phone + desktop)', async () => {
  const { projectSelectionCan } = await import('../src/home/projectFilePermissions.js');
  const mine = { id: 'a', user_id: 'me' };
  const theirs = { id: 'b', user_id: 'other', my_role: 'editor' };
  assert.deepEqual(projectSelectionCan([mine], 'me'), { delete: true, share: true });
  assert.deepEqual(projectSelectionCan([theirs], 'me'), {
    delete: 'Only the project owner can do this', share: 'Only the project owner can do this',
  });
  assert.equal(projectSelectionCan([mine, theirs], 'me').delete, 'Only the project owner can do this');
  assert.equal(projectSelectionCan([mine, { id: 'c', user_id: 'me' }], 'me').share, 'Share one project at a time');
  const src = readFileSync(new URL('../src/home/ProjectsFolderTree.jsx', import.meta.url), 'utf8');
  assert.equal(src.match(/can=\{projectSelectionCan\(filtered\.filter\(\(p\) => selProj\.has\(p\.id\)\), user\?\.id, projectRoleFor\)\}/g)?.length, 2);
  // #2569: a viewer's Duplicate made a project of their own out of a shared one.
  const role = (p) => (p.user_id === 'me' ? 'owner' : 'viewer');
  assert.equal(projectSelectionCan([mine, theirs], 'me', role).duplicate, 'Viewers can look but not copy this project');
  assert.equal('duplicate' in projectSelectionCan([mine], 'me', role), false);
});

// Moving a file out of its project is the uploader's or the project owner's,
// like Delete: an editor's Move ended in an error. A commenter gets the same
// greyed rows as a viewer.
test('Move follows Delete, and a commenter is blocked like a viewer', () => {
  const src = readFileSync(new URL('../src/home/ProjectsFolderTree.jsx', import.meta.url), 'utf8');
  assert.match(src, /label: 'Move to project…', reason: canManage \? lockedBlock\(\[f\], 'move'\) : noManageTitle/);
  assert.match(src, /move: ok \? lockedBlock\(files, 'move'\) \|\| true : reason/);
  assert.match(src, /myRole === 'commenter' \? 'Commenters can comment but not change this project'/);
});
