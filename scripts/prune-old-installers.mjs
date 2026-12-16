#!/usr/bin/env node
// Deletes installer and APK copies from Supabase's app-public bucket that
// nothing links to any more (.github/workflows/prune-old-installers.yml).
//
//   SUPABASE_ACCESS_TOKEN=... node scripts/prune-old-installers.mjs              # list only
//   SUPABASE_ACCESS_TOKEN=... node scripts/prune-old-installers.mjs --apply      # delete
//   ... --remove-android                                                          # also the APKs
//
// Kept, always: the two update feeds, status.json, every file the live feeds
// name and its .blockmap. An APK goes only with --remove-android and only when
// the GitHub release (app-stable / app-nightly) holds it. When a feed points
// at GitHub, every url in it must answer there first, or nothing is deleted.
// Deletes go through the Storage API, which removes the bytes.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { BUCKET, PROJECT, PUBLIC_BASE, serviceRoleKey } from './lib/public-distribution.mjs';
import { bucketPathsNamedByFeeds, planPrune } from './lib/installer-prune.mjs';
import { fetchReleaseAssets, releasesRepo } from './lib/github-release-feed.mjs';

const require = createRequire(import.meta.url);
const yaml = createRequire(require.resolve('electron-updater'))('js-yaml');

async function readFeed(name, fetcher) {
  const response = await fetcher(`${PUBLIC_BASE}/desktop/${name}?check=${Date.now()}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Could not read the ${name} feed (${response.status}); refusing to delete anything`);
  return yaml.load(await response.text());
}

async function assertGithubUrlsAnswer(feeds, fetcher) {
  for (const feed of feeds) {
    for (const url of [...feed.files.map((f) => f.url), feed.path].filter(Boolean)) {
      if (!String(url).startsWith('https://github.com/')) continue;
      const response = await fetcher(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(30_000) });
      if (![200, 301, 302, 307, 308].includes(response.status)) {
        throw new Error(`A feed file does not answer on GitHub (${response.status}); refusing to delete anything`);
      }
    }
  }
}

export async function pruneInstallers({ apply = false, removeAndroid = false, env = process.env, fetcher = fetch, log = console.log } = {}) {
  const feeds = [await readFeed('latest.yml', fetcher), await readFeed('latest-mac.yml', fetcher)];
  log(`Feeds name: Windows ${feeds[0]?.version}, Mac ${feeds[1]?.version}`);
  const named = bucketPathsNamedByFeeds(feeds, PUBLIC_BASE);
  await assertGithubUrlsAnswer(feeds, fetcher);

  const key = await serviceRoleKey(env, fetcher);
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const storage = `https://${PROJECT}.supabase.co/storage/v1`;
  const list = async (prefix) => {
    const found = [];
    for (let offset = 0; ; offset += 1000) {
      const response = await fetcher(`${storage}/object/list/${BUCKET}`, {
        method: 'POST', headers, body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
      });
      if (!response.ok) throw new Error(`Storage list failed (${response.status})`);
      const page = await response.json();
      for (const item of page) {
        const path = `${prefix}/${item.name}`;
        if (item.id == null) found.push(...await list(path));
        else found.push({ path, size: Number(item.metadata?.size) || 0 });
      }
      if (page.length < 1000) return found;
    }
  };
  const objects = [...await list('desktop'), ...await list('android')];

  const androidOnGithub = new Set();
  if (removeAndroid) {
    const repo = releasesRepo(env);
    for (const channel of ['stable', 'nightly']) {
      const release = await fetchReleaseAssets(repo, `app-${channel}`, { fetcher, token: env.GH_TOKEN || env.GITHUB_TOKEN });
      const name = `survey-${channel}.apk`;
      if (release?.assets.get(name) > 0) androidOnGithub.add(name);
    }
  }

  const plan = planPrune(objects, named, { removeAndroid, androidOnGithub });
  for (const object of plan.remove) log(`  ${object.path}  ${object.size} bytes`);
  log(`Kept ${plan.keep.length} files; ${plan.remove.length} files (${(plan.bytes / 1e9).toFixed(2)} GB) nothing links to.`);
  if (!plan.remove.length) return plan;
  if (!apply) {
    log('Dry run: nothing deleted. Run again with --apply (dry_run off) to delete them.');
    return plan;
  }
  const paths = plan.remove.map((object) => object.path);
  for (let i = 0; i < paths.length; i += 100) {
    const response = await fetcher(`${storage}/object/${BUCKET}`, {
      method: 'DELETE', headers, body: JSON.stringify({ prefixes: paths.slice(i, i + 100) }),
    });
    if (!response.ok) throw new Error(`Delete failed (${response.status})`);
  }
  log(`Deleted ${paths.length} files.`);
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = new Set(process.argv.slice(2));
  pruneInstallers({ apply: args.has('--apply'), removeAndroid: args.has('--remove-android') })
    .catch((error) => { console.error(error.message); process.exitCode = 1; });
}
