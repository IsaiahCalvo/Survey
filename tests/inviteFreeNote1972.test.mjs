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

test('#1972: the helper adds the Free note only for those same roles', () => {
  const src = read('../src/home/ShareModal.jsx');
  assert.match(src, /const FREE_DOWNGRADED_ROLES = new Set\(\['editor', 'owner'\]\);/);
  assert.match(src, /const freeNote = FREE_DOWNGRADED_ROLES\.has\(role\.toLowerCase\(\)\)\s*\? ' Free recipients enter as viewer until they upgrade\.'\s*: '';/);
  const note = (role) => (new Set(['editor', 'owner']).has(role.toLowerCase()) ? ' Free recipients enter as viewer until they upgrade.' : '');
  assert.equal(note('Commenter'), '');
  assert.equal(note('Viewer'), '');
  assert.notEqual(note('Editor'), '');
});
