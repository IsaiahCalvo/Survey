// Agent sign-in by emailed link (KAL-928). Agents sign in to the suite apps
// as their own test account, with no password stored anywhere: this function
// makes a one-time sign-in link and mails it to the agents' AgentMail inbox,
// which only agents read. The link never appears in the response, so calling
// the function gives nothing to anyone who cannot read that inbox.

import { parseBody, s } from '../inputSchema.js';

export const AGENT_TEST_EMAIL = 'kalvoe-claude@agentmail.to';

// Apps whose /auth/callback signs in with ?token_hash=…&type=magiclink.
export const AGENT_SIGN_IN_APPS = {
  walkthru: 'https://walkthru.kalvoe.com',
};

// The whole function, not per caller: it only ever mails one inbox. Each new
// link replaces the account's last one, so one a minute keeps two agents from
// cancelling each other's link while it is still in the mail.
export const AGENT_SIGN_IN_PER_MINUTE = 1;

const bodySchema = {
  app: s.string({ max: 32, optional: true }),
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function json(status, body, headers = {}) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders, ...headers, 'Cache-Control': 'no-store' },
  });
}

export function agentSignInUrl(app, hashedToken) {
  const origin = AGENT_SIGN_IN_APPS[app];
  const url = new URL('/auth/callback', origin);
  url.searchParams.set('token_hash', hashedToken);
  url.searchParams.set('type', 'magiclink');
  url.searchParams.set('next', '/');
  return url.toString();
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function agentSignInEmail(app, link) {
  const name = app.charAt(0).toUpperCase() + app.slice(1);
  return {
    subject: `${name} sign-in link for the agent test account`,
    htmlContent:
      `<p>Open this link once to sign in to ${escapeHtml(name)} as ${escapeHtml(AGENT_TEST_EMAIL)}. ` +
      `It works one time, stops working after an hour, and stops working as soon as a newer link is sent.</p>` +
      `<p><a href="${escapeHtml(link)}">Sign in to ${escapeHtml(name)}</a></p>` +
      `<p>${escapeHtml(link)}</p>`,
  };
}

/**
 * @param {Request} request
 * @param {{
 *   generateLink?: (email: string) => Promise<{
 *     data?: { properties?: { hashed_token?: string } | null } | null,
 *     error?: unknown
 *   }>,
 *   sendMail?: (message: { to: string, subject: string, htmlContent: string }) => Promise<boolean>,
 *   rateLimit?: () => Promise<number>,
 * }} deps
 */
export async function handleAgentSignInLink(request, { generateLink, sendMail, rateLimit }) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== 'GET' && request.method !== 'POST') {
    return json(405, { error: 'method_not_allowed' }, { Allow: 'GET, POST, OPTIONS' });
  }
  if (!generateLink || !sendMail || !rateLimit) {
    return json(503, { error: 'not_configured' });
  }

  // The app comes from ?app=…, or from a POST body {"app": "…"}. Nothing
  // else is read: the address is always the agent inbox.
  let app = new URL(request.url).searchParams.get('app') ?? '';
  if (!app && request.method === 'POST') {
    let raw = {};
    try {
      raw = await request.json();
    } catch {
      raw = {};
    }
    const parsed = parseBody(bodySchema, raw && typeof raw === 'object' ? raw : {});
    if (!parsed.ok) return json(400, { error: 'invalid_body' });
    app = parsed.value.app ?? '';
  }
  app = app.trim().toLowerCase();
  if (!Object.hasOwn(AGENT_SIGN_IN_APPS, app)) {
    return json(400, { error: 'unknown_app', apps: Object.keys(AGENT_SIGN_IN_APPS) });
  }

  let retryAfter;
  try {
    retryAfter = await rateLimit();
  } catch {
    return json(503, { error: 'rate_limit_unavailable' });
  }
  if (retryAfter) {
    return json(429, { error: 'rate_limited' }, {
      'Retry-After': String(retryAfter),
      'Access-Control-Expose-Headers': 'Retry-After',
    });
  }

  let hashedToken;
  try {
    const { data, error } = await generateLink(AGENT_TEST_EMAIL);
    hashedToken = !error ? data?.properties?.hashed_token : undefined;
  } catch {
    // Auth errors may hold link data; only the generic error leaves.
  }
  if (!hashedToken) return json(502, { error: 'link_generation_failed' });

  const message = agentSignInEmail(app, agentSignInUrl(app, hashedToken));
  let sent = false;
  try {
    sent = await sendMail({ to: AGENT_TEST_EMAIL, ...message });
  } catch {
    sent = false;
  }
  if (!sent) return json(502, { error: 'email_failed' });

  return json(200, { sent: true, to: AGENT_TEST_EMAIL, app });
}
