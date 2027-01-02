import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('agent code input keeps 8 upper-case letters and numbers', async () => {
  const src = read('src/home/AgentLinkPage.jsx');
  const body = src.match(/export function normalizeAgentCode\(value\) \{([\s\S]*?)\n\}/)[1];
  const normalizeAgentCode = new Function('value', body);
  assert.equal(normalizeAgentCode('abcd-2345'), 'ABCD2345');
  assert.equal(normalizeAgentCode(' ab cd 23 45 67 '), 'ABCD2345');
  assert.equal(normalizeAgentCode(null), '');
});

test('migration keeps agent secrets private', () => {
  const sql = read('supabase/migrations/20261020200000_agent_links.sql');
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public\.agent_links from public, anon, authenticated/);
  const grant = sql.match(/grant select \(([^)]*)\)\s+on public\.agent_links to authenticated/);
  assert.ok(grant, 'column-limited select grant');
  for (const secret of ['device_code_hash', 'token_hash', 'user_code']) {
    assert.ok(!grant[1].includes(secret), `${secret} is not readable by users`);
  }
  assert.match(sql, /code_expires_at > now\(\)/);
  assert.match(sql, /user_id = auth\.uid\(\)/);
});

test('agent-auth stores only hashes and is wired to deploy', () => {
  const fn = read('supabase/functions/agent-auth/index.ts');
  assert.match(fn, /device_code_hash: await sha256\(deviceCode\)/);
  assert.match(fn, /token_hash: await sha256\(token\)/);
  assert.ok(!/device_code: deviceCode,\s*\n\s*user_code: userCode,\s*\n\s*device_code_hash/.test(fn));
  assert.match(read('supabase/config.toml'), /\[functions\.agent-auth\]\nverify_jwt = false/);
  assert.match(read('.github/workflows/deploy-production.yml'), /\n\s+agent-auth\n/);
  assert.match(read('src/main.jsx'), /\/agent-link/);
  assert.match(read('public/auth.md'), /functions\/v1\/agent-auth/);
  assert.match(read('supabase/functions/agent-auth/index.ts'), /agent-link\?user_code=/);
});

test('refresh keys: hashed, one use, cleared on remove', () => {
  const fn = read('supabase/functions/agent-auth/index.ts');
  assert.match(fn, /refresh_token_hash: await sha256\(refresh\)/);
  assert.match(fn, /\.eq\('refresh_token_hash', oldHash\)\s*\n\s*\.select\('id'\)/, 'swap only if the old key is still current');
  assert.match(fn, /REFRESH_TTL_SECONDS = 30 \* 24 \* 3600/);
  const sql = read('supabase/migrations/20261020220000_agent_link_refresh.sql');
  assert.match(sql, /refresh_token_hash = null/);
  assert.ok(!/grant select[^;]*refresh_token_hash/.test(sql), 'users never read refresh hashes');
});

test('agent-auth start caps pending codes per caller address, storing only a hash', () => {
  const fn = read('supabase/functions/agent-auth/index.ts');
  assert.match(fn, /includes\('agent_link_ip_limit'\)\) return rateLimitResponse\(corsHeaders, 60, 'slow_down'\)/);
  assert.match(fn, /client_ip_hash: ipHash/);
  assert.doesNotMatch(fn, /client_ip:/);
  const sql = read('supabase/migrations/20261021190100_agent_link_ip_limit.sql');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS client_ip_hash text/);
  // Count and insert are serialized per address, so parallel calls cannot all pass.
  assert.match(sql, /pg_advisory_xact_lock\(hashtextextended\('agent_links_ip:' \|\| NEW\.client_ip_hash/);
  assert.match(sql, /BEFORE INSERT ON public\.agent_links/);
});

test('approval shows the requested apps and submits that same list', () => {
  const page = read('src/home/AgentLinkPage.jsx');
  assert.match(page, /rpc\('preview_agent_link'/);
  assert.match(page, /request\.requested_apps\.map\(\(app\) => AGENT_APP_LABELS\[app\]\)/);
  assert.match(page, /p_allowed_apps: request\.requested_apps/);
  assert.match(page, /request\.requested_write &&/);
  const sql = read('supabase/migrations/20261204030000_agent_link_app_audience.sql');
  assert.match(sql, /allowed_apps text\[\] not null default array\['survey', 'walkthru', 'plot'\]/);
  assert.match(sql, /AND requested_apps = p_allowed_apps/);
  assert.match(sql, /link\.last_used_at, link\.allowed_apps/);
});

test('connected agent rows say what each may do and where, and Remove asks first', () => {
  const page = read('src/components/SettingsConnected.jsx');
  assert.match(page, /\(agent\.allowed_apps \|\| \[\]\)\.map\(\(app\) => AGENT_APP_LABELS\[app\]\)/);
  assert.match(page, /agent\.scopes\?\.includes\('write'\) \? 'Can read and change' : 'Can only read'/);
  assert.match(page, /onClick=\{\(\) => remove\(agent\)\}>Remove</);
  assert.match(page, /if \(!\(await ask\([^]*?await supabase\.rpc\('revoke_agent_link', \{ p_id: agent\.id \}\)/);
});

test('work by an agent that was let in by a code shows that agent\'s name, not "Removed agent"', () => {
  const page = readFileSync(new URL('../src/home/AgentLinkPage.jsx', import.meta.url), 'utf8');
  const exchange = readFileSync(new URL('../supabase/functions/_shared/surveyDeviceToken.ts', import.meta.url), 'utf8');
  assert.match(exchange, /const clientId = `sat:\$\{link\.id\}`/);
  assert.match(page, /links\.find\(\(l\) => `sat:\$\{l\.id\}` === clientId\)\?\.agent_name/);
});
