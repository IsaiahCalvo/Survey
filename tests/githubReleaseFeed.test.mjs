// KAL-944: installers and APKs are served from GitHub Releases; the update
// feeds in Supabase point at them (scripts/lib/github-release-feed.mjs), and
// the prune never deletes a Supabase copy a feed still names
// (scripts/lib/installer-prune.mjs). No node_modules needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  androidApkUrl, desktopTag, feedFileName, feedServedFromReleases, fetchReleaseAssets, pointFeedAtRelease, releaseAssetFor,
  releaseAssetUrl, releasesRepo,
} from '../scripts/lib/github-release-feed.mjs';
import { bucketPathsNamedByFeeds, planPrune } from '../scripts/lib/installer-prune.mjs';

const REPO = 'IsaiahCalvo/Survey';
const BASE = 'https://cvamwtpsuvxvjdnotbeg.supabase.co/storage/v1/object/public/app-public';
const DL = `https://github.com/${REPO}/releases/download`;

// The live 0.1.49 feeds as the Supabase copy wrote them (relative urls).
const windowsFeed = () => ({
  version: '0.1.49',
  files: [{ url: 'v0.1.49/survey Setup 0.1.49.exe', sha512: 'WIN', size: 471248625 }],
  path: 'v0.1.49/survey Setup 0.1.49.exe',
  sha512: 'WIN',
  releaseDate: '2026-12-16T18:20:59.948Z',
});
const macFeed = () => ({
  version: '0.1.49',
  files: [
    { url: 'v0.1.49/survey-0.1.49-arm64-mac.zip', sha512: 'ZIP', size: 516704453 },
    { url: 'v0.1.49/survey-0.1.49-arm64.dmg', sha512: 'DMG', size: 532583384 },
  ],
  path: 'v0.1.49/survey-0.1.49-arm64-mac.zip',
  sha512: 'ZIP',
});
// What GitHub release v0.1.49 holds.
const release = () => new Map([
  ['survey-Setup-0.1.49.exe', 471248625],
  ['survey-Setup-0.1.49.exe.blockmap', 493081],
  ['survey-0.1.49-arm64-mac.zip', 516704453],
  ['survey-0.1.49-arm64-mac.zip.blockmap', 536920],
  ['survey-0.1.49-arm64.dmg', 532583384],
  ['latest.yml', 344],
  ['latest-mac.yml', 660],
]);

// electron-updater 6.8.11 resolves a feed file with new URL(url, feedBase)
// (out/util.js:19, newUrlFromBase); its blockmap is url + '.blockmap', and the
// installed version's is the same url with the version swapped
// (out/providers/Provider.js:22, getBlockMapFiles).
const resolveLikeElectronUpdater = (url) => new URL(url, new URL(`${BASE}/desktop/`)).href;
const blockMapsLikeElectronUpdater = (url, oldVersion, newVersion) => {
  const u = new URL(url);
  return [`${u.origin}${u.pathname.replaceAll(newVersion, oldVersion)}.blockmap`, `${u.origin}${u.pathname}.blockmap`];
};

test('feed files point at the GitHub release and keep their checksums and sizes', () => {
  const info = pointFeedAtRelease(windowsFeed(), { repo: REPO, tag: 'v0.1.49', assets: release() });
  assert.equal(info.files[0].url, `${DL}/v0.1.49/survey-Setup-0.1.49.exe`);
  assert.equal(info.path, info.files[0].url);
  assert.equal(info.files[0].sha512, 'WIN');
  assert.equal(info.files[0].size, 471248625);
  assert.equal(info.releaseDate, '2026-12-16T18:20:59.948Z');
  const mac = pointFeedAtRelease(macFeed(), { repo: REPO, tag: 'v0.1.49', assets: release() });
  assert.deepEqual(mac.files.map((f) => f.url), [`${DL}/v0.1.49/survey-0.1.49-arm64-mac.zip`, `${DL}/v0.1.49/survey-0.1.49-arm64.dmg`]);
  assert.ok(feedServedFromReleases(info, REPO) && feedServedFromReleases(mac, REPO));
  assert.equal(feedServedFromReleases(windowsFeed(), REPO), false);
});

