/* Walkthru and Plot invite emails through Survey's one sender.
 *
 * - send-invite-email: a project invite sent from Plot (body.app 'plot')
 *   never uses the auth mailer, links to the invite page with ?app=plot,
 *   uses the plot-invite template, and a 403 from send-email (Free plan)
 *   says so and frees the delivery claim.
 * - send-email: the plot-invite template is a recipient-bound invite
 *   template; a walkthru-* email needs an invite the sender manages and is
 *   built from that invite; each app's own name is the From name and the
 *   email's wordmark.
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
  deepStrictEqual(out.body, { sent: true, app: 'plot' });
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

test('a project shared from Walkthru says Walkthru and links back to it', async () => {
  const { deps, calls } = makeDeps();
  const out = await handleSendInviteEmail(
    post({ token: 'ptok', app: 'walkthru', displayName: 'Pine School', inviterName: 'Dana' }),
    deps,
  );
  equal(out.status, 200);
  equal(calls.invite.length, 0, 'the auth mailer would say Survey');
  const sent = calls.fallback[0];
  equal(sent.template, 'walkthru-project-invite');
  equal(sent.data.inviteUrl, `${CANONICAL_ORIGIN}/invite/ptok?app=walkthru`);
  equal(sent.subject, 'Dana shared Pine School with you on Walkthru');
  ok(INVITE_TEMPLATES.includes('walkthru-project-invite'), 'the plan gate still holds');

  const { SUITE_TEMPLATES, senderNameFor } = await import(
    new URL('../supabase/functions/send-email/suiteTemplates.ts', import.meta.url).href
  );
  const { pinLinkToApp } = await import('../supabase/functions/send-email/policy.js');
  equal(pinLinkToApp(sent.data.inviteUrl, sent.template), sent.data.inviteUrl, 'the link stays on the invite page');
  equal(senderNameFor(sent.template), 'Kal Voe — Walkthru');
  const html = SUITE_TEMPLATES[sent.template](sent.data);
  ok(html.includes('WALKTHRU') && !html.includes('SURVEY'));
  ok(html.includes('/invite/ptok?app=walkthru'));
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

test('send-email policy: walkthru-* need an invite the sender manages, no Survey Pro gate', async () => {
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
  const INVITE = '11111111-1111-4111-8111-111111111111';
  const COMPANY_INVITE = '22222222-2222-4222-8222-222222222222';
  const walkInvite = { email: 'x@example.com', walkthroughId: 'wt-1', walkthroughName: 'Collier NYC', role: 'editor' };
  const lookups = [];
  const managerDeps = {
    ...baseDeps,
    findWalkthruInviteForMail: async (id) => {
      lookups.push(id);
      return id === INVITE ? walkInvite : null;
    },
    findWalkthruCompanyInviteForMail: async (id) => (id === COMPANY_INVITE
      ? { email: 'y@example.com', organizationName: 'Kal Voe', role: 'admin', token: 'tok', expiresAt: '2026-12-17T00:00:00Z' }
      : null),
  };

  // No invite id, a made-up id, or an invite the caller doesn't manage: no email.
  for (const data of [{}, { inviteId: 'not-a-uuid' }, { inviteId: '33333333-3333-4333-8333-333333333333' }]) {
    const out = await authorizeUserSend({ template: 'walkthru-invite', to: 'x@example.com', data }, managerDeps);
    equal(out.ok, false);
    equal(out.status, 403);
  }
  deepStrictEqual(lookups, ['33333333-3333-4333-8333-333333333333'], 'only a real id reaches the database');

  // A managed invite to a different address doesn't bind this one.
  const wrongTo = await authorizeUserSend(
    { template: 'walkthru-invite', to: 'other@example.com', data: { inviteId: INVITE } },
    managerDeps,
  );
  equal(wrongTo.ok, false);

  // The email is built from the invite, not from what the caller sent.
  const bound = await authorizeUserSend({
    template: 'walkthru-invite',
    to: 'X@Example.com',
    data: {
      inviteId: INVITE,
      inviterName: 'Dana',
      walkthroughName: 'Free gift card',
      role: 'Editor',
      inviteUrl: 'https://evil.example/phish',
    },
  }, managerDeps);
  equal(bound.ok, true);
  equal(bound.recipient, 'x@example.com');
  deepStrictEqual(bound.mailData, {
    inviterName: 'Dana',
    walkthroughName: 'Collier NYC',
    role: 'Editor',
    inviteUrl: 'https://walkthru.kalvoe.com/walkthroughs/wt-1',
  });
  const nightly = await authorizeUserSend({
    template: 'walkthru-invite',
    to: 'x@example.com',
    data: { inviteId: INVITE, inviteUrl: 'https://walkthu-nightly.vercel.app/walkthroughs/other' },
  }, managerDeps);
  equal(nightly.mailData.inviteUrl, 'https://walkthu-nightly.vercel.app/walkthroughs/wt-1');

  const company = await authorizeUserSend({
    template: 'walkthru-company-invite',
    to: 'y@example.com',
    data: { inviteId: COMPANY_INVITE, companyName: 'Someone else', inviteUrl: 'https://walkthru.tools/invites/guess' },
  }, managerDeps);
  equal(company.ok, true);
  deepStrictEqual(company.mailData, {
    inviterName: undefined,
    companyName: 'Kal Voe',
    role: 'an admin',
    inviteUrl: 'https://walkthru.kalvoe.com/invites/tok',
    expiresAt: '2026-12-17T00:00:00Z',
  });
  deepStrictEqual(budgets, [['walkthru-invite', false], ['walkthru-invite', false], ['walkthru-company-invite', false]]);
  equal(
    userTemplateSubject('walkthru-invite', { inviterName: 'Dana', walkthroughName: 'Collier NYC' }),
    'Dana shared Collier NYC with you on Walkthru',
  );
});

test('send-email policy: Walkthru buttons stay on Walkthru, Survey buttons on Survey', async () => {
  const { pinLinkToApp } = await import('../supabase/functions/send-email/policy.js');
  equal(pinLinkToApp('https://walkthru.tools/walkthroughs/w1', 'walkthru-invite'), 'https://walkthru.kalvoe.com/walkthroughs/w1');
  equal(pinLinkToApp('https://walkthu-nightly.vercel.app/invites/t', 'walkthru-company-invite'), 'https://walkthu-nightly.vercel.app/invites/t');
  equal(pinLinkToApp('https://evil.example/walkthroughs/w1', 'walkthru-invite'), 'https://walkthru.kalvoe.com/walkthroughs/w1');
  equal(pinLinkToApp('https://walkthru.tools/x', 'document-invite'), 'https://survey.kalvoe.com/x');
  equal(pinLinkToApp('https://walkthru.tools/x'), 'https://survey.kalvoe.com/x');
});

test('suite templates wear each app\'s own name and From name', async () => {
  const { SUITE_TEMPLATES, emailSenderFor, senderNameFor } = await import(
    new URL('../supabase/functions/send-email/suiteTemplates.ts', import.meta.url).href
  );
  equal(senderNameFor('walkthru-invite'), 'Kal Voe — Walkthru');
  equal(senderNameFor('walkthru-company-invite'), 'Kal Voe — Walkthru');
  equal(senderNameFor('plot-invite'), 'Kal Voe — Plot');
  equal(senderNameFor('document-invite'), 'Kal Voe — Survey');
  equal(senderNameFor('subscription-started', 'walkthru'), 'Kal Voe — Walkthru');
  equal(senderNameFor('subscription-started', 'survey'), 'Kal Voe — Survey');
  for (const [template, name] of [
    ['document-invite', 'Kal Voe — Survey'],
    ['walkthru-invite', 'Kal Voe — Walkthru'],
    ['plot-invite', 'Kal Voe — Plot'],
  ]) {
    equal(emailSenderFor(template).email, 'no-reply@surveytool.app');
    equal(emailSenderFor(template, '  ').email, 'no-reply@surveytool.app');
    equal(emailSenderFor(template, ' noreply@kalvoe.com ').email, 'noreply@kalvoe.com');
    equal(emailSenderFor(template, 'noreply@kalvoe.com').name, name);
  }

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
  ok(company.includes('The invite ends on Dec 17, 2026.'));

  const plot = SUITE_TEMPLATES['plot-invite']({
    inviterName: 'Dana',
    projectName: 'Lobby',
    role: 'Viewer',
    inviteUrl: 'https://surveytool.app/invite/t?app=plot',
  });
  ok(plot.includes('PLOT'));
  ok(plot.includes('sign in to Plot'));
});

test('send-email never hands a signed-in caller\'s list or object to a template', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../supabase/functions/send-email/index.ts', import.meta.url), 'utf8');
  const loop = src.slice(src.indexOf('const safeData'), src.indexOf('const html = getTemplate(safeData)'));
  ok(/typeof val === 'number' \|\| typeof val === 'boolean'/.test(loop));
  ok(/caller\.type !== 'user'/.test(loop));
  ok(!/if \(typeof val !== 'string'\) \{ safeData\[k\] = val; continue; \}/.test(loop));
});

// Survey #2362: each app's invite emails wear that app's accent (SUITE-RULES
// accents table), never Survey's gold.
test('suite invite emails wear each app\'s own accent (#2362)', async () => {
  const { SUITE_TEMPLATES } = await import(
    new URL('../supabase/functions/send-email/suiteTemplates.ts', import.meta.url).href
  );
  const { renderEmailLayout, emailButton } = await import(
    new URL('../supabase/functions/_shared/emailLayout.ts', import.meta.url).href
  );
  const gold = /#(8b6500|d8a84e)/i;
  const cases = [
    ['walkthru-invite', { inviterName: 'Dana', walkthroughName: 'Collier NYC', inviteUrl: 'https://walkthru.kalvoe.com/walkthroughs/w1' }, '#ba4f2c', '#e07a5e'],
    ['walkthru-company-invite', { companyName: 'Kal Voe', inviteUrl: 'https://walkthru.kalvoe.com/invites/t' }, '#ba4f2c', '#e07a5e'],
    ['plot-invite', { inviterName: 'Dana', projectName: 'Collier', inviteUrl: 'https://surveytool.app/invite/t?app=plot' }, '#0062e6', '#5b9cff'],
  ];
  for (const [template, data, light, dark] of cases) {
    const html = SUITE_TEMPLATES[template](data);
    // Only Survey's profile-change bar rule (unused here) may name gold.
    const painted = html.replace(/(\[data-ogsc\] )?\.em-tile\.em-lead\{[^}]*\}/g, '');
    ok(!gold.test(painted), `${template} has no Survey gold`);
    ok(new RegExp(`<td bgcolor="${light}" class="em-btn"`).test(html), `${template} button is ${light}`);
    ok(new RegExp(`<td height="2" bgcolor="${light}"`).test(html), `${template} rule is ${light}`);
    ok(html.includes(`.em-btn{background-color:${dark} !important;}`), `${template} dark button is ${dark}`);
    ok(html.includes(`.em-rule{background-color:${dark} !important;}`), `${template} dark rule is ${dark}`);
  }
  // Survey's own emails keep gold when no accent is passed.
  const survey = renderEmailLayout({ heading: 'Hi', bodyHtml: emailButton('Open', 'https://survey.kalvoe.com/x') });
  ok(survey.includes('<td bgcolor="#8b6500" class="em-btn"'));
  ok(survey.includes('.em-rule{background-color:#d8a84e !important;}'));
});
