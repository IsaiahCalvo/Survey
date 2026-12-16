import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publicUpdateManifest, assertFeedVersion, publishDownloads } from '../scripts/publish-app-downloads.mjs';
import { publicIncident } from '../scripts/publish-public-status.mjs';
import { distributionStore } from '../scripts/lib/public-distribution.mjs';

const require = createRequire(import.meta.url);
const yaml = createRequire(require.resolve('electron-updater'))('js-yaml');
const bytes = Buffer.from('installer bytes');
const name = 'survey-Setup-0.1.48.exe';
const hash = createHash('sha512').update(bytes).digest('base64');
const manifest = (extra = {}) => yaml.dump({ version: '0.1.48', files: [{ url: name, sha512: hash, size: bytes.length }], path: name, sha512: hash, ...extra });
const REPO = 'IsaiahCalvo/Survey';
const DL = `https://github.com/${REPO}/releases/download/v0.1.48`;
const release = (extra = []) => ({ repo: REPO, releaseAssets: new Map([[name, bytes.length], [`${name}.blockmap`, 8], ...extra]) });

test('the feed points at the GitHub release and keeps the verified checksums', () => {
  const result = yaml.load(publicUpdateManifest(manifest(), '0.1.48', new Map([[name, bytes]]), release()));
  assert.equal(result.files[0].url, `${DL}/${name}`);
  assert.equal(result.path, result.files[0].url);
  assert.equal(result.sha512, hash);
  assert.equal(result.files[0].size, bytes.length);
});

test('a missing, changed or wrong-version installer cannot become an update', () => {
  assert.throws(() => publicUpdateManifest(manifest(), '0.1.48', new Map(), release()), /missing/);
  assert.throws(() => publicUpdateManifest(manifest(), '0.1.48', new Map([[name, Buffer.from('changed')]]), release()), /checksum/);
  assert.throws(() => publicUpdateManifest(manifest(), '0.1.49', new Map([[name, bytes]]), release()), /version/);
  assert.throws(() => publicUpdateManifest(manifest({ path: '../secret' }), '0.1.48', new Map([[name, bytes]]), release()), /missing/);
});

test('a feed is never written for a file the GitHub release lacks or holds at another size', () => {
  const none = { repo: REPO, releaseAssets: new Map() };
  assert.throws(() => publicUpdateManifest(manifest(), '0.1.48', new Map([[name, bytes]]), none), /lacks/);
  const other = { repo: REPO, releaseAssets: new Map([[name, 1]]) };
  assert.throws(() => publicUpdateManifest(manifest(), '0.1.48', new Map([[name, bytes]]), other), /different size/);
});

test('public incidents contain only a fixed kind, state and dates', () => {
  const result = publicIncident({ title: 'Alert: deploy failed: secret customer name', body: 'private log', user: { email: 'private@example.test' }, html_url: 'private url', state: 'open', created_at: '2026-11-11T12:00:00Z' });
  assert.deepEqual(result, { kind: 'update', state: 'open', created_at: '2026-11-11T12:00:00Z', closed_at: null });
  assert.equal(publicIncident({ title: 'surveytool.app is down' }).kind, 'outage');
});

test('publisher only writes the feeds and status.json; installers and APKs can no longer go to Supabase', async () => {
  let calls = 0;
  const store = await distributionStore({ SUPABASE_SERVICE_ROLE_KEY: 'test' }, async () => { calls++; return new Response('{}'); });
  for (const path of ['documents/private.pdf', '../secret', 'desktop/v0.1.48/customer.pdf', `desktop/v0.1.48/${name}`,
    `desktop/v0.1.48/${name}.blockmap`, 'android/survey-stable.apk', 'android/secret.apk', 'status.json/../secret']) {
    await assert.rejects(store.put(path, bytes), /allowlist/);
  }
  assert.equal(calls, 0);
  await store.put('desktop/latest.yml', 'feed', 'text/yaml', true);
  await store.put('desktop/latest-mac.yml', 'feed', 'text/yaml', true);
  await store.put('status.json', '{}', 'application/json', true);
  assert.equal(calls, 3);
});

