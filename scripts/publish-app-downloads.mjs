import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { distributionStore, PUBLIC_BASE } from './lib/public-distribution.mjs';
import { desktopTag, fetchReleaseAssets, pointFeedAtRelease, releasesRepo } from './lib/github-release-feed.mjs';

// Use electron-updater's own YAML dependency, matching the reader in the app.
const require = createRequire(import.meta.url);
const yaml = createRequire(require.resolve('electron-updater'))('js-yaml');

// Installers, blockmaps and APKs are GitHub release files (KAL-944,
// docs/STORAGE-COSTS.md): free to store and download for a public repo.
// release.yml uploads the desktop files to release vX.Y.Z and mobile-app-builds.yml uploads the APKs to app-stable /
// app-nightly. This script only writes the small update feeds into Supabase's
// app-public bucket, with every file url pointing at the GitHub release, so
// installed apps (0.1.48+, whose app-update.yml names the Supabase feed) keep
// updating without downloading a byte from Supabase.

/**
 * The public feed for one platform: checks each file the local feed names
 * against the built bytes (sha512, size) and points it at the release.
 * @param {string} text latest.yml / latest-mac.yml from dist
 * @param {string} version
 * @param {Map<string, Buffer>} assets local files by name
 * @param {{repo: string, releaseAssets: Map<string, number>}} release
 */
export function publicUpdateManifest(text, version, assets, { repo, releaseAssets }) {
  const info = yaml.load(text);
  if (info.version !== version) throw new Error('Update version differs from release version');
  if (!Array.isArray(info.files) || !info.files.length) throw new Error('Update has no files');
  for (const file of info.files) {
    if (typeof file.url !== 'string' || basename(file.url) !== file.url) throw new Error('Update file has an unsafe path');
    // electron-builder's GitHub provider changes the shared files[0].url to
    // its safe upload name, while the local file keeps its own name. Recover
    // that primary file only when both metadata checksums agree.
    const name = assets.has(file.url) ? file.url
      : file.sha512 === info.sha512 && assets.has(info.path) && basename(info.path) === info.path ? info.path : null;
    const data = assets.get(name);
    if (!data) throw new Error('Update file is missing');
    if (createHash('sha512').update(data).digest('base64') !== file.sha512) throw new Error('Update checksum differs from file');
    if (file.size !== undefined && file.size !== data.length) throw new Error('Update size differs from file');
    if (file.size === undefined) file.size = data.length;
  }
  if (!assets.has(info.path)) throw new Error('Update path is missing');
  if (createHash('sha512').update(assets.get(info.path)).digest('base64') !== info.sha512) throw new Error('Update path checksum differs from file');
  return yaml.dump(pointFeedAtRelease(info, { repo, tag: desktopTag(version), assets: releaseAssets }));
}

export function assertFeedVersion(current, next) {
  if (!/^\d+\.\d+\.\d+$/.test(current)) throw new Error('Published feed has an invalid version');
  const a = current.split('.').map(Number), b = next.split('.').map(Number);
  const first = a.findIndex((part, index) => part !== b[index]);
  if (first >= 0 && a[first] > b[first]) throw new Error('Refusing to replace a newer public update feed');
}

export async function publishDownloads(directory, tag, {
  storeFactory = distributionStore, fetcher = fetch, env = process.env, log = console.log,
} = {}) {
  if (/^app-(stable|nightly)$/.test(tag)) {
    // The APK is already on the rolling GitHub release; nothing goes to Supabase.
    log(`Android ${tag.slice(4)} APK is served from the GitHub release ${tag}; nothing to copy`);
    return;
  }
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error('Use a stable vX.Y.Z release tag');
  const version = tag.slice(1);
  const repo = releasesRepo(env);
  const names = (await readdir(directory)).filter((name) => /^survey[ -][\w. -]+\.(?:exe|dmg|zip|blockmap)$/i.test(name));
  // Since 0.1.51 the names carry no version, so releases/latest/download/<name>
  // is always a working link. The feed's own version is checked below.
  if (!names.length || names.some((name) => /\d+\.\d+\.\d+/.test(name) && !name.includes(version))) throw new Error('Missing or mismatched installer version');
  const assets = new Map(await Promise.all(names.map(async (name) => [name, await readFile(join(directory, name))])));
  const release = await fetchReleaseAssets(repo, tag, { fetcher, token: env.GH_TOKEN || env.GITHUB_TOKEN });
  if (!release) throw new Error(`GitHub release ${tag} does not exist; release.yml must fill it first`);
  const manifests = [];
  for (const name of ['latest.yml', 'latest-mac.yml']) {
    const text = await readFile(join(directory, name), 'utf8').catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
    if (text) manifests.push([name, publicUpdateManifest(text, version, assets, { repo, releaseAssets: release.assets })]);
  }
  if (!manifests.length) throw new Error('Missing update manifest');
  for (const [name] of manifests) {
    const response = await fetcher(`${PUBLIC_BASE}/desktop/${name}?check=${Date.now()}`, { signal: AbortSignal.timeout(30_000) });
    if (response.ok) assertFeedVersion(String(yaml.load(await response.text()).version), version);
    else if (response.status !== 404 && response.status !== 400) throw new Error(`Could not check current update feed (${response.status})`);
  }
  const store = await storeFactory();
  await store.ensureBucket();
  // Only the feeds go to Supabase. They are written after the release holds
  // every file, so a feed never advertises a download that is not there.
  for (const [name, data] of manifests) await store.put(`desktop/${name}`, data, 'text/yaml', true);
  log(`Published ${manifests.length} update feeds pointing at GitHub release ${tag}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  publishDownloads(process.argv[2] || 'release', process.argv[3] || process.env.GITHUB_REF_NAME)
    .catch((error) => { console.error(error.message); process.exitCode = 1; });
}
