import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.110.8';
import { isGuestUser } from './guestSession.js';
import { computeContentSha256 } from './services/contentHash.js';

export const DEVICE_ACCESS_TOKEN = /^sat_[0-9a-f]{64}$/;
export const AGENT_APPS = ['survey', 'walkthru', 'plot'] as const;
export type AgentApp = typeof AGENT_APPS[number];

const encoder = new TextEncoder();
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const claimPart = (value: object) => base64url(encoder.encode(JSON.stringify(value)));

export async function exchangeSurveyDeviceToken(admin: SupabaseClient, token: string, secret: string, { requiredApp, now = Date.now() }: { requiredApp: AgentApp; now?: number }) {
  if (!DEVICE_ACCESS_TOKEN.test(token) || !secret) return null;
  const hash = await computeContentSha256(encoder.encode(token));
  const { data: link, error } = await admin.from('agent_links')
    .select('id, user_id, scopes, token_expires_at, allowed_apps').eq('token_hash', hash)
    .eq('status', 'approved').gt('token_expires_at', new Date(now).toISOString()).maybeSingle();
  if (error || !link?.id || !link.user_id || !Array.isArray(link.scopes) || !link.scopes.includes('read')) return null;
  const expiresAt = Date.parse(link.token_expires_at);
  if (!Number.isFinite(expiresAt) || Math.floor(expiresAt / 1000) <= Math.floor(now / 1000)) return null;
  const { data: account, error: accountError } = await admin.auth.admin.getUserById(link.user_id);
  if (accountError || !account?.user || isGuestUser(account.user)) return null;
  if (account.user.banned_until && Date.parse(account.user.banned_until) > now) return null;
  if (!Array.isArray(link.allowed_apps) || !link.allowed_apps.includes(requiredApp)) {
    return { error: 'invalid_audience', message: `This agent token is not approved for ${requiredApp}.` } as const;
  }
  const clientId = `sat:${link.id}`;
  const exp = Math.floor(Math.min(now + 120_000, expiresAt) / 1000);
  const payload = `${claimPart({ alg: 'HS256', typ: 'JWT' })}.${claimPart({
    sub: link.user_id, role: 'authenticated', aud: 'authenticated', client_id: clientId,
    email: account.user.email, app_audience: requiredApp, survey_device_token_hash: hash, iat: Math.floor(now / 1000), exp,
  })}`;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
  // RLS checks the live grant on each request.
  await admin.from('agent_links').update({ last_used_at: new Date(now).toISOString() })
    .eq('id', link.id).eq('token_hash', hash).eq('status', 'approved');
  return { jwt: `${payload}.${base64url(signature)}`, userId: link.user_id as string, clientId, scopes: link.scopes as string[], allowedApps: link.allowed_apps as AgentApp[], expiresIn: exp - Math.floor(now / 1000) };
}
