// The one-off move of the live installers and APKs to GitHub Releases
// (scripts/move-installers-to-github.mjs, KAL-944), against fakes of the
// public Supabase bucket and GitHub. It never deletes and only rewrites the
// feeds with --apply, after every file is on GitHub with the same checksum.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { moveInstallers } from '../scripts/move-installers-to-github.mjs';
import { PUBLIC_BASE } from '../scripts/lib/public-distribution.mjs';

const require = createRequire(import.meta.url);
const yaml = createRequire(require.resolve('electron-updater'))('js-yaml');
const REPO = 'IsaiahCalvo/Survey';
const DL = `https://github.com/${REPO}/releases/download`;

const winFeed = yaml.dump({
  version: '0.1.49',
  files: [{ url: 'v0.1.49/survey Setup 0.1.49.exe', sha512: 'WIN', size: 3 }],
  path: 'v0.1.49/survey Setup 0.1.49.exe', sha512: 'WIN',
});
const macFeed = yaml.dump({
  version: '0.1.49',
  files: [{ url: 'v0.1.49/survey-0.1.49-arm64-mac.zip', sha512: 'ZIP', size: 4 }],
  path: 'v0.1.49/survey-0.1.49-arm64-mac.zip', sha512: 'ZIP',
});

function world({ githubSums = { 'survey-Setup-0.1.49.exe': 'WIN', 'survey-0.1.49-arm64-mac.zip': 'ZIP' }, missing = [] } = {}) {
  const feeds = { 'latest.yml': winFeed, 'latest-mac.yml': macFeed };
  const assets = new Map([
    ['survey-Setup-0.1.49.exe', 3], ['survey-Setup-0.1.49.exe.blockmap', 1],
    ['survey-0.1.49-arm64-mac.zip', 4], ['survey-0.1.49-arm64-mac.zip.blockmap', 1],
    ['latest.yml', 1], ['latest-mac.yml', 1],
  ].filter(([n]) => !missing.includes(n)));
  const uploads = [];
  const deletes = [];
  const fetcher = async (input, init = {}) => {
    const url = String(input);
    const method = init.method || 'GET';
    if (method === 'DELETE') deletes.push(url);
    if (url.startsWith(`${PUBLIC_BASE}/desktop/latest`)) return new Response(feeds[url.split('/').pop().split('?')[0]]);
    if (url.startsWith(`${PUBLIC_BASE}/android/`)) return new Response(method === 'HEAD' ? null : 'apk', { headers: { 'content-length': '3' } });
    if (url.startsWith(`${PUBLIC_BASE}/desktop/v0.1.49/`)) return new Response('abc', { headers: { 'content-length': '3' } });
    if (url.startsWith('https://api.github.com/repos/IsaiahCalvo/Survey/releases/tags/')) {
      const tag = decodeURIComponent(url.split('/').pop());
      const list = tag === 'v0.1.49' ? [...assets] : [[`survey-${tag.slice(4)}.apk`, 3]];
      return Response.json({ id: 1, upload_url: 'https://uploads.github.com/repos/x/releases/1/assets{?name,label}', assets: list.map(([name, size]) => ({ name, size })) });
    }
    if (url.startsWith(`${DL}/v0.1.49/latest`)) {
      const files = Object.entries(githubSums).filter(([n]) => (url.endsWith('latest.yml') ? n.endsWith('.exe') : n.endsWith('.zip')));
      return new Response(yaml.dump({ version: '0.1.49', files: files.map(([n, sha512]) => ({ url: n, sha512 })) }));
    }
    if (url.startsWith('https://uploads.github.com/')) {
      uploads.push(new URL(url).searchParams.get('name'));
      await new Response(init.body).arrayBuffer();
      return Response.json({}, { status: 201 });
    }
    throw new Error(`unexpected ${method} ${url}`);
  };
  const writes = [];
  const storeFactory = async () => ({ put: async (path, body) => writes.push({ path, body }) });
  return { fetcher, writes, uploads, deletes, storeFactory, feeds };
}

test('dry run checks every file and prints the new feeds without writing or copying', async () => {
  const w = world();
  const plan = await moveInstallers({ fetcher: w.fetcher, storeFactory: w.storeFactory, env: { GH_TOKEN: 't' }, log: () => {} });
  assert.deepEqual(w.writes, []);
  assert.deepEqual(w.uploads, []);
  const win = yaml.load(plan.feeds.find((f) => f.name === 'latest.yml').next);
  assert.equal(win.files[0].url, `${DL}/v0.1.49/survey-Setup-0.1.49.exe`);
  assert.equal(win.path, `${DL}/v0.1.49/survey-Setup-0.1.49.exe`);
  assert.equal(win.files[0].sha512, 'WIN');
});

test('--apply rewrites both feeds and deletes nothing', async () => {
  const w = world();
  await moveInstallers({ apply: true, fetcher: w.fetcher, storeFactory: w.storeFactory, env: { GH_TOKEN: 't' }, log: () => {} });
  assert.deepEqual(w.writes.map((x) => x.path), ['desktop/latest.yml', 'desktop/latest-mac.yml']);
  assert.equal(yaml.load(w.writes[1].body).files[0].url, `${DL}/v0.1.49/survey-0.1.49-arm64-mac.zip`);
  assert.deepEqual(w.deletes, []);
});

test('a GitHub file with another checksum stops everything before any write', async () => {
  const w = world({ githubSums: { 'survey-Setup-0.1.49.exe': 'OTHER', 'survey-0.1.49-arm64-mac.zip': 'ZIP' } });
  await assert.rejects(moveInstallers({ apply: true, fetcher: w.fetcher, storeFactory: w.storeFactory, env: { GH_TOKEN: 't' }, log: () => {} }), /feeds were not changed/);
  assert.deepEqual(w.writes, []);
});

test('a file GitHub lacks is copied from Supabase with --apply, and blocks the feed in a dry run', async () => {
  const dry = world({ missing: ['survey-Setup-0.1.49.exe.blockmap'] });
  const plan = await moveInstallers({ fetcher: dry.fetcher, storeFactory: dry.storeFactory, env: { GH_TOKEN: 't' }, log: () => {} });
  assert.deepEqual(plan.copied, ['survey-Setup-0.1.49.exe.blockmap']);
  assert.deepEqual(dry.uploads, []);
  const w = world({ missing: ['survey-Setup-0.1.49.exe.blockmap'] });
  await moveInstallers({ apply: true, fetcher: w.fetcher, storeFactory: w.storeFactory, env: { GH_TOKEN: 't' }, log: () => {} });
  assert.deepEqual(w.uploads, ['survey-Setup-0.1.49.exe.blockmap']);
  assert.equal(w.writes.length, 2);
});

test('--apply needs a GitHub token', async () => {
  const w = world();
  await assert.rejects(moveInstallers({ apply: true, fetcher: w.fetcher, storeFactory: w.storeFactory, env: { PATH: '' }, log: () => {} }), /GH_TOKEN/);
});
