// What the "Prune old installers" workflow may delete from Supabase's
// app-public bucket (scripts/prune-old-installers.mjs). Plain functions, no
// dependencies, so the tests run without node_modules.
//
// Installers, blockmaps and APKs moved to GitHub Releases (KAL-944,
// docs/STORAGE-COSTS.md). A Supabase copy may go only when nothing still
// links to it: every file the live update feeds name (and that file's
// .blockmap, which electron-updater fetches by adding ".blockmap" to the
// url) is kept. The feeds and status.json are never candidates.

const NEVER = new Set(['desktop/latest.yml', 'desktop/latest-mac.yml', 'status.json']);

/**
 * The object paths inside the bucket that the feeds point at. A feed url is
 * resolved the way electron-updater does it, `new URL(url, <feed folder>)`,
 * so relative urls (v0.1.49/x.exe) and absolute Supabase urls both count, and
 * absolute GitHub urls name nothing in Supabase.
 * @param {any[]} feeds parsed latest.yml / latest-mac.yml
 * @param {string} publicBase https://<project>.supabase.co/storage/v1/object/public/app-public
 */
export function bucketPathsNamedByFeeds(feeds, publicBase) {
  const base = `${publicBase.replace(/\/+$/, '')}/`;
  const feedFolder = new URL('desktop/', base);
  const named = new Set();
  for (const feed of feeds) {
    if (!feed || !Array.isArray(feed.files) || !feed.files.length || !feed.version) {
      throw new Error('An update feed is missing or empty; refusing to guess what it links to');
    }
    const urls = [...feed.files.map((file) => file?.url), ...(feed.path === undefined ? [] : [feed.path])];
    for (const url of urls) {
      if (typeof url !== 'string' || !url) throw new Error('An update feed has a file with no url');
      const href = new URL(url, feedFolder).href;
      if (!href.startsWith(base)) continue;
      const path = decodeURIComponent(href.slice(base.length));
      named.add(path);
      named.add(`${path}.blockmap`);
    }
  }
  return named;
}

/**
 * @param {{path: string, size?: number}[]} objects everything in the bucket
 * @param {Set<string>} named bucketPathsNamedByFeeds(...)
 * @param {{removeAndroid?: boolean, androidOnGithub?: Set<string>}} [options]
 *   removeAndroid: also delete android/*.apk; androidOnGithub: the APK file
 *   names the GitHub releases hold. An APK is only deleted when GitHub has it.
 */
export function planPrune(objects, named, { removeAndroid = false, androidOnGithub = new Set() } = {}) {
  const remove = [];
  const keep = [];
  for (const object of objects) {
    const { path } = object;
    const installer = /^desktop\/v\d+\.\d+\.\d+\/[^/]+$/.test(path);
    const apk = /^android\/survey-(?:stable|nightly)\.apk$/.test(path);
    let drop = false;
    if (NEVER.has(path) || named.has(path)) drop = false;
    else if (installer) drop = true;
    else if (apk) drop = removeAndroid && androidOnGithub.has(path.slice('android/'.length));
    (drop ? remove : keep).push(object);
  }
  return {
    remove,
    keep,
    bytes: remove.reduce((sum, object) => sum + (Number(object.size) || 0), 0),
  };
}
