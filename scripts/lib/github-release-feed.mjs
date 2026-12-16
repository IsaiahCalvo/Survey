// Desktop installers, blockmaps and Android APKs are served from GitHub
// Releases, which cost nothing to store or download for a public repo
// (docs/STORAGE-COSTS.md). Only the tiny update feeds (desktop/latest.yml,
// desktop/latest-mac.yml) and status.json stay in Supabase's app-public
// bucket, because installed apps (0.1.48 and later) have that feed address
// baked into their app-update.yml.
//
// electron-updater's generic provider resolves every file url in a feed with
// `new URL(fileUrl, feedBase)` (electron-updater 6.8.11, out/util.js:19,
// newUrlFromBase; called from out/providers/Provider.js:131, resolveFiles), so
// an absolute https url in the feed is used as is. Blockmaps are found by
// adding `.blockmap` to that url and, for the installed version, by swapping
// the version inside it (Provider.js:22, getBlockMapFiles), which works because
// the release tag (vX.Y.Z) carries the version too.
//
// Plain functions with no dependencies, so the tests run without node_modules.

export const RELEASES_REPO_DEFAULT = 'IsaiahCalvo/Survey';

/** The public repo whose releases hold the app files (SURVEY_RELEASES_REPO overrides). */
export function releasesRepo(env = process.env) {
  const repo = String(env?.SURVEY_RELEASES_REPO || RELEASES_REPO_DEFAULT).trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('SURVEY_RELEASES_REPO must look like owner/repo');
  return repo;
}

/** The release tag a desktop version lives under. electron-builder's GitHub publisher uses the same one. */
export const desktopTag = (version) => {
  if (!/^\d+\.\d+\.\d+$/.test(String(version))) throw new Error('Desktop version must be X.Y.Z');
  return `v${version}`;
};

export function releaseAssetUrl(repo, tag, name) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Bad releases repo');
  if (!/^[\w.-]+$/.test(tag)) throw new Error('Bad release tag');
  if (!/^[\w.-]+$/.test(name)) throw new Error('Release file names may only hold letters, digits, dot, dash and underscore');
  return `https://github.com/${repo}/releases/download/${tag}/${name}`;
}

/** Where testers download the rolling Android builds (mobile-app-builds.yml uploads them). */
export const androidApkUrl = (repo, channel) => {
  if (channel !== 'stable' && channel !== 'nightly') throw new Error('Android channel is stable or nightly');
  return releaseAssetUrl(repo, `app-${channel}`, `survey-${channel}.apk`);
};

/** The last path part of a feed url, whether relative (v0.1.49/x.exe) or absolute. */
export function feedFileName(url) {
  const text = String(url ?? '');
  if (!text) throw new Error('Update file has no url');
  const last = /^https?:\/\//.test(text) ? new URL(text).pathname.split('/').pop() : text.split('/').pop();
  const name = decodeURIComponent(last || '');
  if (!name || name === '.' || name === '..' || name.includes('\\')) throw new Error('Update file has an unsafe path');
  return name;
}

/**
 * The release asset that holds a feed file. electron-builder uploads a local
 * name with spaces ("survey Setup 0.1.48.exe") under a safe name with dashes,
 * and GitHub itself may differ in case, so try those in turn. When the feed
 * gives a size, the asset must have exactly that size.
 * @param {string} name
 * @param {Map<string, number>} assets release asset name -> size
 * @param {number} [size]
 */
export function releaseAssetFor(name, assets, size) {
  const wanted = [name, name.replace(/ /g, '-')];
  const lower = new Map([...assets.keys()].map((asset) => [asset.toLowerCase(), asset]));
  for (const candidate of wanted) {
    const asset = assets.has(candidate) ? candidate : lower.get(candidate.toLowerCase());
    if (asset === undefined) continue;
    if (size !== undefined && size !== null && Number(assets.get(asset)) !== Number(size)) {
      throw new Error(`Release file ${asset} has a different size than the update feed says`);
    }
    return asset;
  }
  return null;
}

/**
 * A copy of an electron-updater feed (parsed YAML) whose files and path point
 * at a GitHub release. Checksums are kept as they are: the caller has checked
 * them against the bytes. Throws when the release lacks a file, so a feed can
 * never advertise a download that 404s.
 * @param {any} info parsed latest.yml / latest-mac.yml
 * @param {{repo: string, tag: string, assets: Map<string, number>}} release
 */
export function pointFeedAtRelease(info, { repo, tag, assets }) {
  if (!info || typeof info !== 'object') throw new Error('Update feed is empty');
  if (!Array.isArray(info.files) || !info.files.length) throw new Error('Update has no files');
  if (tag !== desktopTag(info.version)) throw new Error('Release tag differs from the update version');
  const next = structuredClone(info);
  const bySha = new Map();
  for (const file of next.files) {
    const name = feedFileName(file.url);
    const asset = releaseAssetFor(name, assets, file.size);
    if (!asset) throw new Error(`The GitHub release lacks ${name}`);
    file.url = releaseAssetUrl(repo, tag, asset);
    if (file.sha512) bySha.set(file.sha512, file.url);
  }
  if (next.path !== undefined) {
    const name = feedFileName(next.path);
    const asset = releaseAssetFor(name, assets);
    // A path electron-builder left as the local name points at the same bytes
    // as one of the files; reuse that file's url when the checksums agree.
    const url = asset ? releaseAssetUrl(repo, tag, asset) : bySha.get(next.sha512);
    if (!url) throw new Error(`The GitHub release lacks ${name}`);
    next.path = url;
  }
  return next;
}

/** True when every file of a feed is served from the given repo's releases. */
export function feedServedFromReleases(info, repo) {
  const prefix = `https://github.com/${repo}/releases/download/`;
  const urls = [...(info?.files ?? []).map((f) => f?.url), ...(info?.path === undefined ? [] : [info.path])];
  return urls.length > 0 && urls.every((url) => typeof url === 'string' && url.startsWith(prefix));
}

/** GitHub's list of a release's files as name -> size; null when the release does not exist. */
export async function fetchReleaseAssets(repo, tag, { fetcher = fetch, token } = {}) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetcher(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, {
    headers, signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Could not read GitHub release ${tag} (${response.status})`);
  const release = await response.json();
  return {
    id: release.id,
    uploadUrl: String(release.upload_url || '').replace(/\{.*$/, ''),
    assets: new Map((release.assets ?? []).map((asset) => [asset.name, Number(asset.size)])),
  };
}
