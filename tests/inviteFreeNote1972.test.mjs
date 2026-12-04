// #1972 (Cursor sign-up walk): the invite helper said Free people join a
// Commenter link as Viewer, but the server keeps them Commenter. The server
// is the rule: only an Editor or Owner invite drops to Viewer on Free.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('#1972: the server drops only Editor and Owner invites to Viewer on Free', () => {
  const sql = read('../supabase/migrations/20261109200000_invite_accept_refuses_guest_sessions.sql');
  const rules = sql.match(/IF v_invite\.intended_role IN \([^)]*\) AND v_caller_tier = 'free' THEN\s*v_final_role := 'viewer';/g) || [];
  assert.equal(rules.length, 3, 'document, project and template invites');
  for (const rule of rules) assert.match(rule, /IN \('editor', 'owner'\)/);
});

test('#1972: the helper and copy confirmation explain what Free recipients get', () => {
  const src = read('../src/home/ShareModal.jsx');
  const roles = src.match(/const FREE_DOWNGRADED_ROLES = ([^;]+);/)[1];
  const expression = src.match(/const freeNote = ([^;]+);/)[1];
  const note = new Function('role', `const FREE_DOWNGRADED_ROLES = ${roles}; return ${expression};`);
  assert.equal(note('Commenter'), ' Free recipients can comment too.');
  assert.equal(note('Viewer'), '');
  for (const role of ['Editor', 'Owner']) {
    assert.equal(note(role), ' Free recipients enter as viewer until they upgrade.');
  }
  assert.match(src, /const inviteLinkText = explicitLinkText \+ freeNote;/);
  assert.match(src, /Link copied\. \$\{inviteLinkText\}/);
  assert.match(src, />\{inviteLinkText\}<\/div>/);
});
