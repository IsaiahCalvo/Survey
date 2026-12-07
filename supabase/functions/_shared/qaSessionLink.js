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

function equalSecret(actual, expected) {
  const received = encoder.encode(actual);
  const configured = encoder.encode(expected);
  if (received.length !== configured.length) return false;

  let difference = 0;
  for (let i = 0; i < configured.length; i += 1) {
    difference |= received[i] ^ configured[i];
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

  if (!secret || secret.trim().length < 32 || !allowedEmails.size || !generateLink) {
    return json(503, { error: 'not_configured' });
  }

  const bearer = request.headers.get('Authorization')?.match(/^Bearer ([^\s,]+)$/i)?.[1];
  if (!bearer || !equalSecret(bearer, secret)) {
    return json(401, { error: 'unauthorized' });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!allowedEmails.has(email)) {
    return json(403, { error: 'email_not_allowed' });
  }

  const redirectTo = parseRedirect(body.redirectTo);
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
