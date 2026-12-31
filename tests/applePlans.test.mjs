// KAL-1087: a plan bought with Apple in the iPhone apps. What counts as signed
// by Apple, which product is which plan, and what each state of it means.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeAppleSigned } from './fixtures/appleSigned/make.mjs';
import { APPLE_ROOT_FINGERPRINT, AppleSignatureError, readAppleSigned } from '../supabase/functions/_shared/appleSigned.js';
import { APPLE_PRODUCTS, applePlanRecord } from '../supabase/functions/_shared/applePlans.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const signed = makeAppleSigned();
const test = { rootFingerprint: signed.rootFingerprint };

describe('signed by Apple', () => {
  it('reads what the App Store signed', async () => {
    const purchase = await readAppleSigned(signed.good, test);
    assert.equal(purchase.productId, 'com.kalvoe.survey.pro.monthly');
    assert.equal((await readAppleSigned(signed.goodRenewal, test)).autoRenewStatus, 0);
    const notice = await readAppleSigned(signed.notice, test);
    assert.equal((await readAppleSigned(notice.data.signedTransactionInfo, test)).originalTransactionId, purchase.originalTransactionId);
  });

  it('takes a kept purchase whose certificate has since run out', async () => {
    assert.equal((await readAppleSigned(signed.oldButGood, test)).bundleId, 'com.kalvoe.survey');
  });

  // Each for its own reason, so one check can't stand in for another.
  const why = {
    changedPayload: /^bad signature/, otherRoot: /Apple’s root/, borrowedRoot: /broken certificate chain/, borrowedChain: /broken certificate chain/,
    signedByAnotherKey: /^bad signature/, noLeafMark: /not an App Store certificate/, noIntermediateMark: /not an App Store certificate/,
    intermediateNotCa: /broken certificate chain/, certificateOver: /out of date/, twoCertificates: /no certificates/, noSigningDate: /no signing date/,
    signedInTheFuture: /no signing date/, otherAlgorithm: /signature kind/, keyInHeaderOnly: /no certificates/,
  };
  it('covers every bad case', () => assert.deepEqual(Object.keys(signed.bad).sort(), Object.keys(why).sort()));
  for (const [name, jws] of Object.entries(signed.bad)) {
    it(`refuses ${name}`, async () => {
      await assert.rejects(readAppleSigned(jws, test), (error) => error instanceof AppleSignatureError && why[name].test(error.message));
    });
  }

  it('refuses everything under another root unless a test names it', async () => {
    assert.equal(APPLE_ROOT_FINGERPRINT, '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179');
    await assert.rejects(readAppleSigned(signed.good), /root/);
    for (const name of ['apple-plan', 'apple-notices']) {
      assert.doesNotMatch(read(`supabase/functions/${name}/index.ts`), /rootFingerprint/);
    }
  });

  it('refuses junk without falling over', async () => {
    const [head, body, tail] = signed.good.split('.');
    const x5c = (list) => `${Buffer.from(JSON.stringify({ alg: 'ES256', x5c: list })).toString('base64url')}.${body}.${tail}`;
    const junk = [undefined, null, 42, '', '..', 'a.b.c', `${head}.${body}`, `${head}.${body}.`, `${head}.${body}.AAAA`, 'x'.repeat(70_000),
      x5c(['', '', '']), x5c(['MIIB', 'MIIB', 'MIIB']), x5c([1, 2, 3]), x5c('abc')];
    for (const value of junk) await assert.rejects(readAppleSigned(value, test), AppleSignatureError);
    // Any one byte of the leaf changed.
    const header = JSON.parse(Buffer.from(head, 'base64url'));
    const leaf = Buffer.from(header.x5c[0], 'base64');
    for (let i = 0; i < leaf.length; i += 7) {
      const changed = Buffer.from(leaf);
      changed[i] ^= 0x15;
      await assert.rejects(readAppleSigned(x5c([changed.toString('base64'), ...header.x5c.slice(1)]), test), AppleSignatureError);
    }
  });
});

