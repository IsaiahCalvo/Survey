/* GOAL-1 — send-invite-email: pure handler (dependency-injected, node-testable).
 *
 * Two-branch invite delivery, both branches SERVER-side so the response is
 * generic and never an account-existence oracle, and every emailed URL is
 * built from the canonical origin (never a dev/localhost origin):
 *   Branch A (no account yet): auth.admin.inviteUserByEmail → the proven
 *     Supabase auth mailer (owner-configured Brevo SMTP + installed branded
 *     "Invite" template) with redirectTo = canonical /invite/<token>.
 *   Branch B (account exists → GoTrue email_exists): after verifying the
 *     immediate document collaborator grant, call the deployed send-email
 *     function with a canonical direct-document URL and no invite token.
 *     Project/template invites, or document invites without a verified
 *     grant, keep the canonical acceptance URL.
 *
 * Authorization model: the caller's own JWT is used for the invite-row
 * lookup (anon-key client + caller Authorization header in index.ts), so
 * RLS owner-select policies decide visibility — exactly the same semantics
 * as the kal31 resend/revoke RPCs (co-owners included). A caller can only
 * make this function email the target of an invite row they legitimately
 * own; it is not an open relay. Tier gating remains UI-level (pre-existing,
 * see PLAN-GOAL1-invite-email.md follow-ups).
 *
 * All plan/security review: PLAN-GOAL1-invite-email.md +
 * PLAN-GOAL1-REVIEW-LOG.md (Codex APPROVED round 4).
 */

import { inviteMessage } from '../_shared/inviteMessage.js';
export const CANONICAL_ORIGIN = 'https://survey.kalvoe.com';

// Lookup order mirrors InviteAcceptPage.acceptAnyInvite (document is the
// common case). All three tables share the same column shape.
export const KIND_TABLES = [
  { kind: 'document', table: 'document_invites' },
  { kind: 'project', table: 'project_invites' },
  { kind: 'template', table: 'template_invites' },
];