test('an installed app resolves the absolute urls unchanged, blockmaps included', () => {
  const info = pointFeedAtRelease(windowsFeed(), { repo: REPO, tag: 'v0.1.49', assets: release() });
  const url = resolveLikeElectronUpdater(info.files[0].url);
  assert.equal(url, `${DL}/v0.1.49/survey-Setup-0.1.49.exe`);
  assert.deepEqual(blockMapsLikeElectronUpdater(url, '0.1.48', '0.1.49'), [
    `${DL}/v0.1.48/survey-Setup-0.1.48.exe.blockmap`,
    `${DL}/v0.1.49/survey-Setup-0.1.49.exe.blockmap`,
  ]);
  // The old relative feed went to Supabase.
  assert.ok(resolveLikeElectronUpdater(windowsFeed().files[0].url).startsWith(`${BASE}/desktop/v0.1.49/`));
});

test('a feed never names a file the release lacks or holds at another size', () => {
  const missing = release();
  missing.delete('survey-0.1.49-arm64.dmg');
  assert.throws(() => pointFeedAtRelease(macFeed(), { repo: REPO, tag: 'v0.1.49', assets: missing }), /lacks survey-0.1.49-arm64.dmg/);
  const resized = release();
  resized.set('survey-Setup-0.1.49.exe', 5);
  assert.throws(() => pointFeedAtRelease(windowsFeed(), { repo: REPO, tag: 'v0.1.49', assets: resized }), /different size/);
  assert.throws(() => pointFeedAtRelease(windowsFeed(), { repo: REPO, tag: 'v0.1.48', assets: release() }), /tag differs/);
  assert.throws(() => pointFeedAtRelease({ version: '0.1.49', files: [] }, { repo: REPO, tag: 'v0.1.49', assets: release() }), /no files/);
});

test('electron-builder names: spaces become dashes, case may differ, path follows the matching file', () => {
  assert.equal(releaseAssetFor('survey Setup 0.1.49.exe', release()), 'survey-Setup-0.1.49.exe');
  assert.equal(releaseAssetFor('survey-setup-0.1.49.exe', release()), 'survey-Setup-0.1.49.exe');
  assert.equal(releaseAssetFor('other.exe', release()), null);
  const feed = { ...windowsFeed(), path: 'survey Setup 0.1.49 local.exe' };
  assert.equal(pointFeedAtRelease(feed, { repo: REPO, tag: 'v0.1.49', assets: release() }).path, `${DL}/v0.1.49/survey-Setup-0.1.49.exe`);
});

test('urls and names are checked before they are built', () => {
  assert.equal(desktopTag('0.1.49'), 'v0.1.49');
  assert.throws(() => desktopTag('0.1'), /X\.Y\.Z/);
  assert.equal(androidApkUrl(REPO, 'stable'), `${DL}/app-stable/survey-stable.apk`);
  assert.equal(androidApkUrl(REPO, 'nightly'), `${DL}/app-nightly/survey-nightly.apk`);
  assert.throws(() => androidApkUrl(REPO, 'beta'), /stable or nightly/);
  assert.throws(() => releaseAssetUrl(REPO, 'v1.0.0', '../x'), /names/);
  assert.throws(() => releaseAssetUrl('a/b/c', 'v1.0.0', 'x'), /repo/);
  assert.equal(feedFileName(`${DL}/v0.1.49/survey-Setup-0.1.49.exe`), 'survey-Setup-0.1.49.exe');
  assert.equal(feedFileName('v0.1.49/survey%20Setup%200.1.49.exe'), 'survey Setup 0.1.49.exe');
  assert.throws(() => feedFileName('v0.1.49/..'), /unsafe/);
  assert.equal(releasesRepo({}), REPO);
  assert.equal(releasesRepo({ SURVEY_RELEASES_REPO: 'kalvoe/survey-releases' }), 'kalvoe/survey-releases');
  assert.throws(() => releasesRepo({ SURVEY_RELEASES_REPO: 'nope' }), /owner\/repo/);
});

