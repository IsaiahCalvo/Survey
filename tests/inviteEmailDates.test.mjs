// Invite emails print an invite's end date in words ("Dec 15, 2026"), the way
// the apps show it, never the raw timestamp the row stores
// ("2026-12-15T13:59:01.992+00:00", invites retest Dec 8, S1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emailDate } from '../supabase/functions/_shared/emailLayout.ts';
import { SUITE_TEMPLATES } from '../supabase/functions/send-email/suiteTemplates.ts';

const RAW = '2026-12-15T13:59:01.992+00:00';

test('emailDate writes the date the way the apps do', () => {
  assert.equal(emailDate(RAW), 'Dec 15, 2026');
  assert.equal(emailDate('2026-12-15T23:30:00Z'), 'Dec 15, 2026');
  assert.equal(emailDate(''), null);
  assert.equal(emailDate(null), null);
  assert.equal(emailDate('not a date'), null);
});

test('the Plot invite email says the date in words', () => {
  const html = SUITE_TEMPLATES['plot-invite']({ projectName: 'Job', inviteUrl: 'https://surveytool.app/invite/t?app=plot', expiresAt: RAW });
  assert.match(html, /This invite expires on Dec 15, 2026\./);
  assert.doesNotMatch(html, /T13:59/);
});

test("Survey's invite and Company emails use emailDate, never the raw value", () => {
  const src = readFileSync(new URL('../supabase/functions/send-email/index.ts', import.meta.url), 'utf8');
  assert.match(src, /This invite expires on \$\{emailDate\(data\.expiresAt\)\}/);
  assert.match(src, /The invite ends on \$\{emailDate\(data\.expiresAt\)\}/);
  assert.doesNotMatch(src, /expires on \$\{data\.expiresAt/);
  assert.doesNotMatch(src, /String\(data\.expiresAt\)\.slice\(0, 10\)/);
});

test('the Walkthru Company invite email says the date in words, never the raw date (#2433)', () => {
  const html = SUITE_TEMPLATES['walkthru-company-invite']({ companyName: 'Kal Voe', inviteUrl: 'https://walkthru.tools/invites/t', expiresAt: '2026-12-17T00:00:00Z' });
  assert.match(html, /The invite ends on Dec 17, 2026\./);
  assert.doesNotMatch(html, /2026-12-17/);
  const src = readFileSync(new URL('../supabase/functions/send-email/suiteTemplates.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /String\(data\.expiresAt\)\.slice\(0, 10\)/);
});