test('a late release job cannot replace a newer public update feed', () => {
  assert.doesNotThrow(() => assertFeedVersion('0.1.47', '0.1.48'));
  assert.doesNotThrow(() => assertFeedVersion('0.1.48', '0.1.48'));
  assert.throws(() => assertFeedVersion('0.2.0', '0.1.48'), /newer/);
  assert.throws(() => assertFeedVersion('bad', '0.1.48'), /invalid/);
});

test('default NSIS installer names with spaces resolve to the safe GitHub name', () => {
  const windowsName = 'survey Setup 0.1.48.exe';
  const info = { version: '0.1.48', files: [{ url: windowsName, sha512: hash, size: bytes.length }], path: windowsName, sha512: hash };
  const result = yaml.load(publicUpdateManifest(yaml.dump(info), '0.1.48', new Map([[windowsName, bytes]]), release()));
  assert.equal(result.files[0].url, `${DL}/${name}`);
  assert.equal(result.path, `${DL}/${name}`);
});

const fakeGithub = (assets) => async (url) => {
  if (String(url).startsWith('https://api.github.com/')) {
    return Response.json({ id: 1, upload_url: 'https://uploads.github.com/x{?name}', assets: assets.map(([n, size]) => ({ name: n, size })) });
  }
  return new Response('{}', { status: 404 }); // no current feed yet
};

test('NSIS directory publishing writes only the feed, pointing at the release electron-builder filled', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'survey-public-downloads-'));
  try {
    const localName = 'survey Setup 0.1.48.exe';
    const info = { version: '0.1.48', files: [{ url: 'survey-setup-0.1.48.exe', sha512: hash, size: bytes.length }], path: localName, sha512: hash };
    await writeFile(join(dir, localName), bytes);
    await writeFile(join(dir, `${localName}.blockmap`), 'blockmap');
    await writeFile(join(dir, 'latest.yml'), yaml.dump(info));
    await writeFile(join(dir, 'private.log'), 'never publish this');
    const writes = [];
    await publishDownloads(dir, 'v0.1.48', {
      storeFactory: async () => ({ ensureBucket: async () => {}, put: async (path, body) => writes.push({ path, body }) }),
      fetcher: fakeGithub([['survey-Setup-0.1.48.exe', bytes.length], ['survey-Setup-0.1.48.exe.blockmap', 8]]),
      env: {},
      log: () => {},
    });
    assert.deepEqual(writes.map((w) => w.path), ['desktop/latest.yml']);
    const feed = yaml.load(writes[0].body);
    assert.equal(feed.files[0].url, `${DL}/survey-Setup-0.1.48.exe`);
    assert.equal(feed.path, `${DL}/survey-Setup-0.1.48.exe`);
    assert.throws(() => publicUpdateManifest(yaml.dump({ ...info, files: [{ ...info.files[0], sha512: 'different' }] }), '0.1.48', new Map([[localName, bytes]]), release()), /missing/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('publishing stops before any write when the GitHub release is missing a file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'survey-public-downloads-'));
  try {
    await writeFile(join(dir, name), bytes);
    await writeFile(join(dir, 'latest.yml'), manifest());
    const writes = [];
    await assert.rejects(publishDownloads(dir, 'v0.1.48', {
      storeFactory: async () => ({ ensureBucket: async () => {}, put: async (path) => writes.push(path) }),
      fetcher: fakeGithub([]), env: {}, log: () => {},
    }), /lacks/);
    assert.deepEqual(writes, []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('Android tags write nothing to Supabase: the APK is on its GitHub release', async () => {
  let made = false;
  await publishDownloads('.', 'app-stable', { storeFactory: async () => { made = true; return {}; }, log: () => {} });
  assert.equal(made, false);
});
