/* Walkthru and Plot invite emails through Survey's one sender.
 *
 * - send-invite-email: a project invite sent from Plot (body.app 'plot')
 *   never uses the auth mailer, links to the invite page with ?app=plot,
 *   uses the plot-invite template, and a 403 from send-email (Free plan)
 *   says so and frees the delivery claim.
 * - send-email: the plot-invite template is a recipient-bound invite
 *   template; the walkthru-* templates are service-only; each app's own
 *   name is the From name and the email's wordmark.
 */
import test from 'node:test';
import { equal, ok, deepStrictEqual } from 'node:assert/strict';

import { handleSendInviteEmail, CANONICAL_ORIGIN } from '../supabase/functions/send-invite-email/handler.js';
import {
  authorizeUserSend,
  userTemplateSubject,
  USER_TEMPLATES,
  INVITE_TEMPLATES,
  SERVICE_ONLY_TEMPLATES,
} from '../supabase/functions/send-email/policy.js';

const FUTURE = new Date(Date.now() + 86400000).toISOString();

function makeDeps(overrides = {}) {
  const calls = { invite: [], fallback: [], released: 0, completed: 0, budget: 0 };
  const deps = {
    anonKey: 'anon',
    getUserFromToken: async () => ({ id: 'u1', email: 'owner@example.com' }),
    selectInviteRow: async (table) => (table === 'project_invites'
      ? {
          token: 'ptok',
          target_email: 'friend@example.com',
          revoked_at: null,
          accepted_at: null,
          expires_at: FUTURE,
          role: 'editor',
          intended_role: 'editor',
          project_id: 'p1',
        }
      : null),
    inviteUserByEmail: async (...args) => {
      calls.invite.push(args);
      return { error: null };
    },
    sendFallbackEmail: async (payload) => {
      calls.fallback.push(payload);
      return { outcome: 'confirmed' };
    },
    claimSendBudget: async () => {
      calls.budget += 1;
      return 'allowed';
    },
    newClaimId: () => '00000000-0000-4000-8000-000000000009',
    claimInviteDelivery: async () => 'claimed',
    completeInviteDelivery: async () => {
      calls.completed += 1;
      return true;
    },
    releaseInviteDelivery: async () => {
      calls.released += 1;
      return true;
    },
    ...overrides,
  };
  return { deps, calls };
}

const post = (body) => ({ method: 'POST', authHeader: 'Bearer user-jwt', body });

test('a Plot project invite goes through plot-invite with a ?app=plot link, never the auth mailer', async () => {
  const { deps, calls } = makeDeps();
  const out = await handleSendInviteEmail(
    post({ token: 'ptok', app: 'plot', displayName: 'Lobby cameras', inviterName: 'Dana' }),
    deps,
  );
  equal(out.status, 200);
  deepStrictEqual(out.body, { sent: true });
  equal(calls.invite.length, 0);
  equal(calls.budget, 0, 'send-email charges the caller; nothing is charged twice');
  equal(calls.fallback.length, 1);
  const sent = calls.fallback[0];
  equal(sent.template, 'plot-invite');
  equal(sent.to, 'friend@example.com');
  equal(sent.data.inviteUrl, `${CANONICAL_ORIGIN}/invite/ptok?app=plot`);
  equal(sent.data.projectName, 'Lobby cameras');
  equal(sent.data.role, 'Editor');
  ok(/on Plot$/.test(sent.subject));
  equal(calls.completed, 1);
});

test('a Plot invite refused by the plan gate says so and frees the claim', async () => {
  const { deps, calls } = makeDeps({
    sendFallbackEmail: async () => ({ outcome: 'definite-failure', status: 403 }),
  });
  const out = await handleSendInviteEmail(post({ token: 'ptok', app: 'plot' }), deps);
  equal(out.status, 403);
  equal(out.body.retryable, false);
  equal(calls.released, 1);
});

test('app plot only changes project invites; a Survey project invite is unchanged', async () => {
  const { deps, calls } = makeDeps();
  const out = await handleSendInviteEmail(post({ token: 'ptok' }), deps);
  equal(out.status, 200);
  equal(calls.invite.length, 1, 'Survey still uses the auth mailer for a new person');
  equal(calls.invite[0][1], `${CANONICAL_ORIGIN}/invite/ptok`);
});

test('send-email policy: plot-invite is a bound invite template', async () => {
  ok(USER_TEMPLATES.includes('plot-invite'));
  ok(INVITE_TEMPLATES.includes('plot-invite'));
  equal(
    userTemplateSubject('plot-invite', { inviterName: 'Dana', projectName: 'Lobby' }),
    'Dana shared Lobby with you on Plot',
  );
});

