// Reads what Apple's testing kit signed by the server's own rules, so the two
// sides agree on every name (README.md): node readPurchases.mjs store-check.log
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applePlanRecord } from '../../supabase/functions/_shared/applePlans.js';

const want = {
  trial: { status: 'trialing', cancelAt: false },
  renewed: { status: 'active', cancelAt: false },
  cancelled: { status: 'trialing', cancelAt: true },
};
const seen = new Map(readFileSync(process.argv[2], 'utf8').split('\n')
  .filter((line) => line.includes('STORECHECK {'))
  .map((line) => JSON.parse(line.slice(line.indexOf('STORECHECK {') + 'STORECHECK '.length)))
  .map((purchase) => [purchase.name, purchase]));

for (const [name, { status, cancelAt }] of Object.entries(want)) {
  const purchase = seen.get(name);
  assert.ok(purchase, `the kit showed no "${name}" purchase`);
  console.log(name, JSON.stringify(purchase));
  // The kit says "Xcode" where the App Store says "Sandbox".
  const as = (facts) => ({ ...facts, environment: 'Sandbox' });
  const record = applePlanRecord(as(purchase.transaction), as(purchase.renewal), purchase.transaction.signedDate);
  assert.equal(record?.plan, 'survey', name);
  assert.equal(record.status, status, name);
  assert.equal(record.userId, '0a000000-0000-4000-8000-00000000000b', name);
  assert.ok(record.renewalSignedAt, name);
  assert.equal(record.cancelAt !== null, cancelAt, name);
  assert.ok(record.periodEnd && record.purchasedAt && record.signedAt, name);
}
console.log('The server reads all of them right.');