test('release assets are read from the GitHub API, a missing release is null', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push([url, options.headers.Authorization]);
    if (url.endsWith('/v9.9.9')) return new Response('{}', { status: 404 });
    return Response.json({ id: 7, upload_url: 'https://uploads.github.com/repos/x/y/releases/7/assets{?name,label}', assets: [{ name: 'a.exe', size: 3 }] });
  };
  const found = await fetchReleaseAssets(REPO, 'v0.1.49', { fetcher, token: 't' });
  assert.deepEqual([...found.assets], [['a.exe', 3]]);
  assert.equal(found.uploadUrl, 'https://uploads.github.com/repos/x/y/releases/7/assets');
  assert.equal(await fetchReleaseAssets(REPO, 'v9.9.9', { fetcher }), null);
  assert.equal(calls[0][1], 'Bearer t');
  assert.equal(calls[1][1], undefined);
});

test('prune keeps every Supabase file a feed still names, and its blockmap', () => {
  const named = bucketPathsNamedByFeeds([windowsFeed(), macFeed()], BASE);
  const objects = [
    { path: 'desktop/latest.yml', size: 1 },
    { path: 'desktop/latest-mac.yml', size: 1 },
    { path: 'status.json', size: 1 },
    { path: 'desktop/v0.1.49/survey Setup 0.1.49.exe', size: 471 },
    { path: 'desktop/v0.1.49/survey Setup 0.1.49.exe.blockmap', size: 1 },
    { path: 'desktop/v0.1.49/survey-0.1.49-arm64.dmg', size: 532 },
    { path: 'desktop/v0.1.48/survey Setup 0.1.48.exe', size: 428 },
    { path: 'android/survey-stable.apk', size: 32 },
  ];
  const plan = planPrune(objects, named);
  assert.deepEqual(plan.remove.map((o) => o.path), ['desktop/v0.1.48/survey Setup 0.1.48.exe']);
  assert.equal(plan.bytes, 428);
});

test('once the feeds point at GitHub every Supabase installer can go; APKs only on request and only if GitHub has them', () => {
  const feeds = [windowsFeed(), macFeed()].map((feed) => pointFeedAtRelease(feed, { repo: REPO, tag: 'v0.1.49', assets: release() }));
  const named = bucketPathsNamedByFeeds(feeds, BASE);
  assert.equal(named.size, 0);
  const objects = [
    { path: 'desktop/latest.yml', size: 1 },
    { path: 'desktop/v0.1.49/survey Setup 0.1.49.exe', size: 471 },
    { path: 'desktop/v0.1.49/survey-0.1.49-arm64-mac.zip', size: 516 },
    { path: 'android/survey-stable.apk', size: 32 },
    { path: 'android/survey-nightly.apk', size: 32 },
    { path: 'status.json', size: 1 },
  ];
  assert.deepEqual(planPrune(objects, named).remove.map((o) => o.path),
    ['desktop/v0.1.49/survey Setup 0.1.49.exe', 'desktop/v0.1.49/survey-0.1.49-arm64-mac.zip']);
  const withAndroid = planPrune(objects, named, { removeAndroid: true, androidOnGithub: new Set(['survey-stable.apk']) });
  assert.deepEqual(withAndroid.remove.map((o) => o.path).filter((p) => p.startsWith('android/')), ['android/survey-stable.apk']);
  assert.ok(withAndroid.keep.some((o) => o.path === 'desktop/latest.yml') && withAndroid.keep.some((o) => o.path === 'status.json'));
});

test('prune refuses to guess when a feed is missing or empty', () => {
  assert.throws(() => bucketPathsNamedByFeeds([windowsFeed(), null], BASE), /missing or empty/);
  assert.throws(() => bucketPathsNamedByFeeds([{ version: '0.1.49', files: [] }], BASE), /missing or empty/);
  assert.throws(() => bucketPathsNamedByFeeds([{ version: '0.1.49', files: [{ sha512: 'x' }] }], BASE), /no url/);
  // An absolute url to the Supabase bucket still counts as linked.
  const absolute = { ...windowsFeed(), files: [{ url: `${BASE}/desktop/v0.1.47/a.exe`, sha512: 'x' }], path: undefined };
  assert.ok(bucketPathsNamedByFeeds([absolute], BASE).has('desktop/v0.1.47/a.exe'));
});