test('send-email policy: walkthru-* are bound to a live Walkthru invite, no Survey Pro gate', async () => {
  for (const template of ['walkthru-invite', 'walkthru-company-invite']) {
    ok(USER_TEMPLATES.includes(template));
    ok(!INVITE_TEMPLATES.includes(template), `${template} carries no Survey plan gate`);
    ok(!SERVICE_ONLY_TEMPLATES.includes(template));
  }
  const budgets = [];
  const baseDeps = {
    findInviteRowForRecipient: async () => null,
    findActiveCollaboratorForRecipient: async () => null,
    claimSendBudget: async (template, recipient, isInvite) => {
      budgets.push([template, isInvite]);
      return 'allowed';
    },
  };
  const unbound = await authorizeUserSend({ template: 'walkthru-invite', to: 'x@example.com' }, {
    ...baseDeps,
    findWalkthruInviteForRecipient: async () => null,
  });
  equal(unbound.ok, false);
  equal(unbound.status, 403);
  const bound = await authorizeUserSend({ template: 'walkthru-invite', to: 'X@Example.com' }, {
    ...baseDeps,
    findWalkthruInviteForRecipient: async (email) => (email === 'x@example.com' ? { id: 's1' } : null),
  });
  equal(bound.ok, true);
  equal(bound.recipient, 'x@example.com');
  const company = await authorizeUserSend({ template: 'walkthru-company-invite', to: 'y@example.com' }, {
    ...baseDeps,
    findWalkthruCompanyInviteForRecipient: async () => ({ id: 'c1' }),
  });
  equal(company.ok, true);
  deepStrictEqual(budgets, [['walkthru-invite', false], ['walkthru-company-invite', false]]);
  equal(
    userTemplateSubject('walkthru-invite', { inviterName: 'Dana', walkthroughName: 'Collier NYC' }),
    'Dana shared Collier NYC with you on Walkthru',
  );
});

test('send-email policy: Walkthru buttons stay on Walkthru, Survey buttons on Survey', async () => {
  const { pinLinkToApp } = await import('../supabase/functions/send-email/policy.js');
  equal(pinLinkToApp('https://walkthru.tools/walkthroughs/w1', 'walkthru-invite'), 'https://walkthru.tools/walkthroughs/w1');
  equal(pinLinkToApp('https://walkthu-nightly.vercel.app/invites/t', 'walkthru-company-invite'), 'https://walkthu-nightly.vercel.app/invites/t');
  equal(pinLinkToApp('https://evil.example/walkthroughs/w1', 'walkthru-invite'), 'https://walkthru.tools/walkthroughs/w1');
  equal(pinLinkToApp('https://walkthru.tools/x', 'document-invite'), 'https://surveytool.app/x');
  equal(pinLinkToApp('https://walkthru.tools/x'), 'https://surveytool.app/x');
});

test('suite templates wear each app\'s own name and From name', async () => {
  const { SUITE_TEMPLATES, senderNameFor } = await import(
    new URL('../supabase/functions/send-email/suiteTemplates.ts', import.meta.url).href
  );
  equal(senderNameFor('walkthru-invite'), 'Walkthru');
  equal(senderNameFor('walkthru-company-invite'), 'Walkthru');
  equal(senderNameFor('plot-invite'), 'Plot');
  equal(senderNameFor('document-invite'), 'Survey');

  const walk = SUITE_TEMPLATES['walkthru-invite']({
    inviterName: 'Dana',
    walkthroughName: 'Collier NYC',
    role: 'Editor',
    inviteUrl: 'https://walkthru.tools/walkthroughs/w1',
  });
  ok(walk.includes('WALKTHRU'));
  ok(!walk.includes('SURVEY'));
  ok(walk.includes('view and edit'));
  ok(walk.includes('https://walkthru.tools/walkthroughs/w1'));

  const viewOnly = SUITE_TEMPLATES['walkthru-invite']({ role: 'Viewer', inviteUrl: 'https://walkthru.tools/x' });
  ok(!viewOnly.includes('view and edit'));

  const company = SUITE_TEMPLATES['walkthru-company-invite']({
    companyName: 'Kal Voe',
    inviteUrl: 'https://walkthru.tools/invites/t',
    expiresAt: '2026-12-17T00:00:00Z',
  });
  ok(company.includes('Kal Voe'));
  ok(company.includes('2026-12-17'));

  const plot = SUITE_TEMPLATES['plot-invite']({
    inviterName: 'Dana',
    projectName: 'Lobby',
    role: 'Viewer',
    inviteUrl: 'https://surveytool.app/invite/t?app=plot',
  });
  ok(plot.includes('PLOT'));
  ok(plot.includes('sign in to Plot'));
});
