/* KAL-439 — send-email authorization policy (pure, dependency-injected,
 * node-testable like send-invite-email/handler.js).
 *
 * Closes the authenticated-open-relay hole: before this module existed, ANY
 * signed-in user could send an arbitrary {to, subject, template} through the
 * app's domain. The policy enforces, for user-JWT callers:
 *   1. a template allowlist (billing templates are service-role only);
 *   2. recipient binding — `to` must match a real invite/collaborator row the
 *      caller can see through their OWN RLS authority (owner-select policies
 *      on *_invites, owner-visible rows on *_collaborators). Free-form
 *      recipients are rejected;
 *   3. a per-user rate limit + the free-tier invite gate, both enforced
 *      atomically in the database via the claim_email_send RPC
 *      (20260817020000_kal439_email_send_guardrails.sql) so parallel edge
 *      instances cannot race past the cap.
 *
 * Service-role callers (stripe-webhook) are trusted infrastructure and are
 * not restricted here — their recipient/template are already server-derived.
 */

// Billing lifecycle emails: only our own backend (service-role key) may send.
export const SERVICE_ONLY_TEMPLATES = [
  'subscription-started',
  'trial-ending',
  'payment-failed',
  'subscription-canceled',
  'payment-succeeded',
];

// Sharing emails a signed-in user may trigger — every one recipient-bound.
export const USER_TEMPLATES = [
  'document-invite',
  'document-shared',
  'permission-changed',
  'access-removed',
  'company-invite',
  'plot-invite',
  // A Project shared from Walkthru: the same invite row as Survey's and
  // Plot's, so the same plan gate and the same link to the invite page.
  'walkthru-project-invite',
  // Walkthru's server sends these as the signed-in person. Walkthru has its
  // own plans, so they are not invite-class (no Survey Pro gate); the hourly
  // cap still applies.
  'walkthru-invite',
  'walkthru-company-invite',
];

// Invite-class templates additionally require a paid tier ("Free users cannot
// create invites" — KAL-31 locked spec, previously UI-only).
export const INVITE_TEMPLATES = ['document-invite', 'document-shared', 'company-invite', 'plot-invite', 'walkthru-project-invite'];

// Per-user sends per rolling hour (see claim_email_send). Generous enough for
// bulk team invites, far too small for a spam relay.
export const USER_HOURLY_SEND_LIMIT = 30;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lowercased, trimmed recipient — or null if it isn't a plausible email. */
export function normalizeRecipient(to) {
  if (typeof to !== 'string') return null;
  const email = to.trim().toLowerCase();
  if (!email || email.length > 320 || !EMAIL_RE.test(email)) return null;
  return email;
}

/** Escape LIKE/ILIKE wildcards so a recipient like "%@%" cannot be used to
 * pattern-match its way past the binding lookups. */
export function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, (m) => `\\${m}`);
}

/**
 * Choose the invite row that should represent this recipient for binding.
 * Candidate rows come from ALL invite tables — a FRESH (unrevoked, unaccepted,
 * unexpired) row always outranks stale ones regardless of table or age, so a
 * stale revoked document invite can never shadow a live project/template
 * invite and 403 a legitimate email. With no fresh row, the newest stale row
 * wins (it still binds document-shared / access-removed).
 *
 * @param {Array<{ revokedAt: string|null, acceptedAt: string|null, expiresAt: string|null, createdAt?: string|null }>} rows
 * @param {number} [nowMs]
 */
export function pickBindingInviteRow(rows, nowMs = Date.now()) {
  const candidates = (rows || []).filter(Boolean);
  if (!candidates.length) return null;
  const isFresh = (row) => !row.revokedAt
    && !row.acceptedAt
    && (!row.expiresAt || new Date(row.expiresAt).getTime() > nowMs);
  const newestFirst = [...candidates].sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
  );
  return newestFirst.find(isFresh) ?? newestFirst[0];
}

/**
 * Authorize a user-JWT send request. Service-role callers must NOT be routed
 * through this function.
 *
 * @param {{ template: string, to: string, data?: Record<string, unknown> }} request
 * @param {{
 *   findInviteRowForRecipient: (email: string) => Promise<{ revokedAt: string|null, acceptedAt: string|null, expiresAt: string|null }|null>,
 *   findActiveCollaboratorForRecipient: (email: string) => Promise<object|null>,
 *   findCompanyInviteForRecipient?: (email: string) => Promise<object|null>,
 *   findWalkthruInviteForMail?: (inviteId: string) => Promise<{ email: string, walkthroughId: string, walkthroughName: string, role: string, expiresAt?: string|null }|null>,
 *   findWalkthruCompanyInviteForMail?: (inviteId: string) => Promise<{ email: string, organizationName: string, role: string, token: string, expiresAt: string|null }|null>,
 *   claimSendBudget: (template: string, recipient: string, isInvite: boolean) => Promise<'allowed'|'rate_limited'|'invite_blocked_free_tier'|'error'>,
 *   now?: () => number,
 * }} deps
 * @returns {Promise<{ ok: true, recipient: string, mailData?: Record<string, unknown> } | { ok: false, status: number, error: string }>}
 */
