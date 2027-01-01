// KAL-1087: a plan bought with Apple, from Apple's signature to the person's
// plan, on a real PostgreSQL. Run it with SURVEY_POSTGRES_INTEGRATION=1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readAppleSigned } from '../supabase/functions/_shared/appleSigned.js';
import { makeAppleSigned } from './fixtures/appleSigned/make.mjs';
import { recordApplePurchase } from '../supabase/functions/_shared/applePlanStore.js';

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const migration = (name) => read(`supabase/migrations/${name}.sql`);

test('Apple plans in PostgreSQL', { skip: !enabled }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'apple-plans-pg-'));
  const cluster = join(dir, 'db');
  const run = (cmd, args, input) => execFileSync(cmd, args, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, input }).trim();
  const sql = (query) => run('psql', ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], query);
  const ann = '20000000-0000-4000-8000-000000000001';
  const ben = '20000000-0000-4000-8000-000000000002';
  const id = '2000000000000001';
  let started = false;
  try {
    run('initdb', ['-D', cluster, '-A', 'trust', '-U', 'postgres', '--no-locale']);
    run('pg_ctl', ['-D', cluster, '-l', join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses=''`, '-w', 'start']);
    started = true;
    sql(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create table auth.users (id uuid primary key, email varchar(255), email_confirmed_at timestamptz, is_anonymous boolean);
      grant usage on schema auth to authenticated; grant select on auth.users to authenticated;
      create type public.subscription_status as enum ('active', 'trialing', 'past_due', 'canceled');
      create type public.subscription_tier as enum ('free', 'pro', 'enterprise', 'developer');
      create table public.user_subscriptions (
        user_id uuid primary key references auth.users (id) on delete cascade, tier public.subscription_tier not null default 'free',
        status public.subscription_status not null default 'active', tester_grant boolean default false,
        stripe_subscription_id varchar(255) unique, stripe_customer_id varchar(255) unique, stripe_price_id varchar(255),
        current_period_end timestamptz, trial_ends_at timestamptz, metadata jsonb default '{}'
      );
      create table public.moves (what text, user_id uuid);
      create function public.handle_downgrade_to_free(p_user_id uuid) returns json language sql as
        $$ insert into public.moves values ('down', p_user_id) returning '{}'::json $$;
      create function public.restore_after_upgrade(p_user_id uuid) returns json language sql as
        $$ insert into public.moves values ('up', p_user_id) returning '{}'::json $$;
      ${migration('20261128030000_suite_entitlements')}
      ${migration('20261204010500_suite_subscription_transfer')}
      insert into public.suite_entitlements (stripe_subscription_id, stripe_customer_id, email, plan, status) values ('sub_old', 'cus_old', 'old@x.com', 'survey', 'canceled');
      ${migration('20261231230000_kal_1087_apple_plans')}
      ${migration('20261231230000_kal_1087_apple_plans')}
      insert into auth.users values ('${ann}', 'Ann@X.com', now(), false), ('${ben}', 'ben@x.com', now(), false);
      insert into public.user_subscriptions (user_id) values ('${ann}'), ('${ben}');
    `);

    const literal = (value) => (value === null || value === undefined ? 'null' : `'${String(value).replaceAll("'", "''")}'`);
    // The Supabase client's rpc, as the edge functions call it.
    const db = {
      rpc: async (name, args) => {
        try {
          return { data: sql(`set role service_role; select public.${name}(${Object.entries(args).map(([k, v]) => `${k} => ${literal(v)}`).join(', ')});`), error: null };
        } catch (error) {
          return { data: null, error: { message: String(error.stderr ?? error) } };
        }
      },
    };
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const base = {
      originalTransactionId: id, bundleId: 'com.kalvoe.survey', productId: 'com.kalvoe.survey.pro.monthly', inAppOwnershipType: 'PURCHASED',
      environment: 'Production', appAccountToken: ann, purchaseDate: now, expiresDate: now + 30 * day, signedDate: now,
    };
    let clock = now;
    const send = async (transaction = {}, renewal = null, caller = null) => {
      clock += 1000;
      const { outcome } = await recordApplePurchase(db, {
        transaction: { ...base, signedDate: clock, ...transaction },
        renewal: renewal && { originalTransactionId: id, signedDate: clock, autoRenewStatus: 1, ...renewal },
        caller,
      }, async (value) => value);
      return outcome;
    };
    const plan = (user = ann) => sql(`select tier, status, coalesce(stripe_subscription_id, '-') from public.user_subscriptions where user_id = '${user}'`);
    const apps = (email) => sql(`select public.suite_apps_for_email('${email}')`);
    const lastMove = () => sql("select coalesce((select what from public.moves offset greatest((select count(*) from public.moves) - 1, 0) limit 1), 'none')");

    await t.test('a purchase Apple really signed turns Pro on', async () => {
      const signed = makeAppleSigned();
      const { outcome } = await recordApplePurchase(db, { transaction: signed.good, renewal: signed.goodRenewal, caller: ann },
        (jws) => readAppleSigned(jws, { rootFingerprint: signed.rootFingerprint }));
      assert.equal(outcome, 'recorded');
      assert.equal(plan(), `pro|active|apple:${id}`);
      assert.equal(sql(`select source, email, stripe_customer_id is null, cancel_at is not null from public.suite_entitlements where user_id = '${ann}'`), 'apple|ann@x.com|t|t');
      assert.equal(sql(`select metadata ? 'cancel_at' from public.user_subscriptions where user_id = '${ann}'`), 't');
      sql(`update public.suite_entitlements set apple_purchased_at = now() - interval '1 day', apple_signed_at = now() - interval '1 day', apple_renewal_signed_at = now() - interval '1 day' where user_id = '${ann}'`);
    });

    await t.test('renewing, cancelling and trials show in Settings', async () => {
      assert.equal(await send({ offerDiscountType: 'FREE_TRIAL' }, {}), 'recorded');
      assert.equal(sql(`select status, trial_ends_at is not null, metadata ? 'cancel_at' from public.user_subscriptions where user_id = '${ann}'`), 'trialing|t|f');
      await send({}, { autoRenewStatus: 0 });
      assert.equal(sql(`select status, trial_ends_at is null, metadata ? 'cancel_at' from public.user_subscriptions where user_id = '${ann}'`), 'active|t|t');
      // The app sends the purchase with no renewal state: the end date stays.
      await send({}, null, ann);
      assert.equal(sql(`select metadata ? 'cancel_at' from public.user_subscriptions where user_id = '${ann}'`), 't');
      await send({ purchaseDate: now + day, expiresDate: now + 60 * day }, {});
      assert.equal(sql(`select metadata ? 'cancel_at' from public.user_subscriptions where user_id = '${ann}'`), 'f');
    });

    await t.test('an old notice that lands late changes nothing', async () => {
      await send({ expiresDate: now - day, signedDate: now - 5 * day }, null);
      assert.equal(plan(), `pro|active|apple:${id}`);
    });

    await t.test('an earlier month never touches a later one, however new Apple’s signature', async () => {
      const january = { purchaseDate: now - 40 * day, expiresDate: now - 10 * day };
      // Apple asks about, or gives back, January while February runs.
      await send(january, {});
      await send({ ...january, revocationDate: now }, {});
      assert.equal(plan(), `pro|active|apple:${id}`);
      // A kept purchase of a bigger plan, sent beside today's renewal state.
      await send({ ...january, productId: 'com.kalvoe.survey.suite.yearly', expiresDate: now + 300 * day }, {}, ann);
      assert.equal(sql(`select plan from public.suite_entitlements where stripe_subscription_id = 'apple:${id}'`), 'survey');
    });

    await t.test('a refund holds against the same purchase signed before it', async () => {
      const month = { purchaseDate: now + 2 * day };
      await send(month, {});
      await send({ ...month, revocationDate: now }, {});
      assert.equal(plan(), 'free|canceled|-');
      await send({ ...month, signedDate: now - 1000 }, {}, ann);
      assert.equal(plan(), 'free|canceled|-');
      base.purchaseDate = now + 3 * day;
      await send({}, {});
      assert.equal(plan(), `pro|active|apple:${id}`);
    });

    await t.test('newer word on renewing counts beside a purchase signed earlier', async () => {
      const cancels = () => sql(`select cancel_at = current_period_end from public.suite_entitlements where stripe_subscription_id = 'apple:${id}'`);
      await send({ signedDate: now - 1000 }, { autoRenewStatus: 0 });
      assert.equal(cancels(), 't');
      await send({}, { signedDate: now - 1000 });
      assert.equal(cancels(), 't');
      await send({ signedDate: now - 1000 }, {});
      assert.equal(cancels(), '');
    });

    await t.test('someone else on the same iPhone gets nothing', async () => {
      assert.equal(await send({}, null, ben), 'other_account');
      assert.equal(plan(ben), 'free|active|-');
      // A purchase with no account in it stays with the one on record.
      assert.equal(await send({ appAccountToken: undefined }, null, ben), 'other_account');
      assert.equal(await send({ appAccountToken: undefined }, {}), 'recorded');
      assert.equal(plan(), `pro|active|apple:${id}`);
    });

    await t.test('the Suite opens all three apps, Walkthru Pro alone does not open Survey', async () => {
      assert.equal(apps('ann@x.com'), '{survey}');
      await send({ productId: 'com.kalvoe.survey.suite.yearly' }, {});
      assert.equal(apps('ann@x.com'), '{plot,survey,walkthru}');
      assert.equal(await send({ originalTransactionId: '77', bundleId: 'com.kalvoe.walkthrough', productId: 'com.kalvoe.walkthrough.pro.monthly', appAccountToken: ben }), 'recorded');
      assert.equal(apps('ben@x.com'), '{walkthru}');
      assert.equal(plan(ben), 'free|active|-');
    });

    await t.test('a new email keeps the plan', () => {
      sql(`update auth.users set email = 'ann@new.com' where id = '${ann}'`);
      assert.equal(apps('ann@new.com'), '{plot,survey,walkthru}');
      assert.equal(apps('ann@x.com'), '{}');
    });

    await t.test('a missed payment keeps it through the grace days, a refund or the end takes it', async () => {
      await send({ expiresDate: now - 1000 }, { gracePeriodExpiresDate: now + 10 * day });
      assert.equal(plan(), `pro|past_due|apple:${id}`);
      await send({ expiresDate: now - 1000 }, { isInBillingRetryPeriod: true });
      assert.equal(plan(), 'free|canceled|-');
      assert.equal(lastMove(), 'down');
      assert.equal(apps('ann@new.com'), '{}');
      // Paid again.
      await send({}, {});
      assert.equal(plan(), `pro|active|apple:${id}`);
      assert.equal(lastMove(), 'up');
      await send({ revocationDate: now }, {});
      assert.equal(plan(), 'free|canceled|-');
    });

    await t.test('another plan they pay for on our site takes over at once', async () => {
      await send({}, {});
      sql("insert into public.suite_entitlements (stripe_subscription_id, stripe_customer_id, email, plan, status, current_period_end) values ('sub_1', 'cus_1', 'ann@new.com', 'suite', 'active', now() + interval '3 days')");
      await send({ expiresDate: now - 1 }, {});
      assert.equal(plan(), 'pro|active|sub_1');
      sql("delete from public.suite_entitlements where stripe_subscription_id = 'sub_1'");
      sql(`update public.user_subscriptions set tier = 'free', stripe_subscription_id = null, stripe_customer_id = null where user_id = '${ann}'`);
    });

    await t.test('a plan never touches a company or developer account, or a Stripe one', async () => {
      sql(`update public.user_subscriptions set tier = 'developer' where user_id = '${ann}'`);
      await send({}, {});
      assert.equal(plan(), 'developer|active|-');
      sql(`update public.user_subscriptions set tier = 'pro', stripe_subscription_id = 'sub_9' where user_id = '${ann}'`);
      await send({}, {});
      await send({ expiresDate: now - 1 }, {});
      assert.equal(plan(), 'pro|active|sub_9');
      sql(`update public.user_subscriptions set tier = 'free', status = 'canceled', stripe_subscription_id = null where user_id = '${ann}'`);
    });

    await t.test('a plan on our site that stopped unpaid makes way for the one Apple bills', async () => {
      sql(`update public.user_subscriptions set tier = 'free', status = 'canceled', stripe_subscription_id = 'sub_unpaid' where user_id = '${ann}'`);
      assert.equal(await send({}, {}), 'recorded');
      assert.equal(plan(), `pro|active|apple:${id}`);
      await send({ expiresDate: now - 1 }, {});
    });

    await t.test('one Apple account, two people: the plan is with whoever bought last, and stays there', async () => {
      const cat = '20000000-0000-4000-8000-000000000003';
      sql(`insert into auth.users values ('${cat}', 'cat@x.com', now(), false); insert into public.user_subscriptions (user_id) values ('${cat}')`);
      const shared = { originalTransactionId: '88', appAccountToken: cat };
      await send(shared, { originalTransactionId: '88' });
      assert.equal(plan(cat), 'pro|active|apple:88');
      await send({ ...shared, appAccountToken: ann, purchaseDate: base.purchaseDate + day }, { originalTransactionId: '88' }, ann);
      assert.equal(plan(), 'pro|active|apple:88');
      assert.equal(plan(cat), 'free|canceled|-');
      // Cat's own old purchase, sent again by Cat and by Apple.
      assert.equal(await send(shared, { originalTransactionId: '88' }, cat), 'other_account');
      assert.equal(await send(shared, { originalTransactionId: '88' }), 'recorded');
      assert.equal(plan(cat), 'free|canceled|-');
      assert.equal(sql("select email from public.suite_entitlements where stripe_subscription_id = 'apple:88'"), 'ann@new.com');
      // Ann deletes the account; the plan goes to the one they make next.
      sql(`delete from public.suite_entitlements where stripe_subscription_id = 'apple:88'; update public.user_subscriptions set tier = 'free', status = 'canceled', stripe_subscription_id = null where user_id = '${ann}'`);
      const gone = { ...shared, appAccountToken: '20000000-0000-4000-8000-0000000000ff' };
      assert.equal(await send(gone, { originalTransactionId: '88' }), 'no_account');
      assert.equal(await send(gone, { originalTransactionId: '88' }, cat), 'recorded');
      assert.equal(plan(cat), 'pro|active|apple:88');
      assert.equal(await send(gone, { originalTransactionId: '88' }, ann), 'other_account');
    });

    await t.test('an unconfirmed email waits, and gets it once confirmed', async () => {
      sql(`update auth.users set email_confirmed_at = null where id = '${ann}'`);
      assert.equal(await send({}, {}), 'unconfirmed');
      assert.equal(plan(), 'free|canceled|-');
      sql(`update auth.users set email_confirmed_at = now() where id = '${ann}'`);
      assert.equal(plan(), `pro|active|apple:${id}`);
    });

    await t.test('a plan whose end Apple never told us about still ends', () => {
      sql(`update public.suite_entitlements set current_period_end = now() - interval '6 days' where user_id = '${ann}'`);
      assert.equal(sql('select public.end_lapsed_apple_plans()'), '0');
      sql(`update public.suite_entitlements set current_period_end = now() - interval '8 days' where user_id = '${ann}'`);
      assert.equal(sql('select public.end_lapsed_apple_plans()'), '1');
      assert.equal(plan(), 'free|canceled|-');
    });

    await t.test('nobody signed in can write a plan', async () => {
      for (const role of ['anon', 'authenticated']) {
        for (const fn of ['record_apple_plan(text,uuid,uuid,text,text,text,timestamptz,timestamptz,timestamptz,timestamptz,timestamptz,text)', 'end_apple_plan_for_survey(text)', 'end_lapsed_apple_plans()']) {
          assert.equal(sql(`select has_function_privilege('${role}', 'public.${fn}', 'execute')`), 'f', `${role} ${fn}`);
        }
      }
      assert.throws(() => sql("insert into public.suite_entitlements (stripe_subscription_id, email, plan, status, source) values ('apple:5', 'a@x.com', 'suite', 'active', 'apple')"), /source_shape/);
      assert.throws(() => sql("insert into public.suite_entitlements (stripe_subscription_id, email, plan, status) values ('sub_5', 'a@x.com', 'suite', 'active')"), /source_shape/);
    });

    await t.test('deleting the account takes the plan, and Apple’s later notices are ignored', async () => {
      sql(`delete from auth.users where id = '${ann}'`);
      assert.equal(sql(`select count(*) from public.suite_entitlements where stripe_subscription_id = 'apple:${id}'`), '0');
      assert.equal(await send({}, {}), 'no_account');
      assert.equal(await send({ appAccountToken: undefined }, {}), 'no_account');
    });
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'immediate', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
