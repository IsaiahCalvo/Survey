// Tester #1915: Connect Microsoft sent the Survey email as login_hint, and a
// Survey email that is not the person's Microsoft sign-in left Microsoft's
// page stuck on it. The connect link sends no hint now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMsgraphAuthorizeUrl, msgraphAuthConfigFromEnv } from '../supabase/functions/_shared/sheetSync/msgraphAuth.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'supabase/functions/_shared/sheetSync/service.js'), 'utf8');

test('#1915: Connect Microsoft does not pass the Survey email as a hint', () => {
  const connect = src.slice(src.indexOf('async function connectMicrosoft'), src.indexOf('async function connectMicrosoft') + 1200);
  assert.match(connect, /return \{ url: buildMsgraphAuthorizeUrl\(ms, state\) \};/);
  assert.doesNotMatch(connect, /loginHint: ctx\.user\.email/);
});

test('#1915: with no hint the link has no login_hint, so Microsoft asks or picks the signed-in account', () => {
  const config = msgraphAuthConfigFromEnv((name) => ({ MS_GRAPH_CLIENT_SECRET: 'shh', MS_GRAPH_REDIRECT_URI: 'https://x.supabase.co/functions/v1/sheet-sync/oauth/msgraph/callback' })[name]);
  const url = new URL(buildMsgraphAuthorizeUrl(config, 'st'));
  assert.equal(url.searchParams.get('login_hint'), null);
  assert.equal(url.searchParams.get('prompt'), null);
});
