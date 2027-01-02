// Settings, Notifications (user_metadata.email_off): the rule in
// supabase/functions/_shared/emailChoices.js, and the real
// notify-comment-mentions function run against a made-up database and mailer,
// to see that the people who turned an email off don't get it and that the
// person who mentioned or assigned them isn't told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { wantsEmail } from '../supabase/functions/_shared/emailChoices.js';
import { emailSettingsLink } from '../supabase/functions/_shared/commentMentions.js';

const ME = '11111111-1111-4111-8111-111111111111';
const ON = '22222222-2222-4222-8222-222222222222';
const OFF = '33333333-3333-4333-8333-333333333333';
const COMMENT = '44444444-4444-4444-8444-444444444444';
const ITEM = '55555555-5555-4555-8555-555555555555';

test('an email is on unless the account lists its kind in email_off', () => {
  assert.equal(wantsEmail({ user_metadata: { email_off: ['mentions'] } }, 'mentions'), false);
  assert.equal(wantsEmail({ user_metadata: { email_off: ['mentions'] } }, 'assigned'), true);
  assert.equal(wantsEmail({ user_metadata: { email_off: ['mentions', 'assigned'] } }, 'assigned'), false);
  assert.equal(wantsEmail({ raw_user_meta_data: { email_off: ['assigned'] } }, 'assigned'), false);
  for (const off of [undefined, null, [], 'mentions', { mentions: true }, true, 1, ['Mentions'], [['mentions']]]) {
    assert.equal(wantsEmail({ user_metadata: { email_off: off } }, 'mentions'), true, JSON.stringify(off));
  }
  for (const user of [null, undefined, {}, { user_metadata: null }]) assert.equal(wantsEmail(user, 'mentions'), true);
});

test('the email opens Settings on Notifications, on one of our own sites', () => {
  assert.equal(emailSettingsLink('https://surveytool-nightly.vercel.app'), 'https://surveytool-nightly.vercel.app/?settings=notifications');
  for (const origin of [undefined, 'null', 'https://evil.example']) {
    assert.equal(emailSettingsLink(origin), 'https://survey.kalvoe.com/?settings=notifications');
  }
});

// --- the function itself ---------------------------------------------------

const world = {};
/** A PostgREST-like query that ends in the row (or rows) the table answers. */
function table(name) {
  const call = { name, op: 'select', value: null };
  const answer = () => world.tables[name](call);
  const query = new Proxy({}, {
    get(_, key) {
      if (key === 'then') return (ok, no) => Promise.resolve(answer()).then(ok, no);
      if (key === 'maybeSingle') return () => Promise.resolve(answer());
      return (value) => {
        if (key === 'insert' || key === 'update') Object.assign(call, { op: key, value });
        return query;
      };
    },
  });
  return query;
}
globalThis.testSupabaseClient = {
  from: table,
  rpc: async (name, args) => { world.claims.push(args.p_recipient); return { data: world.allowed, error: null }; },
  auth: {
    getUser: async () => ({ data: { user: world.people[ME] }, error: null }),
    admin: {
      getUserById: async (id) => (world.readFails
        ? { data: { user: null }, error: { message: 'down' } }
        : { data: { user: world.people[id] || null }, error: null }),
    },
  },
};

async function loadFunction() {
  let handler;
  const hooks = registerHooks({
    resolve: (specifier, context, next) => (specifier.startsWith('npm:@supabase/supabase-js')
      ? { url: 'data:text/javascript,export const createClient = () => globalThis.testSupabaseClient;', shortCircuit: true }
      : next(specifier, context)),
  });
  globalThis.Deno = { env: { get: (name) => (name === 'BREVO_API_KEY' ? 'test' : 'http://local.test') }, serve: (fn) => { handler = fn; } };
  try {
    await import('../supabase/functions/notify-comment-mentions/index.ts');
  } finally {
    hooks.deregister();
  }
  return handler;
}
const handler = await loadFunction();

