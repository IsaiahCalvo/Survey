// A copied invite link uses the same site as the invite email.
import test from 'node:test';
import { equal } from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { CANONICAL_ORIGIN } from '../supabase/functions/send-invite-email/handler.js';

const SERVICES = ['src/services/documentInviteService.js', 'src/services/shareEmailService.js'];
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

// The origin rule as written in one service, run against a given page origin.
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

test('both invite services hold the same origin rule', () => {
  equal(originRule(SERVICES[0]).body, originRule(SERVICES[1]).body);
});

for (const file of SERVICES) {
  const rule = originRule(file);

  test(`${file}: the copied link and the email name the same site`, () => {
    equal(rule.canonical, CANONICAL_ORIGIN);
  });

  test(`${file}: every channel copies the same address the email uses`, () => {
    const channels = [
      'null', 'capacitor://localhost', 'https://localhost', 'https://evil.example', '', undefined,
      'https://surveytool.app', 'https://surveytool-nightly.vercel.app', 'http://localhost:5173',
    ];
    for (const origin of channels) {
      equal(rule.pick(origin), CANONICAL_ORIGIN, String(origin));
    }
  });

  test(`${file}: no invite path falls back to survey.app any more`, () => {
    equal(/https:\/\/survey\.app/.test(read(file)), false);
  });
}

test('send-invite-email keeps the app field, so a Plot invite stays a Plot invite', () => {
  const src = read('supabase/functions/send-invite-email/index.ts');
  const schema = src.slice(src.indexOf('parseBody({'), src.indexOf('}, raw ?? {})'));
  equal(/\bapp: s\.string\(/.test(schema), true);
});
