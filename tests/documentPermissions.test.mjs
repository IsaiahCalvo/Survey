import test from 'node:test';
import assert from 'node:assert/strict';
import { canManageDocument, copyBlock, lockedBlock, manageSelectionBlock, sendBlockReason } from '../src/home/documentPermissions.js';

const mine = { user_id: 'u1' };
const sharedOwner = { user_id: 'u2', my_role: 'owner' };
const sharedEditor = { user_id: 'u2', my_role: 'editor' };
const sharedViewer = { user_id: 'u2', my_role: 'viewer' };

test('uploader and owner can manage; editor and viewer cannot', () => {
  assert.equal(canManageDocument(mine, 'u1'), true);
  assert.equal(canManageDocument(sharedOwner, 'u1'), true);
  assert.equal(canManageDocument(sharedEditor, 'u1'), false);
  assert.equal(canManageDocument(sharedViewer, 'u1'), false);
  assert.equal(canManageDocument(null, 'u1'), false);
  assert.equal(canManageDocument({ user_id: undefined }, undefined), false);
});

test('a selection is blocked when any document is not manageable', () => {
  assert.equal(manageSelectionBlock([mine, sharedOwner], 'u1', 'delete'), null);
  assert.equal(manageSelectionBlock([mine, sharedViewer], 'u1', 'delete'), 'Only the owner can delete some of these');
  assert.equal(manageSelectionBlock([sharedEditor], 'u1', 'share'), 'Only the owner can share this');
});

test('only the people who can edit send a document to another app', () => {
  for (const raw of [mine, sharedOwner, sharedEditor, { user_id: 'u2' }]) assert.equal(sendBlockReason(raw, 'u1'), null);
  for (const raw of [sharedViewer, { user_id: 'u2', my_role: 'commenter' }]) {
    assert.equal(sendBlockReason(raw, 'u1'), 'View only. Ask the owner if you need to edit.');
  }
});

test('a project viewer cannot copy its documents out; a document shared on its own can be copied', () => {
  const inProject = { ...sharedViewer, project_id: 'p', project_role: 'viewer' };
  assert.equal(copyBlock([inProject], 'u1'), 'You can only view this project, so you can’t copy its documents.');
  assert.match(copyBlock([mine, inProject], 'u1'), /^Some of these/);
  for (const raw of [mine, sharedViewer, { ...sharedEditor, project_role: 'viewer' }, { ...mine, project_role: 'viewer' }]) {
    assert.equal(copyBlock([raw], 'u1'), null);
  }
});

test('desktop bulk pane shows the block reason on greyed Share / Delete', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/home/DocumentsLedger.jsx', import.meta.url), 'utf8');
  for (const verb of ['share', 'delete']) {
    assert.ok(
      src.includes(`aria-disabled={selectionBlock('${verb}') ? true : undefined} {...tip(selectionBlock('${verb}') || '', 'above')}`)
        && src.includes(`activateOrExplain(selectionBlock('${verb}'),`),
      `bulk pane ${verb} button carries the reason tooltip`,
    );
  }
});

test('a file kept on this device says why it cannot be shared (round 4, r4d #5)', async () => {
  const { shareBlockReason } = await import('../src/home/documentPermissions.js');
  assert.match(shareBlockReason({ device_file: true }, null), /^Files on this device can’t be shared\. Sign in/);
  assert.match(shareBlockReason({ device_file: true, user_id: 'u1' }, 'u1'), /Save it to your account first\.$/);
  assert.equal(shareBlockReason({ user_id: 'u1' }, 'u1'), null);
  assert.equal(shareBlockReason({ user_id: 'u2' }, 'u1'), 'Only the owner can share this');
});

test('a locked document keeps its name and project and cannot be deleted (KAL-1001)', () => {
  const locked = { ...mine, locked_at: '2026-12-24T09:00:00Z' };
  assert.equal(manageSelectionBlock([locked], 'u1', 'rename'), 'This document is locked. Unlock it to rename it.');
  assert.equal(manageSelectionBlock([locked], 'u1', 'delete'), 'This document is locked. Unlock it to delete it.');
  assert.equal(manageSelectionBlock([mine, locked], 'u1', 'delete'), 'Some of these are locked. Unlock them to delete them.');
  assert.equal(lockedBlock([locked], 'move'), 'This document is locked. Unlock it to move it.');
  assert.equal(manageSelectionBlock([locked], 'u1', 'share'), null, 'sharing still works');
  assert.equal(lockedBlock([mine], 'move'), null);
  // Someone who can't manage it at all hears that first.
  assert.equal(manageSelectionBlock([{ ...sharedViewer, locked_at: locked.locked_at }], 'u1', 'delete'), 'Only the owner can delete this');
});

test('only the owner moves a document, and a copy of one shared on its own goes to no project', async () => {
  assert.equal(manageSelectionBlock([sharedViewer], 'u1', 'move'), 'Only the owner can move this');
  const { readFileSync } = await import('node:fs');
  const dashboard = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const body = dashboard.match(/const homeOfCopy = \(doc\) => \{([\s\S]*?)\n  \};/)[1];
  const home = new Function('doc', 'user', 'projects', body);
  const me = { id: 'u1' };
  assert.equal(home({ user_id: 'u2', project_id: 'theirs' }, me, []), null);
  assert.equal(home({ user_id: 'u2', project_id: 'ours' }, me, [{ id: 'ours' }]), 'ours');
  assert.equal(home({ user_id: 'u1', project_id: 'mine' }, me, []), 'mine');
  assert.equal(home({ user_id: 'u1' }, me, []), null);
  assert.equal(home({ user_id: 'u2', project_id: 'ours', project_role: 'viewer' }, me, [{ id: 'ours' }]), null);
  assert.equal(home({ user_id: 'u2', project_id: 'ours', project_role: 'editor' }, me, [{ id: 'ours' }]), 'ours');
});