describe('what a purchase is worth', () => {
  const now = Date.UTC(2026, 11, 31);
  const day = 24 * 60 * 60 * 1000;
  const purchase = {
    originalTransactionId: '2000000000000001', bundleId: 'com.kalvoe.survey', productId: 'com.kalvoe.survey.pro.monthly',
    inAppOwnershipType: 'PURCHASED', purchaseDate: now - day, expiresDate: now + 20 * day, signedDate: now, environment: 'Production',
    appAccountToken: '20000000-0000-4000-8000-00000000000A',
  };
  const renewal = { originalTransactionId: purchase.originalTransactionId, autoRenewStatus: 1, signedDate: now + 5 };
  const state = (tx, rn = null) => applePlanRecord({ ...purchase, ...tx }, rn && { ...renewal, ...rn }, now);

  it('knows each product by its app and plan', () => {
    assert.equal(Object.keys(APPLE_PRODUCTS).length, 8);
    assert.deepEqual(APPLE_PRODUCTS['com.kalvoe.survey.pro.monthly'], { app: 'survey', plan: 'survey', cycle: 'monthly' });
    assert.deepEqual(APPLE_PRODUCTS['com.kalvoe.walkthrough.pro.yearly'], { app: 'walkthru', plan: 'walkthru', cycle: 'yearly' });
    assert.deepEqual(APPLE_PRODUCTS['com.kalvoe.walkthrough.suite.yearly'], { app: 'walkthru', plan: 'suite', cycle: 'yearly' });
  });

  it('is on while it is paid for, on trial or in the grace days', () => {
    const paid = state({});
    assert.deepEqual([paid.status, paid.renewalSignedAt, paid.cancelAt, paid.userId], ['active', null, null, '20000000-0000-4000-8000-00000000000a']);
    assert.equal(state({ offerDiscountType: 'FREE_TRIAL' }).status, 'trialing');
    const grace = state({ expiresDate: now - day }, { gracePeriodExpiresDate: now + 5 * day });
    assert.deepEqual([grace.status, grace.periodEnd], ['past_due', new Date(now + 5 * day).toISOString()]);
  });

  it('is off once it ran out or Apple gave the money back', () => {
    assert.equal(state({ expiresDate: now - 1 }).status, 'canceled');
    assert.equal(state({ expiresDate: now - 1 }, { isInBillingRetryPeriod: true }).status, 'canceled');
    assert.equal(state({ revocationDate: now - day }).status, 'canceled');
    assert.equal(state({ expiresDate: undefined }).status, 'canceled');
  });

  it('says when a cancelled plan ends, and keeps each fact’s own date', () => {
    const cancelled = state({}, { autoRenewStatus: 0 });
    assert.deepEqual([cancelled.status, cancelled.cancelAt, cancelled.purchasedAt, cancelled.signedAt, cancelled.renewalSignedAt],
      ['active', cancelled.periodEnd, new Date(now - day).toISOString(), new Date(now).toISOString(), new Date(now + 5).toISOString()]);
    assert.equal(state({}, { autoRenewStatus: 1 }).cancelAt, null);
    // Another purchase's renewal state says nothing about this one.
    assert.equal(state({}, { autoRenewStatus: 0, originalTransactionId: '9' }).renewalSignedAt, null);
  });

  it('gives nothing for what is not ours', () => {
    assert.equal(state({ productId: 'com.kalvoe.survey.other' }), null);
    assert.equal(state({ productId: 'constructor' }), null);
    assert.equal(state({ bundleId: 'com.someone.else' }), null);
    // One app's product under the other's bundle id.
    assert.equal(state({ bundleId: 'com.kalvoe.walkthrough' }), null);
    assert.equal(state({ inAppOwnershipType: 'FAMILY_SHARED' }), null);
    assert.equal(state({ environment: 'Xcode' }), null);
    assert.equal(state({ purchaseDate: undefined }), null);
    assert.equal(state({ originalTransactionId: "1'; drop table x" }), null);
    assert.equal(state({ appAccountToken: 'me' }).userId, null);
    assert.equal(applePlanRecord(null), null);
  });
});
