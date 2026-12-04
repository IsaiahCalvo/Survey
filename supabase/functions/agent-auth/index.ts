import { callerIp, edgeRateLimit, rateLimitResponse } from '../_shared/requestRateLimit.js';
import { createClient } from 'npm:@supabase/supabase-js@2.110.8';
import { AGENT_APPS } from '../_shared/surveyDeviceToken.ts';
import { parseBody, s } from '../_shared/inputSchema.js';

const corsHeaders = {
  // INTENTIONAL: agents call this from anywhere and auth with their own
  // Bearer token, never cookies. See CLAUDE.md CORS invariant.
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TOKEN_TTL_SECONDS = 3600;
const REFRESH_TTL_SECONDS = 30 * 24 * 3600;
const POLL_INTERVAL_SECONDS = 5;

function randomCode(length: number) {
  // 32 letters divide 256 evenly, so every letter is equally likely.
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

function randomSecret(prefix: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// A fresh one-hour key and 30-day refresh key; only their hashes are stored.
async function newKeys() {
  const token = randomSecret('sat_');
  const refresh = randomSecret('srt_');
  return {
    row: {
      token_hash: await sha256(token),
      token_expires_at: new Date(Date.now() + TOKEN_TTL_SECONDS * 1000).toISOString(),
      refresh_token_hash: await sha256(refresh),
      refresh_expires_at: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000).toISOString(),
    },
    reply: (scopes: string[] | null) => ({
      access_token: token,
      token_type: 'Bearer',
      expires_in: TOKEN_TTL_SECONDS,
      refresh_token: refresh,
      scope: (scopes || []).join(' '),
    }),
  };
}

const BODY_SCHEMA = {
  action: s.string({ max: 40, optional: true }),
  scope: s.enum(['read', 'read write', 'write'], { optional: true }),
  apps: s.array(s.enum([...AGENT_APPS]), { max: AGENT_APPS.length, optional: true }),
  agent_name: s.string({ max: 400, optional: true }),
  device_code: s.string({ max: 200, optional: true }),
  refresh_token: s.string({ max: 200, optional: true }),
};

const siteUrl = () => (Deno.env.get('SITE_URL') || 'https://surveytool.app').replace(/\/$/, '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );

  const bearer = req.headers.get('Authorization')?.match(/^Bearer (sat_[0-9a-f]{64})$/i)?.[1];
  try {
    const ipRetry = await edgeRateLimit(admin, 'agent-auth-ip', callerIp(req), bearer ? 240 : 60);
    if (ipRetry) return rateLimitResponse(corsHeaders, ipRetry);
    if (bearer) {
      const retry = await edgeRateLimit(admin, 'agent-auth-token', bearer, 120);
      if (retry) return rateLimitResponse(corsHeaders, retry);
    }
  } catch {
    return json(503, { error: 'rate_limit_unavailable' });
  }

  let raw: unknown = {};
  try { raw = await req.json(); } catch { /* empty body */ }
  const parsed = parseBody(BODY_SCHEMA, raw ?? {});
  if (!parsed.ok) return json(400, { error: 'invalid_request', detail: parsed.error });
  const body = parsed.value;
  const action = String(body.action || '');

  if (action === 'start') {
    const requestedApps = (body.apps ?? ['survey']) as string[];
    if (!requestedApps.length || new Set(requestedApps).size !== requestedApps.length) {
      return json(400, { error: 'invalid_request', detail: 'Choose one or more distinct apps.' });
    }
    const agentName = String(body.agent_name || '').trim().slice(0, 80);
    if (!agentName) return json(400, { error: 'agent_name_required' });
    // Old unclaimed codes are useless; drop them so the table stays small.
    await admin.from('agent_links').delete()
      .eq('status', 'pending').lt('code_expires_at', new Date().toISOString());
    const ip = callerIp(req);
    const ipHash = await sha256(`agent-start:${ip}`);
    const deviceCode = randomSecret('sdc_');
    const userCode = randomCode(8);
    const { error } = await admin.from('agent_links').insert({
      agent_name: agentName,
      requested_apps: requestedApps,
      requested_write: body.scope === 'read write' || body.scope === 'write',
      user_code: userCode,
      device_code_hash: await sha256(deviceCode),
      client_ip_hash: ipHash,
    });
    // A trigger allows five unclaimed codes per address (agent_link_ip_limit
    // migration); it locks per address, so parallel calls cannot slip past.
    if (error?.message?.includes('agent_link_ip_limit')) return rateLimitResponse(corsHeaders, 60, 'slow_down');
    if (error) return json(500, { error: 'could_not_start' });
    return json(200, {
      device_code: deviceCode,
      user_code: userCode,
      verification_uri: `${siteUrl()}/agent-link`,
      verification_uri_complete: `${siteUrl()}/agent-link?user_code=${userCode}`,
      expires_in: 600,
      interval: POLL_INTERVAL_SECONDS,
    });
  }

  if (action === 'token') {
    const deviceCode = String(body.device_code || '');
    if (!deviceCode) return json(400, { error: 'device_code_required' });
    const { data: link } = await admin.from('agent_links')
      .select('id, status, token_hash, code_expires_at, scopes')
      .eq('device_code_hash', await sha256(deviceCode))
      .maybeSingle();
    if (!link || link.status === 'revoked') return json(400, { error: 'access_denied' });
    if (link.status === 'pending') {
      if (new Date(link.code_expires_at) < new Date()) return json(400, { error: 'expired_token' });
      return json(400, { error: 'authorization_pending' });
    }
    // A device code buys one token; asking again cannot mint a second.
    if (link.token_hash) return json(400, { error: 'access_denied' });
    const keys = await newKeys();
    const { data: issued, error } = await admin.from('agent_links')
      .update(keys.row)
      .eq('id', link.id).eq('status', 'approved').is('token_hash', null)
      .select('id');
    if (error || !issued?.length) return json(400, { error: 'access_denied' });
    return json(200, keys.reply(link.scopes));
  }

  if (action === 'refresh') {
    // Each refresh key works once: using it swaps both keys for new ones.
    const refreshToken = String(body.refresh_token || '');
    if (!/^srt_[0-9a-f]{64}$/.test(refreshToken)) return json(400, { error: 'invalid_grant' });
    const oldHash = await sha256(refreshToken);
    const { data: link } = await admin.from('agent_links')
      .select('id, status, scopes, refresh_expires_at')
      .eq('refresh_token_hash', oldHash)
      .maybeSingle();
    if (!link || link.status !== 'approved' || !link.refresh_expires_at
      || new Date(link.refresh_expires_at) < new Date()) {
      return json(400, { error: 'invalid_grant' });
    }
    const keys = await newKeys();
    const { data: swapped, error } = await admin.from('agent_links')
      .update(keys.row)
      .eq('id', link.id).eq('status', 'approved').eq('refresh_token_hash', oldHash)
      .select('id');
    if (error || !swapped?.length) return json(400, { error: 'invalid_grant' });
    return json(200, keys.reply(link.scopes));
  }

  if (action === 'whoami') {
    const match = (req.headers.get('Authorization') || '').match(/^Bearer\s+(sat_[0-9a-f]{64})$/);
    if (!match) return json(401, { error: 'invalid_token' });
    const hash = await sha256(match[1]);
    const { data: link } = await admin.from('agent_links')
      .select('user_id, agent_name, scopes, status, token_expires_at')
      .eq('token_hash', hash)
      .maybeSingle();
    if (!link || link.status !== 'approved' || !link.token_expires_at
      || new Date(link.token_expires_at) < new Date()) {
      return json(401, { error: 'invalid_token' });
    }
    await admin.from('agent_links').update({ last_used_at: new Date().toISOString() })
      .eq('token_hash', hash).eq('status', 'approved');
    return json(200, {
      user_id: link.user_id,
      agent_name: link.agent_name,
      scopes: link.scopes,
      expires_at: link.token_expires_at,
    });
  }

  return json(400, { error: 'unknown_action' });
});
