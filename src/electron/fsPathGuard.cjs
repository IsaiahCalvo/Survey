// src/electron/fsPathGuard.cjs
//
// Link-aware check behind assertAllowedPath() in src/electron-main.js
// (KAL-369, closing the review blocker on the KAL-259 allowlist).
//
// The KAL-259 allowlist compares the renderer's path TEXT against the trusted
// roots (app folder, userData, tmp, OneDrive / CloudStorage) and the files the
// user picked in a dialog. A symbolic link (or Windows junction) that already
// sits inside one of those roots defeats a text-only check: `<tmp>/x/secret`
// passes the prefix test while `<tmp>/x` actually points at the home folder.
//
// Rule here: a path is allowed only when BOTH hold
//   1. its text, after path.resolve(), is inside an allowed entry (the old
//      rule, unchanged), and
//   2. the place it really lands on disk is inside the REAL location of some
//      allowed entry.
// "Really lands" = fs.realpathSync() of the path, or, for a file that does
// not exist yet (a write target), the real path of its nearest existing
// parent with the missing tail appended. A dangling link (the link exists but
// its target does not) is refused: writing through it would create the
// target wherever the link points. Any other error while resolving (EACCES,
// ELOOP, ...) also refuses. Entries are resolved the same way, so a root that
// is itself a link (macOS /var -> /private/var for os.tmpdir(), a OneDrive
// folder linked into CloudStorage) keeps working, and a dialog-picked file
// that is a link still opens: its real target is an allowed entry too.
//
// Pure apart from the injected fs (default: node:fs), so it is unit tested
// with real links in tests/electronFsPathGuard.test.mjs.

const nodePath = require('path');
const nodeFs = require('fs');

function isWithin(candidate, root, pathApi = nodePath) {
  if (candidate === root) return true;
  const prefix = root.endsWith(pathApi.sep) ? root : root + pathApi.sep;
  return candidate.startsWith(prefix);
}

function resolveRealPath(target, { fsApi = nodeFs, pathApi = nodePath } = {}) {
  let current = pathApi.resolve(target);
  const missingTail = [];
  for (;;) {
    try {
      const real = fsApi.realpathSync(current);
      return missingTail.length > 0 ? pathApi.join(real, ...missingTail.slice().reverse()) : real;
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') return null;
      // ENOENT on something that lstat can see is a dangling link: refuse.
      try {
        fsApi.lstatSync(current);
        return null;
      } catch (_) { /* really missing: walk up */ }
      const parent = pathApi.dirname(current);
      if (parent === current) return null;
      missingTail.push(pathApi.basename(current));
      current = parent;
    }
  }
}

function isPathAllowed(candidate, { entries = [], fsApi = nodeFs, pathApi = nodePath } = {}) {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.includes('\0')) return false;
  const lexical = pathApi.resolve(candidate);
  const allowed = entries
    .filter((entry) => typeof entry === 'string' && entry.length > 0 && !entry.includes('\0'))
    .map((entry) => pathApi.resolve(entry));
  if (!allowed.some((entry) => isWithin(lexical, entry, pathApi))) return false;

  const real = resolveRealPath(lexical, { fsApi, pathApi });
  if (!real) return false;
  return allowed.some((entry) => {
    const realEntry = resolveRealPath(entry, { fsApi, pathApi });
    return Boolean(realEntry) && isWithin(real, realEntry, pathApi);
  });
}

// Survey never writes a workbook that Excel has open, and Excel shows that with
// a "~$<name>" file beside it. Only the picked file is trusted, not its folder
// (#2348), so these are the only other names there the page may learn. Lower
// case, as Windows and macOS disks compare names.
function excelLockNamesBeside(directory, pickedPaths = [], { pathApi = nodePath } = {}) {
  const names = new Set();
  if (typeof directory !== 'string' || !directory || directory.includes('\0')) return names;
  const resolved = pathApi.resolve(directory);
  for (const picked of pickedPaths) {
    if (/\.xls[xmb]?$/i.test(picked) && pathApi.dirname(picked) === resolved) {
      names.add(`~$${pathApi.basename(picked)}`.toLowerCase());
    }
  }
  return names;
}

// fs:clearDir deletes a folder recursively, so being "inside an allowed root"
// is far too wide: the root itself (all of OneDrive, userData, tmp) or a
// dialog-picked folder would qualify. Only folders named here, compared
// exactly after path.resolve(), may be cleared.
function isClearableDirectory(candidate, clearableDirectories = [], { pathApi = nodePath } = {}) {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.includes('\0')) return false;
  const resolved = pathApi.resolve(candidate);
  return clearableDirectories.some((dir) => (
    typeof dir === 'string' && dir.length > 0 && pathApi.resolve(dir) === resolved
  ));
}

// shell:openPath hands a file to the operating system, which RUNS programs and
// scripts. The app only ever opens linked Excel workbooks this way, and a
// template's linked path is data another person can edit (shared templates),
// so only spreadsheet files may be opened.
const OPENABLE_EXTENSIONS = new Set(['.xlsx', '.xlsm', '.xlsb', '.xls', '.csv']);

function isOpenableSpreadsheet(filePath) {
  if (typeof filePath !== 'string' || !filePath) return false;
  return OPENABLE_EXTENSIONS.has(nodePath.extname(filePath).toLowerCase());
}

// #2339: userData is the app's own folder: the per-account list of picked
// files, the Microsoft sign-in cache, and Chromium's whole profile (local
// storage, cookies, the web cache with past Supabase replies). The page never
// needs it, and a deny list of names kept missing Chromium files, so the page
// may reach nothing inside it. This holds even when userData sits inside
// another allowed entry (a dialog-picked home folder, tmp in the tests), and
// is checked on the path text and on where it really lands, so a link
// pointing into it is refused too.
function isAppDataPath(candidate, {
  userData, fsApi = nodeFs, pathApi = nodePath, caseless = process.platform === 'win32' || process.platform === 'darwin',
} = {}) {
  if (typeof candidate !== 'string' || !candidate || typeof userData !== 'string' || !userData) return false;
  const fold = (p) => (caseless ? p.toLowerCase() : p);
  const roots = [pathApi.resolve(userData), resolveRealPath(userData, { fsApi, pathApi })].filter(Boolean).map(fold);
  const places = [pathApi.resolve(candidate), resolveRealPath(candidate, { fsApi, pathApi })].filter(Boolean).map(fold);
  return places.some((place) => roots.some((root) => isWithin(place, root, pathApi)));
}

module.exports = {
  excelLockNamesBeside, isAppDataPath, isClearableDirectory, isOpenableSpreadsheet, isPathAllowed, isWithin, resolveRealPath,
};
