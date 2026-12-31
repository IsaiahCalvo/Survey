// "Download my data" (Account settings): the export-account function returns
// every row the person owns plus one-hour links to their stored files (Survey
// and Walkthru files in Storage, Plot job files in R2); this zips both on the
// device, so file bytes never pass through the function.
import { deliverGeneratedFile } from '../utils/xfdfExport/deliverFile.js';
import { localDay } from '../utils/localDay.js';

export const ACCOUNT_EXPORT_ERROR_TEXT = {
  401: 'You were signed out. Sign in again, then download your data.',
  403: "Your data can't be downloaded from a connected agent. Sign in yourself to download it.",
  500: "Your data couldn't be gathered. Try again in a minute.",
};
export const ACCOUNT_EXPORT_NETWORK_ERROR_TEXT = "We couldn't reach the server. Check your connection and try again.";

// The function signs links with the host it sees Supabase at, which on a
// local stack is the internal one; the app fetches them from its own.
export function rebaseStorageLink(url, base) {
  if (!url || !base) return url;
  try {
    const link = new URL(url);
    return new URL(`${link.pathname}${link.search}`, base).href;
  } catch {
    return url;
  }
}

// Where the stored-file links are fetched from: the Supabase URL the app was
// built with. The functions URL can differ (a test stack whose functions run
// on their own port), so it is only the fallback.
function storageBaseFor(functionsClient, storageBase) {
  if (storageBase) return String(storageBase).replace(/\/+$/, '');
  return String(functionsClient.url || '').replace(/\/functions\/v1\/?$/, '');
}

export async function requestAccountExport(functionsClient, { storageBase } = {}) {
  const { data, error } = await functionsClient.invoke('export-account', { body: {} });
  if (error) {
    const status = error?.context?.status;
    if (typeof status === 'number') {
      const mapped = new Error(ACCOUNT_EXPORT_ERROR_TEXT[status] || ACCOUNT_EXPORT_ERROR_TEXT[500]);
      mapped.status = status;
      throw mapped;
    }
    console.warn('[accountExport] request failed', error);
    throw new Error(ACCOUNT_EXPORT_NETWORK_ERROR_TEXT);
  }
  if (!data || data.format !== 1 || !Array.isArray(data.files)) throw new Error(ACCOUNT_EXPORT_ERROR_TEXT[500]);
  const base = storageBaseFor(functionsClient, storageBase);
  // R2 links (Plot job files) are signed for R2's own host: kept as they are.
  return {
    ...data,
    files: data.files.map((file) => (file.source === 'r2' ? file : { ...file, url: rebaseStorageLink(file.url, base) })),
  };
}

