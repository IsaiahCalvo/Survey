// #1972 (Cursor sign-up walk): the invite helper said Free people join a
// Commenter link as Viewer, but the server keeps them Commenter. The server
// is the rule: only an Editor or Owner invite drops to Viewer on Free.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freeInviteNote } from '../src/utils/collaboratorRoles.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('#1972: the server drops only Editor and Owner invites to Viewer on Free', () => {
  const sql = read('../supabase/migrations/20261109200000_invite_accept_refuses_guest_sessions.sql');
  const rules = sql.match(/IF v_invite\.intended_role IN \([^)]*\) AND v_caller_tier = 'free' THEN\s*v_final_role := 'viewer';/g) || [];
  assert.equal(rules.length, 3, 'document, project and template invites');
  for (const rule of rules) assert.match(rule, /IN \('editor', 'owner'\)/);
});

test('#1972: the helper and copy confirmation explain what Free recipients get', () => {
  assert.equal(freeInviteNote('Commenter'), ' Free recipients can comment too.');
  assert.equal(freeInviteNote('Viewer'), '');
  for (const role of ['Editor', 'Owner']) {
    assert.equal(freeInviteNote(role), ' Free recipients enter as Viewer until they upgrade.');
  }
  // The project Invite box says the same as the Share box (KAL-974).
  assert.match(read('../src/home/ManageTeamModal.jsx'), /joins as \{linkRole\.toLowerCase\(\)\}\. Copy a new link for each person\.\{freeInviteNote\(linkRole\)\}/);
  const src = read('../src/home/ShareModal.jsx');
  assert.match(src, /const freeNote = freeInviteNote\(role\);/);
  assert.match(src, /const inviteLinkText = explicitLinkText \+ freeNote;/);
  assert.match(src, /Link copied\. \$\{inviteLinkText\}/);
  assert.match(src, />\{inviteLinkText\}<\/div>/);
});
