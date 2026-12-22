// The backup Worker (cloudflare/survey-backup, KAL-980) guards a bucket that
// holds the whole database. Only Survey's own backup jobs on main get in, and
// every near miss is turned away before the bucket is touched. The real backup
// scripts then run through it, against a bucket kept in memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../cloudflare/survey-backup/worker.mjs';
import { deleteObject, headObject, putObjectStream, r2Request } from '../supabase/functions/_shared/r2.js';
import { backupDatabase, checkDatabaseBackup } from '../scripts/database-backup.mjs';
import { backupR2Config, githubIdentity } from '../scripts/storage-backup.mjs';

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const pair = () => crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['sign', 'verify']);
const github = await pair();
const stranger = await pair();
const jwks = { keys: [{ ...await crypto.subtle.exportKey('jwk', github.publicKey), kid: 'k1' }] };
const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const flow = (file, ref = 'refs/heads/main', repo = 'IsaiahCalvo/Survey') => `${repo}/.github/workflows/${file}@${ref}`;

function claims(over = {}, file = 'database-backup.yml') {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: 'https://token.actions.githubusercontent.com', aud: 'survey-backup', iat: now, nbf: now - 600, exp: now + 300,
    repository: 'IsaiahCalvo/Survey', repository_id: '1103513632', repository_owner_id: '44847762',
    ref: 'refs/heads/main', event_name: 'schedule', workflow_ref: flow(file), job_workflow_ref: flow(file), ...over,
  };
}
async function mint(body = claims(), { key = github.privateKey, header = { alg: 'RS256', kid: 'k1' } } = {}) {
  const text = `${part(header)}.${part(body)}`;
  return `${text}.${Buffer.from(await crypto.subtle.sign(RSA, key, new TextEncoder().encode(text))).toString('base64url')}`;
}

// R2's binding, as far as the Worker uses it.
function memoryBucket() {
  const objects = new Map();
  const uploads = new Map();
  const touched = [];
  const read = async (body) => Buffer.from(await new Response(body).arrayBuffer());
  const view = (key) => {
    const held = objects.get(key);
    if (!held) return null;
    return {
      size: held.bytes.length, httpEtag: '"e"', customMetadata: held.options.customMetadata, body: new Response(held.bytes).body,
      writeHttpMetadata: (headers) => headers.set('content-type', held.options.httpMetadata.contentType),
    };
  };
  const bucket = {
    head: async (key) => view(key),
    get: async (key) => view(key),
    put: async (key, body, options) => { objects.set(key, { bytes: await read(body), options }); return { httpEtag: '"e"' }; },
    delete: async (key) => { objects.delete(key); },
    createMultipartUpload: async (key, options) => { uploads.set('u1', { options, parts: new Map() }); return { uploadId: 'u1' }; },
    resumeMultipartUpload: (key, id) => ({
      uploadPart: async (n, body) => { uploads.get(id).parts.set(n, await read(body)); return { etag: `p&${n}` }; },
      complete: async (parts) => {
        const { options, parts: held } = uploads.get(id);
        assert.deepEqual(parts, [...held.keys()].map((n) => ({ partNumber: n, etag: `p&${n}` })));
        objects.set(key, { bytes: Buffer.concat([...held.values()]), options });
      },
      abort: async () => { uploads.delete(id); },
    }),
  };
  return { objects, touched, bucket: new Proxy(bucket, { get: (target, name) => { touched.push(name); return target[name]; } }) };
}

const realFetch = globalThis.fetch;
let keyFetches = 0;
test.before(() => {
  globalThis.fetch = async (url) => {
    assert.equal(String(url), 'https://token.actions.githubusercontent.com/.well-known/jwks');
    keyFetches += 1;
    return Response.json(jwks);
  };
});
test.after(() => { globalThis.fetch = realFetch; });