export async function authorizeUserSend({ template, to, data = {} }, deps) {
  if (SERVICE_ONLY_TEMPLATES.includes(template)) {
    return { ok: false, status: 403, error: 'This template is not available to app callers' };
  }
  if (!USER_TEMPLATES.includes(template)) {
    return { ok: false, status: 403, error: `Template not allowed: ${template}` };
  }

  const recipient = normalizeRecipient(to);
  if (!recipient) {
    return { ok: false, status: 400, error: 'Invalid recipient' };
  }

  // ---- Recipient binding (caller-scoped RLS decides what is visible). ----
  const nowMs = typeof deps.now === 'function' ? deps.now() : Date.now();
  const invite = await deps.findInviteRowForRecipient(recipient);
  const inviteIsFresh = !!invite
    && !invite.revokedAt
    && !invite.acceptedAt
    && (!invite.expiresAt || new Date(invite.expiresAt).getTime() > nowMs);

  let bound = false;
  let mailData = null;
  if (template === 'company-invite') {
    // An open company workspace invite to this address that the caller can
    // see (owners and admins of that company only, by RLS).
    bound = typeof deps.findCompanyInviteForRecipient === 'function'
      && !!(await deps.findCompanyInviteForRecipient(recipient));
  } else if (template === 'document-invite' || template === 'plot-invite' || template === 'walkthru-project-invite') {
    // A pending (unrevoked, unaccepted, unexpired) invite must exist.
    bound = inviteIsFresh;
  } else if (template === 'document-shared') {
    // Sent when an existing account already holds the grant: accept either the
    // (possibly just-accepted) invite row or the active collaborator row.
    bound = (!!invite && !invite.revokedAt)
      || !!(await deps.findActiveCollaboratorForRecipient(recipient));
  } else if (template === 'permission-changed') {
    // A revoked invite is no tie: only a live collaborator or an unrevoked
    // invite (a pending person whose role changed) may get this email.
    bound = !!(await deps.findActiveCollaboratorForRecipient(recipient))
      || (!!invite && !invite.revokedAt);
  } else if (template === 'walkthru-invite' || template === 'walkthru-company-invite') {
    // Seeing a Walkthru invite row is not enough: the invited person can see
    // their own. The database hands back the invite only to someone who
    // manages it (the walk's manager, or a Company owner or admin), and the
    // email is built from that record, not from what the caller sent.
    const lookup = template === 'walkthru-invite'
      ? deps.findWalkthruInviteForMail
      : deps.findWalkthruCompanyInviteForMail;
    const inviteId = typeof data?.inviteId === 'string' && UUID_RE.test(data.inviteId)
      ? data.inviteId
      : null;
    const record = inviteId && typeof lookup === 'function' ? await lookup(inviteId) : null;
    if (record && normalizeRecipient(record.email) === recipient) {
      bound = true;
      mailData = walkthruMailData(template, record, data);
    }
  } else if (template === 'access-removed') {
    // The collaborator row is hard-deleted BEFORE this email goes out, so the
    // binding leans on the surviving invite rows (email invites persist after
    // acceptance/revocation). Link-only collaborators with no invite row fall
    // through to rejection — the notification is best-effort by design.
    bound = !!invite || !!(await deps.findActiveCollaboratorForRecipient(recipient));
  }
  if (!bound) {
    return {
      ok: false,
      status: 403,
      error: 'Recipient is not tied to an invite or share you manage',
    };
  }

  // ---- Tier gate + per-user rate limit (atomic, in the database). ----
  const budget = await deps.claimSendBudget(
    template,
    recipient,
    INVITE_TEMPLATES.includes(template),
  );
  if (budget === 'invite_blocked_free_tier') {
    return { ok: false, status: 403, error: 'Sharing invites require a Pro subscription' };
  }
  if (budget === 'rate_limited') {
    return { ok: false, status: 429, error: 'Too many emails sent — try again later' };
  }
  if (budget !== 'allowed') {
    return { ok: false, status: 503, error: 'Email delivery is temporarily unavailable' };
  }

  return mailData ? { ok: true, recipient, mailData } : { ok: true, recipient };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The Walkthru host the caller is on, if it is one of ours; else live. */
function walkthruOrigin(inviteUrl) {
  try {
    const origin = new URL(String(inviteUrl)).origin;
    return WALKTHRU_LINK_ORIGINS.has(origin) ? origin : WALKTHRU_ORIGIN;
  } catch {
    return WALKTHRU_ORIGIN;
  }
}

/**
 * A Walkthru invite email's contents from the invite record. Only the
 * inviter's display name and the host (one of Walkthru's own) come from the
 * caller.
 */
export function walkthruMailData(template, record, data = {}) {
  const inviterName = typeof data?.inviterName === 'string' ? data.inviterName : undefined;
  const origin = walkthruOrigin(data?.inviteUrl);
  if (template === 'walkthru-invite') {
    return {
      inviterName,
      walkthroughName: record.walkthroughName || 'a walk',
      role: record.role === 'editor' ? 'Editor' : 'Viewer',
      inviteUrl: `${origin}/walkthroughs/${encodeURIComponent(record.walkthroughId)}`,
      // Only an unopened invite ends; the database hands back null once opened.
      ...(record.expiresAt ? { expiresAt: record.expiresAt } : {}),
    };
  }
  return {
    inviterName,
    companyName: record.organizationName || 'a Company',
    role: record.role === 'admin' ? 'an admin' : 'a member',
    inviteUrl: `${origin}/invites/${encodeURIComponent(record.token)}`,
    expiresAt: record.expiresAt || null,
  };
}

/** Strip header-injection vectors from a caller-supplied subject line. */
export function sanitizeSubject(subject, fallback) {
  if (typeof subject !== 'string') return fallback;
  const clean = subject.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ').trim();
  if (!clean) return fallback;
  return clean.length > 300 ? clean.slice(0, 300) : clean;
}

// Sharing emails go out from no-reply@surveytool.app, so a signed-in caller
// must not choose their subject line or where their buttons point: that would
// make the app a phishing sender. User-template subjects are rebuilt here from
// the template, and every link is pinned to one of our own web origins.
export const APP_ORIGIN = 'https://survey.kalvoe.com';
const LINK_ORIGINS = new Set([
  APP_ORIGIN,
  'https://surveytool-nightly.vercel.app',
  'http://localhost:5173',
]);
// Walkthru's own emails point at Walkthru, never at Survey.
export const WALKTHRU_ORIGIN = 'https://walkthru.kalvoe.com';
const WALKTHRU_LINK_ORIGINS = new Set([
  WALKTHRU_ORIGIN,
  'https://walkthu-nightly.vercel.app',
  'http://localhost:3000',
]);

function subjectName(value, fallback) {
  const clean = typeof value === 'string'
    ? value.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim()
    : '';
  if (!clean) return fallback;
  return clean.length > 80 ? `${clean.slice(0, 79)}…` : clean;
}

/** Server-built subject for a user template (the caller's subject is ignored). */
export function userTemplateSubject(template, data = {}) {
  const doc = subjectName(data?.documentName, 'a document');
  switch (template) {
    case 'document-invite':
      return `${subjectName(data?.inviterName, 'A Survey user')} invited you to ${doc} on Survey`;
    case 'document-shared':
      return `${subjectName(data?.sharedByName, 'A Survey user')} shared ${doc} with you on Survey`;
    case 'permission-changed':
      return `Your access to ${doc} changed`;
    case 'access-removed':
      return `Your access to ${doc} was removed`;
    case 'company-invite':
      return `${subjectName(data?.inviterName, 'A Survey user')} invited you to join ${subjectName(data?.companyName, 'a company')} on Survey`;
    case 'walkthru-invite':
      return `${subjectName(data?.inviterName, 'Someone')} shared ${subjectName(data?.walkthroughName, 'a walk')} with you on Walkthru`;
    case 'walkthru-company-invite':
      return `${subjectName(data?.inviterName, 'Someone')} invited you to join ${subjectName(data?.companyName, 'a Company')} on Walkthru`;
    case 'walkthru-project-invite':
      return `${subjectName(data?.inviterName, 'Someone')} shared ${subjectName(data?.projectName, 'a project')} with you on Walkthru`;
    case 'plot-invite':
      return `${subjectName(data?.inviterName, 'Someone')} shared ${subjectName(data?.projectName, 'a Plot job')} with you on Plot`;
    default:
      return 'Notification from Survey';
  }
}

/** What was shared. The app names a project or a template inside
 * documentName ('the project "Harbor Tower"'); a document is its bare name.
 * Works on the plain and on the HTML-escaped form. */
export function sharedThing(documentName) {
  const named = /^the (project|template) (?:"|&quot;)(.*)(?:"|&quot;)$/.exec(String(documentName || ''));
  return named ? { word: named[1], name: named[2] } : { word: 'document', name: documentName || '' };
}

/** Keep a link on our own web origin. Any other origin (an attacker's site, or
 * file:// / capacitor:// from the desktop and phone apps) is moved onto
 * https://survey.kalvoe.com with the same query and hash. Unparseable → '#'. */
export function pinLinkToApp(value, template = '') {
  // A Project invite from Walkthru is accepted on Survey's invite page.
  const walkthru = String(template).startsWith('walkthru-') && template !== 'walkthru-project-invite';
  const origins = walkthru ? WALKTHRU_LINK_ORIGINS : LINK_ORIGINS;
  const home = walkthru ? WALKTHRU_ORIGIN : APP_ORIGIN;
  if (typeof value !== 'string' || !value.trim()) return '#';
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return '#';
  }
  if (template === 'plot-invite' && url.origin === 'https://plot.kalvoe.com') return url.href;
  if (origins.has(url.origin)) return url.href;
  const web = url.protocol === 'https:' || url.protocol === 'http:';
  const pathname = web ? url.pathname : '/';
  return `${home}${pathname}${url.search}${url.hash}`;
}
