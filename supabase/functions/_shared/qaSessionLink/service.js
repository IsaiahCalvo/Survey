import { parseBody, s } from '../inputSchema.js';

const bodySchema = {
  email: s.string({ max: 320 }),
  redirectTo: s.string({ max: 2048 }),
};

const redirectHosts = new Set([
  'survey-nightly.kalvoe.com',
  'nightly.survey-7hm.pages.dev',
  'surveytool-nightly.vercel.app',
  'walkthru-nightly.kalvoe.com',
  'walkthu-nightly.vercel.app',
  'walkthru-nightly.pages.dev',
  'survey.kalvoe.com',
  'walkthru.kalvoe.com',
  'plot.kalvoe.com',
]);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const encoder = new TextEncoder();

async function equalSecret(actual, expected) {
  const [received, configured] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(actual)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  const receivedBytes = new Uint8Array(received);
  const configuredBytes = new Uint8Array(configured);

  let difference = 0;
  for (let i = 0; i < configuredBytes.length; i += 1) {
    difference |= receivedBytes[i] ^ configuredBytes[i];
  }
  return difference === 0;
}

function parseRedirect(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && redirectHosts.has(url.host)) {
      return url.href;
    }
  } catch {
    // Invalid URLs never reach the Auth API.
  }
  return null;
}

function json(status, body, headers = {}) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders, ...headers, 'Cache-Control': 'no-store' },
  });
}

/**
 * @param {Request} request
 * @param {{
 *   secret?: string,
 *   testEmails?: string,
 *   generateLink?: (email: string, redirectTo: string) => Promise<{
 *     data?: { properties?: { action_link?: string, hashed_token?: string } | null } | null,
 *     error?: unknown
 *   }>
 * }} config
 */
export async function handleQaSessionLink(request, { secret, testEmails, generateLink }) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return json(405, { error: 'method_not_allowed' }, { Allow: 'POST, OPTIONS' });
  }

  const allowedEmails = new Set((testEmails ?? '').split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => /^[^\s@*]+@[^\s@*]+$/.test(entry)));

  const configured = String(secret || '').trim();
  if (configured.length < 32 || !allowedEmails.size || !generateLink) {
    return json(503, { error: 'not_configured' });
  }

  const bearer = request.headers.get('Authorization')?.match(/^Bearer ([^\s,]+)$/i)?.[1];
  if (!bearer || !(await equalSecret(bearer, configured))) {
    return json(401, { error: 'unauthorized' });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  const parsed = parseBody(bodySchema, body);
  if (!parsed.ok) {
    return json(400, { error: 'invalid_body' });
  }

  const email = String(parsed.value.email).trim().toLowerCase();
  if (!allowedEmails.has(email)) {
    return json(403, { error: 'email_not_allowed' });
  }

  const redirectTo = parseRedirect(parsed.value.redirectTo);
  if (!redirectTo) {
    return json(400, { error: 'invalid_redirect' });
  }

  try {
    const { data, error } = await generateLink(email, redirectTo);
    const actionLink = data?.properties?.action_link;
    const hashedToken = data?.properties?.hashed_token;
    if (!error && actionLink && hashedToken) {
      return json(200, { actionLink, hashedToken, verificationType: 'magiclink', email, redirectTo });
    }
  } catch {
    // Auth errors may contain link data. Return only the generic error below.
  }
  return json(502, { error: 'link_generation_failed' });
}