const URL_BASE = 'https://survey-backup.example.workers.dev';
function through(bucket, token) {
  const config = { endpoint: URL_BASE, serverEndpoint: URL_BASE, bucket: 'suite-backups', bearer: async () => token };
  const fetchImpl = (url, init) => worker.fetch(new Request(url, { ...init, duplex: 'half' }), { BACKUPS: bucket });
  return { config, fetchImpl };
}
const ask = (bucket, authorization, { method = 'GET', path = '/suite-backups/survey/database/manifest.json', body } = {}) =>
  worker.fetch(new Request(`${URL_BASE}${path}`, { method, body, headers: authorization ? { authorization } : {} }), { BACKUPS: bucket });

test('anyone but our own backup jobs on main is turned away, and the bucket is never touched', async () => {
  const { bucket, touched } = memoryBucket();
  const now = Math.floor(Date.now() / 1000);
  const good = await mint();
  const [head, , signature] = good.split('.');
  const refused = {
    'no token': null,
    'not a bearer': `Basic ${good}`,
    junk: 'Bearer a.b.c',
    'changed after signing': `Bearer ${head}.${part(claims({ exp: now + 9999 }))}.${signature}`,
    'signed by someone else': `Bearer ${await mint(claims(), { key: stranger.privateKey })}`,
    'an unknown key': `Bearer ${await mint(claims(), { header: { alg: 'RS256', kid: 'other' } })}`,
    'no signature': `Bearer ${await mint(claims(), { header: { alg: 'none', kid: 'k1' } })}`,
    'another signing method': `Bearer ${await mint(claims(), { header: { alg: 'HS256', kid: 'k1' } })}`,
  };
  const wrong = {
    expired: { exp: now - 60 },
    'no expiry': { exp: undefined },
    'not valid yet': { nbf: now + 600 },
    issuer: { iss: 'https://evil.example' },
    audience: { aud: 'https://github.com/IsaiahCalvo' },
    repository: { repository_id: '1' },
    'a repo that took our name': { repository_id: '2', repository: 'IsaiahCalvo/Survey' },
    owner: { repository_owner_id: '1' },
    'another branch': { ref: 'refs/heads/feature', workflow_ref: flow('database-backup.yml', 'refs/heads/feature'), job_workflow_ref: flow('database-backup.yml', 'refs/heads/feature') },
    'a pull request': { ref: 'refs/pull/9/merge', event_name: 'pull_request' },
    'a pull request that runs main': { event_name: 'pull_request_target' },
    'a push': { event_name: 'push' },
    'another workflow': { workflow_ref: flow('ci.yml'), job_workflow_ref: flow('ci.yml') },
    'our workflow from another branch': { workflow_ref: flow('database-backup.yml', 'refs/heads/x'), job_workflow_ref: flow('database-backup.yml', 'refs/heads/x') },
    'called from another workflow': { workflow_ref: flow('ci.yml') },
    'no workflow': { workflow_ref: undefined, job_workflow_ref: undefined },
    'a workflow named like a built-in': { workflow_ref: 'a/b/toString@refs/heads/main', job_workflow_ref: 'a/b/toString@refs/heads/main' },
  };
  for (const [name, over] of Object.entries(wrong)) refused[name] = `Bearer ${await mint(claims(over))}`;
  for (const [name, authorization] of Object.entries(refused)) {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const res = await ask(bucket, authorization, { method, body: method === 'PUT' ? 'x' : undefined });
      assert.equal(res.status, 401, `${name}, ${method}`);
      assert.equal(await res.text(), '');
    }
  }
  assert.deepEqual(touched, []);
  // One unknown key id must not let a stranger make us ask GitHub on every call.
  assert.ok(keyFetches <= 2, `${keyFetches} key fetches`);
});

test('the drill can read and not write; no job reaches outside survey/', async () => {
  const { bucket, objects } = memoryBucket();
  const drill = `Bearer ${await mint(claims({}, 'backup-drill.yml'))}`;
  const writer = `Bearer ${await mint()}`;
  assert.equal((await ask(bucket, writer, { method: 'PUT', body: '{}' })).status, 200);
  assert.equal(await (await ask(bucket, drill)).text(), '{}');
  for (const method of ['PUT', 'DELETE', 'POST']) assert.equal((await ask(bucket, drill, { method, body: method === 'PUT' ? 'x' : undefined })).status, 403);
  for (const path of ['/', '/suite-backups/', '/suite-backups/plot/x', '/other/survey/x', '/suite-backups/survey/../plot/x', '/suite-backups/%2e%2e/plot']) {
    assert.equal((await ask(bucket, writer, { method: 'PUT', body: 'x', path })).status, 403, path);
  }
  assert.deepEqual([...objects.keys()], ['survey/database/manifest.json']);
});

