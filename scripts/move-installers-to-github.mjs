#!/usr/bin/env node
// One-off (KAL-944): serve the live desktop installers and the Android APKs
// from GitHub Releases instead of Supabase's app-public bucket, then point the
// two update feeds in Supabase at them (docs/STORAGE-COSTS.md).
//
//   node scripts/move-installers-to-github.mjs                    # dry run: check and print, change nothing
//   node scripts/move-installers-to-github.mjs --verify-bytes     # also hash every GitHub file (free downloads)
//   GH_TOKEN=... SUPABASE_ACCESS_TOKEN=... node scripts/move-installers-to-github.mjs --apply
//
// For each file a live feed names (and its .blockmap), and for each APK:
//   - GitHub already has it at the same size: kept. Its checksum must match
//     the feed's, checked against the release's own latest*.yml, or by hashing
//     the file with --verify-bytes. A mismatch stops everything.
//   - GitHub lacks it: with --apply, copied from the public Supabase url into
//     the release (one download from Supabase), hashed on the way.
// Then, with --apply, desktop/latest.yml and desktop/latest-mac.yml are
// rewritten so each file url is the absolute GitHub download url. The script
// never deletes anything, in Supabase or on GitHub; the Supabase copies go
// later with the "Prune old installers" workflow.
//
// Needs node_modules (js-yaml from electron-updater). GH_TOKEN (or `gh auth
// token`) must be able to write releases for --apply; SUPABASE_ACCESS_TOKEN or
// SUPABASE_SERVICE_ROLE_KEY writes the feeds. SURVEY_RELEASES_REPO overrides
// the repo (default IsaiahCalvo/Survey).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { PUBLIC_BASE, distributionStore } from './lib/public-distribution.mjs';
import {
  desktopTag, feedFileName, feedServedFromReleases, fetchReleaseAssets, pointFeedAtRelease, releaseAssetFor, releasesRepo,
} from './lib/github-release-feed.mjs';

const require = createRequire(import.meta.url);
const yaml = createRequire(require.resolve('electron-updater'))('js-yaml');

const FEEDS = ['latest.yml', 'latest-mac.yml'];

