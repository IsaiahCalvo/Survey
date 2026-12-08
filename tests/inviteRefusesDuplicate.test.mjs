// A second invite to someone with a live pending invite is refused, as in
// Walkthru and Plot ("already invited… Resend invite").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALREADY_INVITED_WORDS, hasPendingInvite } from '../src/services/pendingInviteCheck.js';

function fakeClient(rows, { error = null } = {}) {
  const calls = [];
  const q = {
    select(cols) { calls.push(['select', cols]); return q; },
    eq(c, v) { calls.push(['eq', c, v]); return q; },
    is(c, v) { calls.push(['is', c, v]); return q; },
    gt(c, v) { calls.push(['gt', c, v]); return q; },
    limit(n) { calls.push(['limit', n]); return Promise.resolve({ data: rows, error }); },
  };
  return { calls, from(table) { calls.push(['from', table]); return q; } };
}

test('a live pending invite to the same address counts', async () => {
  const client = fakeClient([{ id: 'i1' }]);
  const now = Date.parse('2026-12-08T00:00:00Z');
  assert.equal(await hasPendingInvite(client, { table: 'project_invites', column: 'project_id', id: 'p1', email: 'a@x.test', now }), true);
  assert.deepEqual(client.calls, [
    ['from', 'project_invites'], ['select', 'id'], ['eq', 'project_id', 'p1'], ['eq', 'target_email', 'a@x.test'],
    ['is', 'revoked_at', null], ['is', 'accepted_at', null], ['gt', 'expires_at', '2026-12-08T00:00:00.000Z'], ['limit', 1],
  ]);
});

test('no row, a failed read, a link invite or no item: not a duplicate', async () => {
  assert.equal(await hasPendingInvite(fakeClient([]), { table: 't', column: 'c', id: 'p', email: 'a@x.test' }), false);
  assert.equal(await hasPendingInvite(fakeClient(null, { error: { message: 'x' } }), { table: 't', column: 'c', id: 'p', email: 'a@x.test' }), false);
  assert.equal(await hasPendingInvite(fakeClient([{ id: 1 }]), { table: 't', column: 'c', id: 'p', email: null }), false);
  assert.equal(await hasPendingInvite(fakeClient([{ id: 1 }]), { table: 't', column: 'c', id: '', email: 'a@x.test' }), false);
});

test('project and template invites check before the insert, with Plot\'s words', () => {
  assert.match(ALREADY_INVITED_WORDS, /already invited\. Press Resend invite to email them again/);
  for (const [file, table] of [['projectInviteService.js', 'project_invites'], ['templateInviteService.js', 'template_invites']]) {
    const src = readFileSync(new URL(`../src/services/${file}`, import.meta.url), 'utf8');
    const check = src.indexOf(`hasPendingInvite(supabase, { table: '${table}'`);
    const insert = src.indexOf(`.from('${table}')\n`);
    assert.ok(check > 0, `${file} checks for a pending invite`);
    assert.ok(insert < 0 || check < src.indexOf('.insert(row)'), `${file} checks before inserting`);
  }
});

// Survey #2364: a Plot Editor invite to a free account keeps the Open Plot step.
test('the invite page keeps the Open Plot step when the role is capped (#2364)', () => {
  const src = readFileSync(new URL('../src/home/InviteAcceptPage.jsx', import.meta.url), 'utf8');
  const from = src.indexOf("case 'accepted':", src.indexOf('const description'));
  const accepted = src.slice(from, src.indexOf("case 'already_accepted':", from));
  const plot = accepted.indexOf("if (fromPlot && kindNoun === 'project')");
  const upgrade = accepted.indexOf('withUpgradeHint(');
  assert.ok(plot > 0 && plot < upgrade, 'the Plot branch comes before the upgrade-only words');
  assert.match(accepted, /result\.upgradeRequired\) return `You have Viewer access to this Plot job for now\. \$\{plotStep\}`/);
  assert.match(accepted, /Open Plot on your computer and sign in with/);
});