test('every call the backup scripts make works through it, large files included', async () => {
  const { bucket, objects } = memoryBucket();
  const { config, fetchImpl } = through(bucket, await mint(claims({}, 'storage-backup.yml')));
  const key = "survey/storage/objects/documents/a b/plan (1) & 50%'s.pdf";
  const big = Buffer.alloc(20 * 1024 * 1024, 7);
  assert.deepEqual(await putObjectStream(config, key, new Response(big).body, { meta: { 'src-etag': 'v1' }, fetchImpl }), { size: big.length });
  assert.ok(objects.get(key).bytes.equals(big));
  assert.deepEqual(await headObject(config, key, { fetchImpl }), { exists: true, size: big.length, meta: { 'src-etag': 'v1' } });
  assert.deepEqual(await putObjectStream(config, key, new Response('small').body, { fetchImpl }), { size: 5 });
  const got = await r2Request(config, 'GET', key, { fetchImpl });
  assert.equal(got.headers.get('content-type'), 'application/pdf');
  assert.equal(await got.text(), 'small');
  await deleteObject(config, key, { fetchImpl });
  assert.deepEqual(await headObject(config, key, { fetchImpl }), { exists: false });
});

test('a database backup runs and checks out through it', async () => {
  const { bucket, objects } = memoryBucket();
  const door = through(bucket, await mint());
  const fetchImpl = (url, init) => (new URL(url).pathname === '/rest/v1/rpc/r2_reserve' ? Response.json(true) : door.fetchImpl(url, init));
  const options = { supabaseUrl: 'https://p.supabase.co', serviceKey: 'svc', r2: door.config, fetchImpl, log: () => {} };
  await backupDatabase({ ...options, dump: () => ({ bytes: Buffer.from('packed'), rawSize: 40 }) });
  assert.equal(objects.size, 2);
  assert.equal(await checkDatabaseBackup(options), '');
});

test('a job asks GitHub for its token, and for a new one before that runs out', async () => {
  let clock = Date.now();
  let asked = 0;
  const env = { BACKUP_WORKER_URL: `${URL_BASE}/`, ACTIONS_ID_TOKEN_REQUEST_URL: 'https://id.test/t?v=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'r' };
  const fetchImpl = async (url, init) => {
    asked += 1;
    assert.equal(url, 'https://id.test/t?v=1&audience=survey-backup');
    assert.equal(init.headers.Authorization, 'Bearer r');
    return Response.json({ value: `h.${part({ exp: clock / 1000 + 300 })}.s${asked}` });
  };
  const bearer = githubIdentity({ env, fetchImpl, now: () => clock });
  const first = await bearer();
  assert.equal(await bearer(), first);
  clock += 245_000;
  assert.notEqual(await bearer(), first);
  assert.equal(asked, 2);

  const config = backupR2Config(env);
  assert.equal(config.serverEndpoint, URL_BASE);
  assert.throws(() => backupR2Config({ ...env, ACTIONS_ID_TOKEN_REQUEST_URL: '' }), /id-token: write/);
  assert.throws(() => backupR2Config({ ...env, BACKUP_WORKER_URL: 'http://x' }), /https/);
});

test('the workflows match what the Worker lets in, and hold no R2 key', () => {
  const code = fs.readFileSync(new URL('../cloudflare/survey-backup/worker.mjs', import.meta.url), 'utf8');
  for (const file of ['database-backup.yml', 'storage-backup.yml', 'backup-drill.yml']) {
    const yml = fs.readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8');
    assert.ok(code.includes(`'.github/workflows/${file}'`), file);
    assert.match(yml, /id-token: write/);
    assert.doesNotMatch(yml, /R2_SECRET|R2_ACCESS_KEY|pull_request|upload-artifact/);
  }
});
