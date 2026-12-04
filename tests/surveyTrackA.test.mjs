import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { exportMarkedUpPdf } from '../scripts/live-journey-export.mjs';
import { hasMcpJwtAudience, mcpAuthHeaders, mcpPublicUrl } from '../supabase/functions/_shared/mcpPublicUrl.js';

for (const route of ['legacy', 'annotated', 'options']) {
  test(`live journey exports the annotated PDF via ${route}`, async () => {
    const clicked = [];
    const page = {
      getByRole(role, { name }) {
        if (role === 'dialog') {
          assert.equal(name, 'Export PDF');
          return this;
        }
        return {
          first() { return this; },
          or() { return this; },
          async waitFor() {},
          async click() { clicked.push([role, name]); },
          async isVisible() {
            return role === 'button' ? route !== 'legacy' : route === 'annotated';
          },
        };
      },
    };
    await exportMarkedUpPdf(page);
    assert.deepEqual(clicked, {
      legacy: [['button', 'Export annotated PDF']],
      annotated: [['button', 'Share or export'], ['menuitem', 'Export annotated PDF']],
      options: [['button', 'Share or export'], ['menuitem', 'Export PDF…'], ['button', 'Export']],
    }[route]);
  });
}

test('MCP challenges use the canonical host and request write approval', () => {
  for (const host of ['survey.kalvoe.com', 'surveytool.app']) {
    const url = mcpPublicUrl(`https://${host}/mcp`, 'https://example.com/survey-mcp');
    const challenge = `Bearer resource_metadata="https://${host}/.well-known/oauth-protected-resource/mcp"`;
    assert.equal(mcpAuthHeaders(url)['WWW-Authenticate'], challenge);
    assert.equal(mcpAuthHeaders(url, true)['WWW-Authenticate'], `${challenge}, error="insufficient_scope", scope="write"`);
  }
});

test('agent management only lists active grants owned by the caller and revokes by caller and ID', () => {
  const list = readFileSync('supabase/migrations/20261204020000_agent_link_last_used.sql', 'utf8');
  const revoke = readFileSync('supabase/migrations/20261020220000_agent_link_refresh.sql', 'utf8');
  assert.match(list, /link\.user_id = auth\.uid\(\)/);
  assert.match(list, /link\.status = 'approved'/);
  assert.match(list, /link\.token_expires_at > now\(\)/);
  assert.match(list, /link\.refresh_expires_at > now\(\)/);
  assert.match(list, /select link\.id, link\.agent_name, link\.scopes, link\.created_at, link\.last_used_at/);
  assert.match(revoke, /token_hash = null, refresh_token_hash = null\s+where id = p_id and user_id = auth\.uid\(\)/);
});

test('MCP accepts its own and native Supabase audiences, and rejects unrelated audiences', () => {
  const resource = 'https://survey.kalvoe.com/mcp';
  const jwt = (aud) => `header.${Buffer.from(JSON.stringify({ aud })).toString('base64url')}.signature`;
  assert.equal(hasMcpJwtAudience(jwt('authenticated'), resource), true);
  assert.equal(hasMcpJwtAudience(jwt([resource]), resource), true);
  assert.equal(hasMcpJwtAudience(jwt('https://surveytool.app/mcp'), resource), false);
  assert.equal(hasMcpJwtAudience(jwt(undefined), resource), false);
  assert.equal(hasMcpJwtAudience('malformed', resource), false);
});

test('both agent endpoints authenticate in the function without a browser CAPTCHA', () => {
  const config = readFileSync('supabase/config.toml', 'utf8');
  for (const endpoint of ['agent-auth', 'survey-mcp']) {
    assert.match(config, new RegExp(`\\[functions\\.${endpoint}\\][^\\[]*verify_jwt = false`));
    const source = readFileSync(`supabase/functions/${endpoint}/index.ts`, 'utf8');
    assert.doesNotMatch(source, /turnstile|captcha/i);
  }
});

test('MCP write scope challenge runs before any tools dispatch', () => {
  const source = readFileSync('supabase/functions/survey-mcp/index.ts', 'utf8');
  const challenge = source.indexOf("error: 'insufficient_scope'");
  assert.ok(challenge > 0);
  assert.ok(source.indexOf('await handle(db, message', challenge) > challenge);
  assert.match(source, /message\?\.method === 'tools\/call' && writeToolNames\.has/);
  assert.match(source, /if \(access === 'read'\)\s+\{\s+return jsonResponse\(403/);
});