// Windows and macOS refuse some characters in file names; zips keep "/" as a folder.
const safeName = (value, fallback) => {
  const cleaned = String(value || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return cleaned.slice(0, 120) || fallback;
};

function uniquePath(taken, path) {
  if (!taken.has(path)) {
    taken.add(path);
    return path;
  }
  const dot = path.lastIndexOf('.');
  const [stem, ext] = dot > path.lastIndexOf('/') ? [path.slice(0, dot), path.slice(dot)] : [path, ''];
  for (let n = 2; ; n += 1) {
    const candidate = `${stem} (${n})${ext}`;
    if (!taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
}

/**
 * A Walkthru file's walk and what follows it. A plan and its page pictures sit
 * at <user>/<walk>/…, a photo or recording at <user>/walkthroughs/<walk>/…
 */
function walkFileParts(path, walks) {
  const [, first, ...rest] = path.split('/');
  if (first === 'walkthroughs' && rest.length > 1) return { walkId: rest[0], rest: rest.slice(1) };
  if (walks.has(first) && rest.length) return { walkId: first, rest };
  return null;
}

/**
 * Where each stored file goes in the zip: PDFs by project and name, media by
 * document, Walkthru's files by walk, Plot jobs by Project and job name.
 */
export function planExportPaths(manifest) {
  const documents = manifest.tables?.documents || [];
  const projects = new Map((manifest.tables?.projects || []).map((p) => [p.id, p]));
  const docByPath = new Map(documents.filter((d) => d.file_path).map((d) => [d.file_path, d]));
  const docById = new Map(documents.map((d) => [String(d.id), d]));
  const plotJobs = manifest.tables?.plot?.jobs || [];
  const plotJobByKey = new Map(plotJobs.filter((j) => j.file_key).map((j) => [j.file_key, j]));
  const taken = new Set();
  const walks = new Map((manifest.tables?.walkthru?.walkthroughs || []).map((w) => [String(w.id), w]));
  const walkFolders = new Map();
  const folderNames = new Set();
  // Two walks may share a name; each keeps a folder of its own.
  const walkFolder = (id) => {
    let folder = walkFolders.get(id);
    if (!folder) {
      const name = safeName(String(walks.get(id)?.name ?? '').replace(/(\.pdf)?[.\s]*$/i, ''), id);
      folder = name;
      for (let n = 2; folderNames.has(folder.toLowerCase()); n += 1) folder = `${name} (${n})`;
      folderNames.add(folder.toLowerCase());
      walkFolders.set(id, folder);
    }
    return folder;
  };

  return manifest.files.map((file) => {
    const plotJob = file.bucket === 'plot-files' ? plotJobByKey.get(file.path) : null;
    if (plotJob) {
      const folder = safeName(plotJob.project_name || projects.get(plotJob.project_id)?.name, 'Project');
      const name = safeName(plotJob.name, plotJob.id).replace(/(\.plt)?$/i, '.plt');
      return { ...file, zipPath: uniquePath(taken, `Plot jobs/${folder}/${name}`) };
    }
    const doc = file.bucket === 'documents' ? docByPath.get(file.path) : null;
    if (doc) {
      const folder = projects.get(doc.project_id)?.name;
      const name = safeName(doc.name, doc.id).replace(/(\.pdf)?$/i, '.pdf');
      const where = folder ? `Documents/${safeName(folder, 'Project')}/${name}` : `Documents/${name}`;
      return { ...file, zipPath: uniquePath(taken, where) };
    }
    if (file.bucket === 'survey-media') {
      const [docId, marker, leaf] = file.path.split('/');
      const docName = safeName(docById.get(docId)?.name?.replace(/\.pdf$/i, ''), docId);
      return { ...file, zipPath: uniquePath(taken, `Survey media/${docName}/${safeName(marker, 'marker')}/${safeName(leaf, 'file')}`) };
    }
    if (file.bucket === 'walkthrough-assets') {
      const walk = walkFileParts(file.path, walks);
      const parts = walk ? [walkFolder(walk.walkId), ...walk.rest] : file.path.split('/').slice(1);
      const leaf = parts.map((part) => safeName(part, 'file')).join('/') || safeName(file.path, 'file');
      return { ...file, zipPath: uniquePath(taken, `Walkthru files/${leaf}`) };
    }
    return { ...file, zipPath: uniquePath(taken, `Other files/${file.bucket}/${file.path}`) };
  });
}

const README = (manifest) => `Your Survey data, exported ${manifest.exported_at}.

data.json        Every record of yours: account, plan, projects, templates,
                 documents, markups (document_annotations), spaces, survey
                 sessions and items, issues (project_items) and their
                 comments, the Walkthru walks linked to your projects
                 (project_walkthroughs), files sent between the apps
                 (suite_transfers), sharing, connected services, agents and
                 usage. Your Walkthru walks, pages, notes, comments, form
                 answers and recordings are under "walkthru", and
                 your Plot jobs, labels and opens under "plot", by table.
                 Sign-in tokens are left out.
Documents/       Your PDFs, in folders by project.
Survey media/    Photos, video and audio from survey markers, by document.
Walkthru files/  Your Walkthru plans, photos and audio, in folders by walk.
Plot jobs/       The Plot job files (.plt) in your projects, in folders by
                 project.
Other files/     Anything else stored for your account.
`;

// Each zip is built in memory before it is saved, so big accounts are split
// into parts a phone can hold (the native download shim reads a whole file).
export const EXPORT_PART_BYTES = 250 * 1024 * 1024;

// jszip loads when an export starts, not with the app: this file sits in
// Settings, which is part of the first load (size budget, KAL-652).
const loadJSZip = () => import('jszip').then((m) => m.default);
const finish = (zip) => zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });

/**
 * Build the export as one or more zips, handing each to `onPart(bytes, index)`
 * as soon as it is full. Part 1 holds README.txt and data.json; files that
 * fail to download are listed in errors.txt in the last part rather than
 * stopping the export.
 */
export async function buildAccountExportZips(manifest, {
  fetchImpl = fetch, onProgress, onPart, partBytes = EXPORT_PART_BYTES,
} = {}) {
  const JSZip = await loadJSZip();
  const newZip = () => new JSZip();
  let zip = newZip();
  zip.file('README.txt', README(manifest));
  zip.file('data.json', JSON.stringify({
    exported_at: manifest.exported_at,
    account: manifest.account,
    ...manifest.tables,
    files: manifest.files.map(({ bucket, path }) => ({ bucket, path })),
  }, null, 2));
  let held = 0;
  let parts = 0;

  const planned = planExportPaths(manifest);
  const failures = [];
  for (const [index, file] of planned.entries()) {
    onProgress?.({ done: index, total: planned.length });
    try {
      if (!file.url) throw new Error('no download link');
      const res = await fetchImpl(file.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (held > 0 && held + bytes.length > partBytes) {
        await onPart(await finish(zip), parts);
        parts += 1;
        zip = newZip();
        held = 0;
      }
      zip.file(file.zipPath, bytes);
      held += bytes.length;
    } catch (err) {
      failures.push(`${file.bucket}/${file.path}: ${err?.message || err}`);
    }
  }
  onProgress?.({ done: planned.length, total: planned.length });
  if (failures.length) {
    zip.file('errors.txt', `These files could not be downloaded. Try the export again.\n\n${failures.join('\n')}\n`);
  }
  await onPart(await finish(zip), parts);
  return { parts: parts + 1, failures };
}

/** The whole export as one zip (tests, small accounts). */
export async function buildAccountExportZip(manifest, options = {}) {
  const parts = [];
  const result = await buildAccountExportZips(manifest, {
    ...options, partBytes: Infinity, onPart: (bytes) => { parts.push(bytes); },
  });
  return { bytes: parts[0], failures: result.failures };
}

export function accountExportFileName(now = new Date(), part = 0) {
  const day = localDay(now);
  return part ? `Survey data ${day} part ${part + 1}.zip` : `Survey data ${day}.zip`;
}

/** Account settings entry point. */
export async function downloadMyData({
  functionsClient, storageBase, onProgress, deliver = deliverGeneratedFile,
}) {
  const manifest = await requestAccountExport(functionsClient, { storageBase });
  const now = new Date();
  let result = { canceled: false };
  const { parts, failures } = await buildAccountExportZips(manifest, {
    onProgress,
    onPart: async (bytes, index) => {
      if (result.canceled) return;
      result = await deliver({
        data: bytes,
        fileName: accountExportFileName(now, index),
        mimeType: 'application/zip',
        title: 'Save your Survey data',
        filterName: 'ZIP archive',
        extensions: ['zip'],
      });
    },
  });
  return { ...result, parts, fileCount: manifest.files.length, failures };
}
