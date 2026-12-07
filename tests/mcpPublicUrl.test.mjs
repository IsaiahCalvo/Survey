import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mcpMetadataUrl, mcpPublicUrl, SITE_MCP_URL, SUITE_MCP_URL } from '../supabase/functions/_shared/mcpPublicUrl.js';

const FN = 'https://cvamwtpsuvxvjdnotbeg.supabase.co/functions/v1/survey-mcp';

test('a request through the site rewrite is answered with the site address', () => {
  assert.equal(mcpPublicUrl(`${FN}?via=site`, FN), SITE_MCP_URL);
  assert.equal(mcpPublicUrl(`${FN}/.well-known/oauth-protected-resource?via=site`, FN), SITE_MCP_URL);
  assert.equal(mcpPublicUrl('https://surveytool.app/mcp', FN), SITE_MCP_URL);
  assert.equal(mcpMetadataUrl(SITE_MCP_URL), 'https://surveytool.app/.well-known/oauth-protected-resource/mcp');
});

test('the Kal Voe rewrite and origin keep their own resource URL', () => {
  assert.equal(mcpPublicUrl(`${FN}?via=suite`, FN), SUITE_MCP_URL);
  assert.equal(mcpPublicUrl('https://survey.kalvoe.com/mcp', FN), SUITE_MCP_URL);
  assert.equal(mcpMetadataUrl(SUITE_MCP_URL), 'https://survey.kalvoe.com/.well-known/oauth-protected-resource/mcp');
});

test('the old function address keeps its own address', () => {
  assert.equal(mcpPublicUrl(FN, FN), FN);
  assert.equal(mcpPublicUrl(`${FN}?via=other`, FN), FN);
  assert.equal(mcpMetadataUrl(FN), `${FN}/.well-known/oauth-protected-resource`);
});

test('vercel.json sends /mcp and its metadata paths to the function, before the app catch-all', () => {
  const { rewrites } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const at = (source) => rewrites.findIndex((r) => r.source === source);
  const catchAll = rewrites.findIndex((r) => r.destination === '/index.html');
  for (const [source, dest] of [
    ['/mcp', `${FN}?via=site`],
    ['/mcp/.well-known/oauth-protected-resource', `${FN}/.well-known/oauth-protected-resource?via=site`],
    ['/.well-known/oauth-protected-resource/mcp', `${FN}/.well-known/oauth-protected-resource?via=site`],
  ]) {
    const i = at(source);
    assert.ok(i >= 0, `${source} rewrite missing`);
    assert.equal(rewrites[i].destination, dest);
    assert.ok(i < catchAll, `${source} must come before the app catch-all`);
  }
});

test('survey-mcp names the address each request came through', () => {
  const src = readFileSync(new URL('../supabase/functions/survey-mcp/index.ts', import.meta.url), 'utf8');
  assert.match(src, /const publicUrl = mcpPublicUrl\(req\.url, functionUrl\(\)\)/);
  assert.match(src, /resource: publicUrl,/);
  assert.doesNotMatch(src, /return unauthorized\(\)/);
});
