// Survey #2363: a used invite link says "already accepted" only to the
// account that used it; anyone else gets wrong_account.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(
  new URL('../supabase/migrations/20261208070000_used_invite_link_checks_caller.sql', import.meta.url),
  'utf8',
);

for (const kind of ['document', 'project', 'template']) {
  test(`kal31_accept_${kind}_invite checks the caller before already_accepted`, () => {
    const start = sql.indexOf(`FUNCTION public.kal31_accept_${kind}_invite(`);
    assert.ok(start >= 0, `${kind} function is redefined`);
    const end = sql.indexOf('$function$\n\n;', start);
    const fn = sql.slice(start, end);
    const callerCheck = fn.indexOf('v_invite.accepted_by IS DISTINCT FROM auth.uid()');
    const wrong = fn.indexOf("status := 'wrong_account'");
    const already = fn.indexOf("status := 'already_accepted'");
    assert.ok(callerCheck > 0, 'compares accepted_by with the caller');
    assert.ok(wrong > callerCheck && wrong < already, 'answers wrong_account before already_accepted');
    assert.match(fn, /accepted_at IS NOT NULL AND \(\s*public\.is_guest_session\(\)/, 'a guest is never the one who used it');
  });
}
