// Walk invite email says when an unopened invite ends (invites retest,
// Dec 8). The end date comes from the database record, never from the
// caller, and an opened invite (null end) prints none.
import { test } from 'node:test';
import { equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { authorizeUserSend, walkthruMailData } from '../supabase/functions/send-email/policy.js';
import { SUITE_TEMPLATES } from '../supabase/functions/send-email/suiteTemplates.ts';

const INVITE = '11111111-1111-4111-8111-111111111111';

function deps(expiresAt) {
  return {
    findInviteRowForRecipient: async () => null,
    findActiveCollaboratorForRecipient: async () => null,
    findWalkthruInviteForMail: async (id) => (id === INVITE
      ? { email: 'x@example.com', walkthroughId: 'wt-1', walkthroughName: 'Collier NYC', role: 'viewer', expiresAt }
      : null),
    claimSendBudget: async () => 'allowed',
  };
}

test('an unopened walk invite email carries the database end date', async () => {
  const out = await authorizeUserSend({
    template: 'walkthru-invite',
    to: 'x@example.com',
    data: { inviteId: INVITE, expiresAt: '2030-01-01T00:00:00Z' },
  }, deps('2026-12-15T09:00:00Z'));
  equal(out.ok, true);
  equal(out.mailData.expiresAt, '2026-12-15T09:00:00Z');
  const html = SUITE_TEMPLATES['walkthru-invite'](out.mailData);
  ok(html.includes('This invite expires on Dec 15, 2026.'));
});

test('an opened invite, or a caller-sent date, prints no end date', async () => {
  const out = await authorizeUserSend({
    template: 'walkthru-invite',
    to: 'x@example.com',
    data: { inviteId: INVITE, expiresAt: '2030-01-01T00:00:00Z' },
  }, deps(null));
  equal(out.ok, true);
  equal('expiresAt' in out.mailData, false);
  const html = SUITE_TEMPLATES['walkthru-invite'](out.mailData);
  ok(!html.includes('expires on'));
  equal('expiresAt' in walkthruMailData('walkthru-invite', { walkthroughId: 'w', role: 'viewer' }), false);
});

test('the mail function hands back expires_at, null once opened, for managers only', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261208170000_walkthru_walk_invite_mail_end_date.sql', import.meta.url), 'utf8');
  ok(sql.includes('role text, expires_at timestamptz)'));
  ok(sql.includes('case when s.accepted_at is null then s.expires_at end'));
  ok(sql.includes('walkthru_private.current_user_can_manage_walkthrough(w.id)'));
  ok(sql.includes('grant execute on function walkthru.walkthrough_invite_mail(uuid) to authenticated;'));
  ok(sql.includes('revoke all on function walkthru.walkthrough_invite_mail(uuid) from public, anon;'));
});
