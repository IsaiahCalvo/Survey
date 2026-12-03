// A copied invite link uses the same site as the invite email.
import test from 'node:test';
import { equal } from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { inviteLinkOrigin, INVITE_LINK_ORIGIN } from '../src/utils/inviteLinkOrigin.js';
import { CANONICAL_ORIGIN } from '../supabase/functions/send-invite-email/handler.js';

test('the copied link and the email name the same site', () => {
  equal(INVITE_LINK_ORIGIN, CANONICAL_ORIGIN);
});

test('desktop, phone and unknown hosts copy the public address', () => {
  for (const origin of ['null', 'capacitor://localhost', 'https://localhost', 'https://evil.example', '', undefined]) {
    equal(inviteLinkOrigin(origin), 'https://surveytool.app', String(origin));
  }
});

test('Survey, Nightly and a dev server keep their own address', () => {
  equal(inviteLinkOrigin('https://surveytool.app'), 'https://surveytool.app');
  equal(inviteLinkOrigin('https://surveytool-nightly.vercel.app'), 'https://surveytool-nightly.vercel.app');
  equal(inviteLinkOrigin('http://localhost:5173'), 'http://localhost:5173');
});

test('no invite path falls back to survey.app any more', () => {
  for (const file of ['src/services/documentInviteService.js', 'src/services/shareEmailService.js']) {
    equal(/https:\/\/survey\.app/.test(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')), false, file);
  }
});

test('revoking an invite to someone who already has access says they still do', () => {
  const src = readFileSync(new URL('../src/home/AccessManagementModal.jsx', import.meta.url), 'utf8');
  const revoke = src.slice(src.indexOf('const handleRevoke'), src.indexOf('const handleResend'));
  equal(/still has access\. Use Remove/.test(revoke), true);
});
