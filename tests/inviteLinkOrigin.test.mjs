// A copied invite link uses the same site as the invite email.
import test from 'node:test';
import { equal } from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { CANONICAL_ORIGIN } from '../supabase/functions/send-invite-email/handler.js';

const SERVICES = ['src/services/documentInviteService.js', 'src/services/shareEmailService.js'];
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

// The origin rules as written in one service, run against a given page origin.
function originRule(file) {
  const src = read(file);
  const start = src.indexOf('const INVITE_LINK_ORIGIN');
  const end = src.indexOf('\n}\n', src.indexOf('function currentInviteLinkOrigin')) + 3;
  const body = src.slice(start, end);
  // eslint-disable-next-line no-new-func
  const make = new Function('window', `${body}\nreturn { origin: INVITE_LINK_ORIGIN, pick: currentInviteLinkOrigin };`);
  return {
    canonical: make(undefined).origin,
    pick: (origin) => make(origin === undefined ? undefined : { location: { origin } }).pick(),
    body,
  };
}

test('both invite services hold the same origin rules', () => {
  equal(originRule(SERVICES[0]).body, originRule(SERVICES[1]).body);
});

for (const file of SERVICES) {
  const rule = originRule(file);

  test(`${file}: the copied link and the email name the same site`, () => {
    equal(rule.canonical, CANONICAL_ORIGIN);
  });

  test(`${file}: desktop, phone and unknown hosts copy the public address`, () => {
    for (const origin of ['null', 'capacitor://localhost', 'https://localhost', 'https://evil.example', '', undefined]) {
      equal(rule.pick(origin), 'https://surveytool.app', String(origin));
    }
  });

  test(`${file}: Survey, Nightly and a dev server keep their own address`, () => {
    equal(rule.pick('https://surveytool.app'), 'https://surveytool.app');
    equal(rule.pick('https://surveytool-nightly.vercel.app'), 'https://surveytool-nightly.vercel.app');
    equal(rule.pick('http://localhost:5173'), 'http://localhost:5173');
  });

  test(`${file}: no invite path falls back to survey.app any more`, () => {
    equal(/https:\/\/survey\.app/.test(read(file)), false);
  });
}

test('revoking an invite to someone who already has access says they still do', () => {
  const src = read('src/home/AccessManagementModal.jsx');
  const revoke = src.slice(src.indexOf('const handleRevoke'), src.indexOf('const handleResend'));
  equal(/still has access\. Use Remove/.test(revoke), true);
});
