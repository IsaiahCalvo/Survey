// Production deploys failed from 2026-12-07 05:19Z on "verify_jwt drift for
// send-email: local=true remote=false": live had the gateway check off while
// config.toml left it at the default. send-email does its own caller check, so
// config.toml now says so, and the function must keep that check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFunctionJwtConfig } from '../scripts/release-integrity.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('config.toml turns the gateway check off for send-email, matching live', () => {
  assert.equal(parseFunctionJwtConfig(read('supabase/config.toml'), ['send-email']).get('send-email'), false);
});

test('send-email still refuses callers without the service key or a signed-in user', () => {
  const src = read('supabase/functions/send-email/index.ts');
  assert.match(src, /if \(!authHeader\) return null;/);
  assert.match(src, /if \(token === anonKey\) return null;/);
  assert.match(src, /supabase\.auth\.getUser\(token\)/);
  assert.match(src, /isGuestUser\(user\)/);
});