function githubToken(env) {
  if (env.GH_TOKEN || env.GITHUB_TOKEN) return env.GH_TOKEN || env.GITHUB_TOKEN;
  try {
    return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

const safeName = (name) => name.replace(/ /g, '-');

async function sha512Of(response) {
  const hash = createHash('sha512');
  const reader = response.body.getReader();
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    hash.update(value);
  }
  return { sha512: hash.digest('base64'), size };
}

/** The release's own feed files, which hold electron-builder's checksum for each name. */
async function releaseChecksums(repo, tag, release, fetcher) {
  const sums = new Map();
  for (const feed of FEEDS) {
    if (!release.assets.has(feed)) continue;
    const response = await fetcher(`https://github.com/${repo}/releases/download/${tag}/${feed}`, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) continue;
    const info = yaml.load(await response.text());
    for (const file of info?.files ?? []) sums.set(feedFileName(file.url), file.sha512);
  }
  return sums;
}

async function uploadAsset(release, name, response, token, fetcher) {
  const length = response.headers.get('content-length');
  if (!length) throw new Error(`Supabase gave no size for ${name}`);
  const hash = createHash('sha512');
  const tee = new TransformStream({ transform(chunk, controller) { hash.update(chunk); controller.enqueue(chunk); } });
  const upload = await fetcher(`${release.uploadUrl}?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json',
      'Content-Type': 'application/octet-stream', 'Content-Length': length,
    },
    body: response.body.pipeThrough(tee),
    duplex: 'half',
    signal: AbortSignal.timeout(3_600_000),
  });
  if (!upload.ok) throw new Error(`GitHub upload of ${name} failed (${upload.status})`);
  release.assets.set(name, Number(length));
  return hash.digest('base64');
}

export async function moveInstallers({
  apply = false, verifyBytes = false, env = process.env, fetcher = fetch, log = console.log, storeFactory = distributionStore,
} = {}) {
  const repo = releasesRepo(env);
  const token = githubToken(env);
  if (apply && !token) throw new Error('--apply needs GH_TOKEN (or a signed-in gh) that can write releases');
  const problems = [];
  const plan = { copied: [], present: [], feeds: [] };

  // Desktop: every file each live feed names, plus its blockmap.
  for (const feedName of FEEDS) {
    const feedUrl = `${PUBLIC_BASE}/desktop/${feedName}`;
    const response = await fetcher(`${feedUrl}?check=${Date.now()}`, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Could not read ${feedName} (${response.status})`);
    const text = await response.text();
    const info = yaml.load(text);
    const tag = desktopTag(info.version);
    if (feedServedFromReleases(info, repo)) {
      log(`${feedName}: already points at GitHub release ${tag}`);
      plan.feeds.push({ name: feedName, unchanged: true });
      continue;
    }
    const release = await fetchReleaseAssets(repo, tag, { fetcher, token });
    if (!release) throw new Error(`GitHub release ${tag} does not exist. Publish it (release.yml) before moving the feed.`);
    const sums = await releaseChecksums(repo, tag, release, fetcher);
    const files = new Map();
    for (const file of [...info.files, ...(info.path ? [{ url: info.path, sha512: info.sha512 }] : [])]) {
      const href = new URL(file.url, `${PUBLIC_BASE}/desktop/`).href;
      if (!files.has(href)) files.set(href, file);
    }
    for (const [sourceUrl, file] of files) {
      const name = feedFileName(file.url);
      for (const [source, wantName, sha512, size] of [
        [sourceUrl, name, file.sha512, file.size],
        [`${sourceUrl}.blockmap`, `${name}.blockmap`, null, undefined],
      ]) {
        const asset = releaseAssetFor(wantName, release.assets, size);
        if (asset) {
          plan.present.push(asset);
          if (!sha512) continue;
          let theirs = sums.get(asset);
          if (verifyBytes || !theirs) {
            const download = await fetcher(`https://github.com/${repo}/releases/download/${tag}/${asset}`, { signal: AbortSignal.timeout(3_600_000) });
            if (!download.ok) { problems.push(`${asset}: GitHub answered ${download.status}`); continue; }
            theirs = (await sha512Of(download)).sha512;
          }
          if (theirs !== sha512) problems.push(`${asset}: GitHub holds different bytes than the feed's checksum`);
          continue;
        }
        const target = safeName(wantName);
        if (!apply) {
          log(`  would copy ${target} from Supabase into release ${tag}`);
          plan.copied.push(target);
          if (sha512) problems.push(`${target}: not on GitHub yet; run with --apply to copy it before the feed can move`);
          continue;
        }
        const download = await fetcher(source, { signal: AbortSignal.timeout(3_600_000) });
        if (!download.ok) {
          if (sha512) problems.push(`${wantName}: Supabase answered ${download.status}`);
          else log(`  no ${wantName} in Supabase; differential updates fall back to a full download`);
          await download.body?.cancel();
          continue;
        }
        const copiedSha = await uploadAsset(release, target, download, token, fetcher);
        if (sha512 && copiedSha !== sha512) problems.push(`${target}: copied bytes differ from the feed's checksum`);
        log(`  copied ${target} into release ${tag}`);
        plan.copied.push(target);
      }
    }
    const next = yaml.dump(pointFeedAtRelease(info, { repo, tag, assets: release.assets }));
    plan.feeds.push({ name: feedName, text, next });
  }

  // Android: the rolling releases app-stable / app-nightly.
  for (const channel of ['stable', 'nightly']) {
    const name = `survey-${channel}.apk`;
    const tag = `app-${channel}`;
    const source = `${PUBLIC_BASE}/android/${name}`;
    const head = await fetcher(source, { method: 'HEAD', signal: AbortSignal.timeout(30_000) });
    const release = await fetchReleaseAssets(repo, tag, { fetcher, token });
    const onGithub = release?.assets.get(name);
    if (onGithub > 0) {
      const supabaseSize = head.ok ? Number(head.headers.get('content-length')) : null;
      log(`${name}: on GitHub release ${tag} (${onGithub} bytes${supabaseSize && supabaseSize !== onGithub ? `; Supabase copy is ${supabaseSize} bytes, GitHub's build is kept` : ''})`);
      plan.present.push(name);
      continue;
    }
    if (!head.ok) { log(`${name}: in neither place; mobile-app-builds.yml makes it on the next deploy`); continue; }
    if (!release) { problems.push(`${name}: GitHub release ${tag} does not exist; run mobile-app-builds.yml`); continue; }
    if (!apply) { log(`  would copy ${name} from Supabase into release ${tag}`); plan.copied.push(name); continue; }
    const download = await fetcher(source, { signal: AbortSignal.timeout(600_000) });
    if (!download.ok) { problems.push(`${name}: Supabase answered ${download.status}`); continue; }
    await uploadAsset(release, name, download, token, fetcher);
    log(`  copied ${name} into release ${tag}`);
    plan.copied.push(name);
  }

  if (problems.length) {
    for (const problem of problems) log(`PROBLEM ${problem}`);
    throw new Error(`${problems.length} problem(s); the feeds were not changed`);
  }

  const changes = plan.feeds.filter((feed) => !feed.unchanged);
  for (const feed of changes) log(`\n--- desktop/${feed.name} would become:\n${feed.next}`);
  if (!apply) {
    log('Dry run: nothing copied, nothing written. Run with --apply to do it.');
    return plan;
  }
  if (changes.length) {
    const store = await storeFactory(env, fetcher);
    for (const feed of changes) {
      // A release that ran meanwhile wins: never overwrite a feed we did not read.
      const now = await fetcher(`${PUBLIC_BASE}/desktop/${feed.name}?check=${Date.now()}`, { signal: AbortSignal.timeout(30_000) });
      if (!now.ok || await now.text() !== feed.text) throw new Error(`desktop/${feed.name} changed while this ran; run it again`);
      await store.put(`desktop/${feed.name}`, feed.next, 'text/yaml', true);
      log(`Wrote desktop/${feed.name}`);
    }
  }
  log('Done. Nothing was deleted. Check an installed app updates, then run "Prune old installers".');
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = new Set(process.argv.slice(2));
  moveInstallers({ apply: args.has('--apply'), verifyBytes: args.has('--verify-bytes') })
    .catch((error) => { console.error(error.message); process.exitCode = 1; });
}