export const CORS_HEADERS = {
  // ⚠️ INTENTIONAL — do NOT tighten to an origin allowlist (false positive if an
  // audit flags it). Same bundle ships to web + Electron prod (file:// → Origin:
  // null) + Capacitor iOS/Android; an allowlist CORS-breaks email/Excel/payments
  // on desktop+mobile, and Electron would then need Origin:null allowed — the very
  // hole tightening tries to close. Bearer-token auth (not cookies) ⇒ '*' is
  // non-exploitable. Why: CLAUDE.md "DO NOT BREAK" + HANDOFF-post-launch-hardening.md
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const COPY_MAX = 300;

function copyField(v, fallback) {
  if (typeof v !== 'string') return fallback;
  // Control chars stripped as header/subject-injection defense-in-depth —
  // these fields reach the email subject line, which send-email does not
  // HTML-escape (it isn't HTML).
  const s = v.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ').trim();
  if (!s) return fallback;
  return s.length > COPY_MAX ? s.slice(0, COPY_MAX) : s;
}

function json(status, body) {
  return { status, body };
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * @param {{ method: string, authHeader: string|null, body: any }} input
 * @param {{
 *   anonKey: string,
 *   getUserFromToken: (jwt: string) => Promise<object|null>,
 *   selectInviteRow: (table: string, token: string) => Promise<object|null>,
 *   selectActiveDocumentAccess: (documentId: string, email: string) => Promise<{role: string}|null>,
 *   claimInviteDelivery: (kind: string, token: string, claimId: string) => Promise<'claimed'|'busy'|'completed'|'error'>,
 *   completeInviteDelivery: (claimId: string) => Promise<boolean>,
 *   releaseInviteDelivery: (claimId: string) => Promise<boolean>,
 *   claimSendBudget?: (recipient: string) => Promise<'allowed'|'rate_limited'|'invite_blocked_free_tier'|'error'>,
 *   newClaimId?: () => string,
 *   inviteUserByEmail: (email: string, redirectTo: string) => Promise<{ error: object|null, outcome?: 'confirmed'|'definite-failure'|'uncertain' }>,
 *   sendFallbackEmail: (payload: { to: string, subject: string, template: string, data: object }) => Promise<boolean|{ outcome: 'confirmed'|'definite-failure'|'uncertain' }>,
 * }} deps
 * @returns {Promise<{ status: number, body: object|null }>}
 */
export async function handleSendInviteEmail(input, deps) {
  if (input.method === 'OPTIONS') return { status: 200, body: null };
  if (input.method !== 'POST') return json(405, { sent: false, error: 'Method not allowed' });

  // Caller auth: a real signed-in user, never the anonymous public key.
  const jwt = String(input.authHeader || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt || jwt === deps.anonKey) return json(401, { sent: false, error: 'Unauthorized' });
  const user = await deps.getUserFromToken(jwt);
  if (!user) return json(401, { sent: false, error: 'Unauthorized' });

  const companyInviteId = typeof input.body?.companyInviteId === 'string' ? input.body.companyInviteId.trim() : '';
  if (companyInviteId) return sendCompanyInviteEmail({ companyInviteId, body: input.body }, deps);

  const token = typeof input.body?.token === 'string' ? input.body.token.trim() : '';
  if (!token) return json(400, { sent: false, error: 'Missing token' });

  // Cosmetic copy only — recipient/role/URLs come from the invite row.
  // (Escaped downstream by send-email's escapeHtml; length-capped here.)
  const inviterName = copyField(input.body?.inviterName, 'A Survey user');
  const message = inviteMessage(input.body?.message);

  // Owner-scoped lookup: the row is only visible through the CALLER's RLS
  // authority (see index.ts), so "not found" uniformly covers unknown token
  // and not-your-invite.
  let found = null;
  for (const { kind, table } of KIND_TABLES) {
    const row = await deps.selectInviteRow(table, token);
    if (row) { found = { kind, row }; break; }
  }
  if (!found) return json(404, { sent: false, error: 'Invite not found' });

  const { kind, row } = found;
  const displayName = copyField(input.body?.displayName, `a ${kind}`);
  if (!row.target_email) return json(409, { sent: false, error: 'Invite is link-only' });
  if (row.revoked_at) return json(409, { sent: false, error: 'Invite was revoked' });
  if (row.accepted_at) return json(409, { sent: false, error: 'Invite already accepted' });
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    return json(409, { sent: false, error: 'Invite expired' });
  }

  // Claim this exact invite generation before touching either transport.
  // The database RPC is the concurrency authority across all edge instances;
  // an in-memory lock would not protect simultaneous cold starts. Delivery
  // identity is a dedicated UUID, never expires_at, so an expiry refresh or a
  // retry after a lost response cannot accidentally mint a second send.
  const claimId = typeof deps.newClaimId === 'function'
    ? deps.newClaimId()
    : crypto.randomUUID();
  let claimStatus = 'error';
  try {
    claimStatus = await deps.claimInviteDelivery(kind, row.token, claimId);
  } catch (claimError) {
    console.error('[send-invite-email] delivery claim failed:', claimError);
  }
  if (claimStatus === 'completed') return json(200, { sent: true });
  if (claimStatus === 'busy') {
    return json(202, { sent: false, retryable: true, error: 'Delivery in progress' });
  }
  if (claimStatus !== 'claimed') {
    return json(502, { sent: false, retryable: true, error: 'Send failed' });
  }

  const releaseFailedClaim = async () => {
    try {
      await deps.releaseInviteDelivery(claimId);
    } catch (releaseError) {
      // A stranded claim fails closed. It is never automatically taken over:
      // after transport outcome is uncertain, silence is safer than a duplicate.
      console.error('[send-invite-email] delivery claim release failed:', releaseError);
    }
    return json(502, { sent: false, retryable: true, error: 'Send failed' });
  };
  const retainUncertainClaim = (transport) => {
    // The request crossed the transport boundary, but no authoritative
    // delivery result came back. Never release this generation: a retry could
    // duplicate an email the provider already accepted. Only the owner's
    // explicit Resend action may rotate to a new generation.
    console.error(`[send-invite-email] ${transport} delivery outcome is uncertain; retaining claim`);
    return json(502, { sent: false, retryable: false, error: 'Delivery outcome unknown' });
  };
  const completeConfirmedDelivery = async (body = { sent: true }) => {
    try {
      const completed = await deps.completeInviteDelivery(claimId);
      if (!completed) {
        // The transport has confirmed delivery, so the honest response is
        // still sent:true. Keep the claim (do not release) to fail closed
        // against a duplicate. An owner can explicitly request a new delivery
        // generation when another copy is genuinely needed.
        console.error('[send-invite-email] confirmed send could not be marked completed');
      }
    } catch (completeError) {
      console.error('[send-invite-email] confirmed send completion failed:', completeError);
    }
    return json(200, body);
  };

  // Canonical, server-built — the only allowlisted origin; never client input.
  const inviteUrl = `${CANONICAL_ORIGIN}/invite/${encodeURIComponent(row.token)}`;

  // A Project invite sent from Plot or Walkthru. The person accepts on
  // Survey's invite page (?app= tells that page to point them back to the app
  // they were asked into) and the email says that app, not Survey. It always goes through send-email with the caller's own token,
  // which binds the recipient to this open invite and charges the plan gate
  // and hourly cap, so nothing is charged here; the auth mailer's Invite
  // email would say Survey.
  const app = input.body?.app;
  if (kind === 'project' && (app === 'plot' || app === 'walkthru')) {
    const suiteResult = await deps.sendFallbackEmail({
      to: row.target_email,
      subject: `${inviterName} shared ${displayName} with you on ${app === 'plot' ? 'Plot' : 'Walkthru'}`,
      template: app === 'plot' ? 'plot-invite' : 'walkthru-project-invite',
      data: {
        projectName: displayName,
        inviterName,
        role: capitalize(row.intended_role || row.role || 'viewer'),
        inviteUrl: `${inviteUrl}?app=${app}`,
        expiresAt: row.expires_at ? String(row.expires_at).slice(0, 10) : null,
        ...(message ? { message } : null),
      },
    });
    const suiteOutcome = typeof suiteResult === 'object'
      ? suiteResult?.outcome
      : (suiteResult ? 'confirmed' : 'definite-failure');
    if (suiteOutcome === 'uncertain') return retainUncertainClaim('fallback');
    if (suiteOutcome !== 'confirmed') {
      if (typeof suiteResult === 'object' && suiteResult?.status === 403) {
        try { await deps.releaseInviteDelivery(claimId); } catch (releaseError) {
          console.error('[send-invite-email] delivery claim release failed:', releaseError);
        }
        return json(403, { sent: false, retryable: false, error: 'Sharing invites require a Pro subscription' });
      }
      return releaseFailedClaim();
    }
    return completeConfirmedDelivery({ sent: true, app });
  }

  // The auth mailer sends with the service role, so it skips send-email's
  // plan gate and per-person hourly cap. Charge the same budget here, or a
  // free account could mint invite rows and mail any address without limit
  // (and spend the project-wide auth email quota everyone's sign-in links use).
  // An invite with a personal message never uses the auth mailer: it goes
  // straight to send-email with the caller's token, which charges the plan
  // gate and the hourly cap itself, so charging here too would count it twice.
  if (!message && typeof deps.claimSendBudget === 'function') {
    let budget = 'error';
    try {
      budget = await deps.claimSendBudget(row.target_email);
    } catch (budgetError) {
      console.error('[send-invite-email] send budget check failed:', budgetError);
    }
    if (budget !== 'allowed') {
      try {
        await deps.releaseInviteDelivery(claimId);
      } catch (releaseError) {
        console.error('[send-invite-email] delivery claim release failed:', releaseError);
      }
      if (budget === 'invite_blocked_free_tier') {
        return json(403, { sent: false, retryable: false, error: 'Sharing invites require a Pro subscription' });
      }
      if (budget === 'rate_limited') {
        return json(429, { sent: false, retryable: true, error: 'Too many emails sent — try again later' });
      }
      return json(502, { sent: false, retryable: true, error: 'Send failed' });
    }
  }

  // Branch A — no existing account: GoTrue sends the installed Invite
  // template via the auth mailer. Admin calls RETURN {data,error}; they
  // don't throw.
  // The auth mailer's Invite template has no room for the inviter's own
  // words, so an invite with a message goes through the app's own invite
  // email (the same one used past the auth mailer's hourly cap); the person
  // signs up from the accept page.
  let error = null;
  if (!message) {
    const inviteResult = await deps.inviteUserByEmail(row.target_email, inviteUrl);
    error = inviteResult.error;
    if (!error) return completeConfirmedDelivery();
    if (inviteResult.outcome === 'uncertain') {
      return retainUncertainClaim('auth mailer');
    }
  }

  const isExisting = Boolean(error) && (error.code === 'email_exists'
    || (error.status === 422 && /already.*registered|email_exists/i.test(error.message || '')));
  // Bulk-invite resilience: past the auth mailer's hourly cap GoTrue 429s.
  // Fall through to the Resend transport so the invitee still gets a real
  // email with the accept link (they sign up from the accept page — the
  // pre-GOAL-1 flow for every new user), instead of a silent drop.
  const isRateLimited = Boolean(error) && (error.code === 'over_email_send_rate_limit' || error.status === 429);
  if (error && !isExisting && !isRateLimited) {
    console.error('[send-invite-email] inviteUserByEmail failed:', error.code || error.status || error.message);
    return releaseFailedClaim();
  }

  // Existing document accounts are granted access by documentInviteService
  // before this function is called. Verify that active grant through the
  // caller's owner-scoped RLS client before choosing a token-free direct link.
  // If lookup/grant failed, keep the still-valid acceptance link.
  let activeDocumentAccess = null;
  if (
    (isExisting || message)
    && kind === 'document'
    && row.document_id
    && typeof deps.selectActiveDocumentAccess === 'function'
  ) {
    activeDocumentAccess = await deps.selectActiveDocumentAccess(
      row.document_id,
      row.target_email,
    );
  }

  const roleLabel = capitalize(row.intended_role || row.role || 'viewer');
  const effectiveRole = capitalize(activeDocumentAccess?.role || 'viewer');
  const directRoleLabel = effectiveRole === 'Viewer' && roleLabel !== 'Viewer'
    ? `Viewer (${roleLabel} activates after upgrade)`
    : effectiveRole;
  const directDocumentUrl = `${CANONICAL_ORIGIN}/?docId=${encodeURIComponent(row.document_id || '')}`;
  const subject = activeDocumentAccess
    ? `${inviterName} shared ${displayName} with you on Survey`
    : `${inviterName} invited you to ${displayName} on Survey`;
  const fallbackResult = await deps.sendFallbackEmail({
    to: row.target_email,
    subject,
    template: activeDocumentAccess ? 'document-shared' : 'document-invite',
    data: activeDocumentAccess
      ? {
          documentName: displayName,
          sharedByName: inviterName,
          role: directRoleLabel,
          documentUrl: directDocumentUrl,
          appUrl: CANONICAL_ORIGIN,
          ...(message ? { message } : null),
        }
      : {
          documentName: displayName,
          inviterName,
          role: roleLabel,
          inviteUrl,
          expiresAt: row.expires_at || null,
          ...(message ? { message } : null),
        },
  });
  const fallbackOutcome = typeof fallbackResult === 'object'
    ? fallbackResult?.outcome
    : (fallbackResult ? 'confirmed' : 'definite-failure');
  if (fallbackOutcome === 'uncertain') {
    return retainUncertainClaim('fallback');
  }
  if (fallbackOutcome !== 'confirmed') {
    console.error('[send-invite-email] fallback send failed');
    return releaseFailedClaim();
  }
  return completeConfirmedDelivery();
}

// Where a company invite email sends people. The company workspace is a beta
// on Survey Nightly, so an invite made there links back there; anything else
// goes to the live app.
export const COMPANY_INVITE_ORIGINS = [CANONICAL_ORIGIN, 'https://survey.kalvoe.com', 'https://surveytool-nightly.vercel.app'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function companyInviteUrl(appOrigin) {
  const origin = COMPANY_INVITE_ORIGINS.includes(appOrigin) ? appOrigin : CANONICAL_ORIGIN;
  return `${origin}/?settings=company`;
}

function roleWord(role) {
  return role === 'admin' ? 'an admin' : 'a member';
}

/* Company workspace invite (Enterprise, flag 'company-admin'). The invite
 * row (organization_invites) is matched by email, so the person joins from
 * Settings, Company once signed in with that address; the email just tells
 * them it is waiting. claim_company_invite_email checks the caller is an
 * owner or admin of the company, the invite is open, and it was not emailed
 * in the last 10 minutes, and hands back the server's own copy of the email,
 * role and company name, so nothing in the email comes from the browser
 * except the inviter's display name. send-email binds the recipient to the
 * open invite again and charges the caller's send budget (Pro or a paid
 * company seat, like every invite email). */
async function sendCompanyInviteEmail({ companyInviteId, body }, deps) {
  if (!UUID_RE.test(companyInviteId)) return json(400, { sent: false, error: 'Missing invite' });
  if (typeof deps.claimCompanyInviteEmail !== 'function') return json(502, { sent: false, retryable: true, error: 'Send failed' });

  let claim = null;
  try {
    claim = await deps.claimCompanyInviteEmail(companyInviteId);
  } catch (claimError) {
    console.error('[send-invite-email] company invite claim failed:', claimError);
    return json(502, { sent: false, retryable: true, error: 'Send failed' });
  }
  if (!claim || !claim.email) {
    // Not theirs, closed, or emailed a moment ago: the same answer for all.
    return json(409, { sent: false, retryable: false, error: 'Invite not open for email' });
  }

  const inviterName = copyField(body?.inviterName, 'A Survey user');
  const companyName = copyField(claim.company_name, 'a company');
  const release = async () => {
    try { await deps.releaseCompanyInviteEmail?.(companyInviteId); } catch (e) {
      console.error('[send-invite-email] company invite release failed:', e);
    }
  };

  let result;
  try {
    result = await deps.sendFallbackEmail({
      to: claim.email,
      subject: `${inviterName} invited you to join ${companyName} on Survey`,
      template: 'company-invite',
      data: {
        companyName,
        inviterName,
        role: roleWord(claim.role),
        inviteUrl: companyInviteUrl(body?.appOrigin),
        expiresAt: claim.expires_at || null,
      },
    });
  } catch {
    result = { outcome: 'uncertain' };
  }
  const outcome = typeof result === 'object' ? result?.outcome : (result ? 'confirmed' : 'definite-failure');
  if (outcome === 'confirmed') return json(200, { sent: true });
  if (outcome === 'uncertain') {
    // Keep the claim: the provider may have taken it. A resend works after 10 minutes.
    return json(502, { sent: false, retryable: false, error: 'Delivery outcome unknown' });
  }
  if (typeof result === 'object' && result?.status === 403) {
    await release();
    return json(403, { sent: false, retryable: false, error: 'Invite emails need Pro or a paid company plan' });
  }
  await release();
  return json(502, { sent: false, retryable: true, error: 'Send failed' });
}
