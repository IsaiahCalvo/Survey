// Purchases signed the way the App Store signs them, under a made-up root
// (KAL-1087). OpenSSL writes the certificates, so the reader in
// supabase/functions/_shared/appleSigned.js is checked against certificates it
// did not write. Made fresh for each test run and never kept: a signed token in
// the repo looks like a leaked key.
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, sign, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function makeAppleSigned() {
  const dir = mkdtempSync(join(tmpdir(), 'apple-signed-'));
  const at = (name) => join(dir, name);
  const openssl = (...args) => execFileSync('openssl', args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const INTERMEDIATE = '1.2.840.113635.100.6.2.1=DER:0500';
  const LEAF = '1.2.840.113635.100.6.11.1=DER:0500';
  const CA = 'basicConstraints=critical,CA:TRUE';

  function certificate(name, { curve = 'P-256', hash = 'sha256', extensions = [], issuer = null, from = '20200101000000Z', until = '20450101000000Z', subject = name }) {
    openssl('genpkey', '-algorithm', 'EC', '-pkeyopt', `ec_paramgen_curve:${curve}`, '-out', at(`${name}.key`));
    openssl('req', '-new', '-key', at(`${name}.key`), '-subj', `/CN=${subject}/O=Test`, '-out', at(`${name}.csr`));
    // `openssl ca` is what lets a certificate start in the past.
    writeFileSync(at(`${name}.txt`), '');
    writeFileSync(at(`${name}.cnf`), [
      '[ca]', 'default_ca=me', '[me]', `database=${at(`${name}.txt`)}`, `new_certs_dir=${dir}`, 'rand_serial=yes', 'policy=any', 'unique_subject=no',
      '[any]', 'commonName=supplied', 'organizationName=optional', '[ext]', ...extensions,
    ].join('\n'));
    openssl('ca', '-batch', '-notext', '-config', at(`${name}.cnf`), '-in', at(`${name}.csr`), '-md', hash, ...(extensions.length ? ['-extensions', 'ext'] : []),
      '-startdate', from, '-enddate', until, ...(issuer ? ['-cert', at(`${issuer}.pem`)] : ['-selfsign']), '-keyfile', at(`${issuer ?? name}.key`), '-out', at(`${name}.pem`));
  }
  const der = (name) => new X509Certificate(readFileSync(at(`${name}.pem`))).raw.toString('base64');
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  function jws(payload, chain = ['leaf', 'intermediate', 'root'], key = chain[0], header = {}) {
    const body = `${b64({ alg: 'ES256', x5c: chain.map(der), ...header })}.${b64(payload)}`;
    const signature = sign('sha256', Buffer.from(body), { key: createPrivateKey(readFileSync(at(`${key}.key`))), dsaEncoding: 'ieee-p1363' });
    return `${body}.${signature.toString('base64url')}`;
  }

  try {
    certificate('root', { curve: 'P-384', hash: 'sha384', extensions: [CA] });
    certificate('intermediate', { curve: 'P-384', hash: 'sha384', issuer: 'root', extensions: [CA, INTERMEDIATE] });
    certificate('leaf', { hash: 'sha384', issuer: 'intermediate', extensions: [LEAF] });
    certificate('leafUnmarked', { hash: 'sha384', issuer: 'intermediate' });
    certificate('leafOld', { hash: 'sha384', issuer: 'intermediate', extensions: [LEAF], until: '20240101000000Z' });
    certificate('intermediateUnmarked', { curve: 'P-384', hash: 'sha384', issuer: 'root', extensions: [CA] });
    certificate('leafUnderUnmarked', { hash: 'sha384', issuer: 'intermediateUnmarked', extensions: [LEAF] });
    certificate('intermediateNotCa', { curve: 'P-384', hash: 'sha384', issuer: 'root', extensions: [INTERMEDIATE] });
    certificate('leafUnderNotCa', { hash: 'sha384', issuer: 'intermediateNotCa', extensions: [LEAF] });
    // Same names as the good ones, another maker.
    certificate('otherRoot', { curve: 'P-384', hash: 'sha384', extensions: [CA], subject: 'root' });
    certificate('otherIntermediate', { curve: 'P-384', hash: 'sha384', issuer: 'otherRoot', extensions: [CA, INTERMEDIATE], subject: 'intermediate' });
    certificate('otherLeaf', { hash: 'sha384', issuer: 'otherIntermediate', extensions: [LEAF], subject: 'leaf' });

    const signedDate = Date.UTC(2026, 11, 31);
    const purchase = {
      transactionId: '2000000000000002', originalTransactionId: '2000000000000001', bundleId: 'com.kalvoe.survey',
      productId: 'com.kalvoe.survey.pro.monthly', type: 'Auto-Renewable Subscription', inAppOwnershipType: 'PURCHASED',
      purchaseDate: signedDate, expiresDate: Date.UTC(2099, 0, 31), appAccountToken: '20000000-0000-4000-8000-000000000001',
      environment: 'Production', storefront: 'USA', signedDate,
    };
    const renewal = {
      originalTransactionId: purchase.originalTransactionId, autoRenewProductId: purchase.productId, productId: purchase.productId,
      autoRenewStatus: 0, environment: 'Production', signedDate: signedDate + 1000,
    };
    const good = jws(purchase);
    const goodRenewal = jws(renewal);
    const notice = (over = {}, chain) => jws({
      notificationType: 'DID_CHANGE_RENEWAL_STATUS', subtype: 'AUTO_RENEW_DISABLED', notificationUUID: '30000000-0000-4000-8000-000000000001', version: '2.0', signedDate: signedDate + 1000,
      data: { bundleId: purchase.bundleId, environment: 'Production', signedTransactionInfo: good, signedRenewalInfo: goodRenewal }, ...over,
    }, chain);
    const [head, , tail] = good.split('.');
    const swapped = (...names) => names.map(der);
    return JSON.parse(JSON.stringify({
      rootFingerprint: createHash('sha256').update(new X509Certificate(readFileSync(at('root.pem'))).raw).digest('hex'),
      good,
      goodRenewal,
      notice: notice(),
      testNotice: notice({ notificationType: 'TEST', subtype: undefined, data: { bundleId: purchase.bundleId, environment: 'Sandbox' } }),
      bad: {
        changedPayload: `${head}.${b64({ ...purchase, productId: 'com.kalvoe.survey.suite.yearly' })}.${tail}`,
        otherRoot: jws(purchase, ['otherLeaf', 'otherIntermediate', 'otherRoot']),
        // The right root at the end, with a chain that it never signed.
        borrowedRoot: jws(purchase, ['otherLeaf', 'otherIntermediate', 'root']),
        borrowedChain: jws(purchase, ['otherLeaf', 'intermediate', 'root']),
        signedByAnotherKey: jws(purchase, ['leaf', 'intermediate', 'root'], 'otherLeaf'),
        noLeafMark: jws(purchase, ['leafUnmarked', 'intermediate', 'root']),
        noIntermediateMark: jws(purchase, ['leafUnderUnmarked', 'intermediateUnmarked', 'root']),
        intermediateNotCa: jws(purchase, ['leafUnderNotCa', 'intermediateNotCa', 'root']),
        certificateOver: jws(purchase, ['leafOld', 'intermediate', 'root']),
        twoCertificates: jws(purchase, ['leaf', 'root']),
        noSigningDate: jws({ ...purchase, signedDate: undefined }),
        signedInTheFuture: jws({ ...purchase, signedDate: Date.UTC(2040, 0, 1) }),
        otherAlgorithm: jws(purchase, undefined, undefined, { alg: 'HS256' }),
        keyInHeaderOnly: jws(purchase, undefined, undefined, { x5c: swapped('leaf') }),
      },
      // Signed while its certificate was in date, read years later.
      oldButGood: jws({ ...purchase, signedDate: Date.UTC(2023, 5, 1) }, ['leafOld', 'intermediate', 'root']),
    }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