function reset() {
  const now = new Date().toISOString();
  Object.assign(world, {
    mails: [], claims: [], assignClaims: 0, allowed: 'allowed', readFails: false,
    people: {
      [ME]: { id: ME, email: 'me@example.com', user_metadata: { full_name: 'Mia' } },
      [ON]: { id: ON, email: 'on@example.com', user_metadata: { email_off: [] } },
      [OFF]: { id: OFF, email: 'off@example.com', user_metadata: { email_off: ['mentions', 'assigned'] } },
    },
    comment: { id: COMMENT, document_id: 'doc', author_id: ME, body: 'look', page_number: 2, created_at: now, mentions: [ON, OFF] },
    assignee: OFF,
    tables: {
      mark_comments: (call) => ({ data: call.op === 'update' ? [{ id: COMMENT }] : world.comment }),
      documents: () => ({ data: { id: 'doc', name: 'Plan.pdf' } }),
      projects: () => ({ data: { name: 'Collier' } }),
      project_items: () => ({ data: { id: ITEM, project_id: 'p', kind: 'task', number: 3, title: 'Hinge', assignee_id: world.assignee } }),
      project_item_events: () => ({ data: { actor_id: ME, to_value: world.assignee, created_at: now } }),
      project_item_assign_emails: () => { world.assignClaims += 1; return { error: null }; },
    },
  });
}

async function ask(body) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { world.mails.push(JSON.parse(init.body)); return new Response('{}', { status: 201 }); };
  try {
    const res = await handler(new Request('http://local.test', {
      method: 'POST', headers: { Authorization: 'Bearer a.e30.c' }, body: JSON.stringify(body),
    }));
    return { status: res.status, body: await res.json() };
  } finally {
    globalThis.fetch = realFetch;
  }
}
const sentTo = () => world.mails.map((mail) => mail.to[0].email);

function endsWithTurnOffLine(mail) {
  assert.match(mail.htmlContent, /You can turn these emails off in <a href="https:\/\/survey\.kalvoe\.com\/\?settings=notifications"[^>]*>Settings, Notifications<\/a>\.<\/td>/);
  assert.match(mail.textContent, /You can turn these emails off in Settings, Notifications: https:\/\/survey\.kalvoe\.com\/\?settings=notifications\.$/);
}

test('a mention emails only the people who want it, and the count is the truth', async () => {
  reset();
  const out = await ask({ commentId: COMMENT });
  assert.deepEqual(out, { status: 200, body: { sent: 1 } });
  assert.deepEqual(sentTo(), ['on@example.com']);
  assert.deepEqual(world.claims, ['on@example.com'], 'no hourly allowance used for an email that is off');
  endsWithTurnOffLine(world.mails[0]);
});

test('the one who mentions can not tell a turned-off email from one that did not go', async () => {
  reset();
  world.comment.mentions = [OFF];
  const off = await ask({ commentId: COMMENT });
  reset();
  world.comment.mentions = [ON];
  world.allowed = 'limit';
  const limited = await ask({ commentId: COMMENT });
  assert.deepEqual(off, { status: 200, body: { sent: 0 } });
  assert.deepEqual(off, limited);
});

test('an assignment to someone who turned it off is not claimed or sent, and says no more than any other miss', async () => {
  reset();
  const off = await ask({ itemId: ITEM });
  assert.deepEqual(off, { status: 200, body: { sent: 0, reason: 'not-emailed' } });
  assert.deepEqual([world.assignClaims, world.claims, world.mails], [0, [], []]);

  reset();
  world.assignee = ON;
  world.allowed = 'limit';
  assert.deepEqual(await ask({ itemId: ITEM }), off);

  reset();
  world.assignee = ON;
  assert.deepEqual(await ask({ itemId: ITEM }), { status: 200, body: { sent: 1 } });
  assert.deepEqual(sentTo(), ['on@example.com']);
  endsWithTurnOffLine(world.mails[0]);
});

test('each email has its own switch', async () => {
  reset();
  world.people[OFF].user_metadata.email_off = ['assigned'];
  assert.equal((await ask({ commentId: COMMENT })).body.sent, 2);
  assert.equal((await ask({ itemId: ITEM })).body.sent, 0);
  world.people[OFF].user_metadata.email_off = ['mentions'];
  assert.equal((await ask({ itemId: ITEM })).body.sent, 1);
});

test('an account that can not be read has no address to send to, and nothing breaks', async () => {
  reset();
  world.readFails = true;
  assert.deepEqual(await ask({ commentId: COMMENT }), { status: 200, body: { sent: 0 } });
  assert.deepEqual(await ask({ itemId: ITEM }), { status: 200, body: { sent: 0, reason: 'not-emailed' } });
  assert.equal(world.assignClaims, 0, 'the assignment stays free to be emailed on another try');
});
