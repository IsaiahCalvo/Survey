// A Walkthru walk's drawings, whichever way the walk comes in (KAL-1005).
//
// New / Import reads the walk itself, one PDF a drawing. Send brings a job
// file with one PDF a page, and a Plot job made from the walk replaces those
// files sheet by sheet. Both ways used to add their own files, so the same
// walk through the other way made a second set of drawings and devices. Now:
//   - walkFromJobFile puts a job file's pages back into their drawings, so
//     both ways bring the same thing;
//   - openWalkSheets finds the file each drawing (or page) already is in the
//     Project by the devices on it, also when it came the other way or now is
//     a Plot sheet. An unchanged drawing is reused, a changed one becomes the
//     new version of its file, and only a new one is added.
import { sameDrawing } from './jobSheets.js';
import { pdfName } from './walkthruHandoffRun.js';

const PAGE_FILE = 'walk:';
const pdfBase = (name) => String(name || '').trim().replace(/\.pdf$/i, '');
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
const pdfBlob = (bytes) => new Blob([bytes], { type: 'application/pdf' });

/**
 * The job file of a Walkthru walk with each drawing's pages in one PDF again.
 * Any other job file comes back as it is.
 * @param {object} walk  from jobToWalk
 * @param {object} manifest  the job file's package.json
 */
export function walkFromJobFile(walk, manifest, download, loadPdfLib = () => import('pdf-lib')) {
  if (manifest?.sourceApp !== 'walkthru') return { walk, download };
  const pageOf = new Map((manifest.pages || []).map((page) => [page.file || `pages/${page.pageId}.pdf`, page]));
  const drawings = new Map();
  const floors = [];
  for (const floor of walk.floors) {
    const native = String(pageOf.get(floor.id)?.source?.nativeId || '');
    const drawingId = native.slice(0, native.lastIndexOf(':'));
    if (!drawingId || floor.asset?.format !== 'pdf') { floors.push(floor); continue; }
    let drawing = drawings.get(drawingId);
    if (!drawing) {
      // Not the walk's own id for it: these pages already are in the walk's order.
      drawing = { ...floor, id: `${PAGE_FILE}${drawingId}`, name: floor.name.replace(/, page \d+$/, ''), files: [], pageNames: [], nodes: [], markups: [] };
      drawings.set(drawingId, drawing);
      floors.push(drawing);
    }
    const index = drawing.files.length;
    drawing.files.push(floor.id);
    drawing.pageNames.push(pdfName(walk.walk?.name, floor, walk.floors.length));
    drawing.asset = { storage_path: drawing.files.length > 1 ? `${PAGE_FILE}${drawingId}` : floor.id, format: 'pdf' };
    drawing.nodes.push(...floor.nodes.map((node) => ({ ...node, page_index: index })));
    drawing.markups.push(...(floor.markups || []).map((markup) => ({ ...markup, pageNumber: index + 1 })));
  }
  return {
    walk: { ...walk, floors },
    download: async (path) => {
      const drawing = path.startsWith(PAGE_FILE) ? drawings.get(path.slice(PAGE_FILE.length)) : null;
      if (!drawing) return download(path);
      const { PDFDocument } = await loadPdfLib();
      // No dates: the same walk gives the same bytes on every send.
      const out = await PDFDocument.create({ updateMetadata: false });
      for (const file of drawing.files) {
        const { data, error } = await download(file);
        if (error || !data) return { data: null, error: error || { message: 'no file' } };
        const page = await PDFDocument.load(await bytesOf(data), { ignoreEncryption: true, updateMetadata: false });
        for (const copied of await out.copyPages(page, page.getPageIndices())) out.addPage(copied);
      }
      return { data: pdfBlob(await out.save()), error: null };
    },
  };
}

const deviceId = (node) => String(node?.suite_device_id || node?.id || '');
const answered = (marker) => Object.keys(marker?.checklistResponses || {}).length > 0;

/** pageIndex -> the file and page in the Project that hold most of its devices. */
function homesOf(nodes, files) {
  const score = new Map();
  for (const node of nodes) {
    if (!Number.isInteger(node?.page_index) || !deviceId(node)) continue;
    const pages = score.get(node.page_index) || new Map();
    score.set(node.page_index, pages);
    for (const file of files) {
      for (const marker of Object.values(file.markers)) {
        if (marker?.suiteId !== deviceId(node) || marker.deleted || marker.deletedAt) continue;
        const key = `${file.id} ${marker.pageNumber ?? node.page_index + 1}`;
        const home = pages.get(key) || { file, pageNumber: marker.pageNumber ?? node.page_index + 1, score: 0 };
        // Two sets from before this fix: the one with answers on it is in use.
        home.score += answered(marker) ? 10 : 1;
        pages.set(key, home);
      }
    }
  }
  const homes = new Map();
  for (const [index, pages] of score) {
    // `files` is newest first: on a tie the walk's own older file wins.
    const best = [...pages.values()].reduce((a, b) => (b.score >= (a?.score || 0) ? b : a), null);
    if (best) homes.set(index, best);
  }
  return homes;
}

async function splitPages(blob, loadPdfLib) {
  const { PDFDocument } = await loadPdfLib();
  const doc = await PDFDocument.load(await bytesOf(blob), { ignoreEncryption: true, updateMetadata: false });
  return Promise.all(doc.getPageIndices().map(async (index) => {
    const out = await PDFDocument.create({ updateMetadata: false });
    const [page] = await out.copyPages(doc, [index]);
    out.addPage(page);
    return pdfBlob(await out.save());
  }));
}

const onPage = (rows, index, to = 0) => rows.filter((row) => (row?.page_index ?? row?.pageIndex) === index)
  .map((row) => ({ ...row, page_index: to, ...('pageIndex' in row ? { pageIndex: to } : {}) }));

/**
 * place(), for sendWalkToProject: the parts one drawing lands as.
 * @param {Array<{id:string,name:string,file_path:string,markers:object,plotJob:object|null}>} files
 *   the Project's current files, newest first
 * @param {(path:string)=>Promise<Blob|null>} readFile
 */
export function openWalkSheets({ files, readFile, loadPdfLib = () => import('pdf-lib') }) {
  const read = async (file) => {
    const blob = await readFile(file.file_path);
    if (!blob) throw new Error(`Could not read ${file.name} in the Project. Check your connection and try again.`);
    return blob;
  };
  const isSame = async (blob, file) => sameDrawing(await bytesOf(blob), await bytesOf(await read(file)), loadPdfLib);
  return async ({ floor, name, blob, nodes, pageLocations }) => {
    const whole = { name, blob, nodes, pageLocations };
    const homes = homesOf(nodes, files);
    const reused = async (part) => {
      const file = files.find((entry) => entry.name === part.name && !entry.plotJob);
      return file && await isSame(part.blob, file) ? { ...part, document: file, same: true } : part;
    };
    const pageMarkups = (index) => (floor.markups || []).filter((markup) => markup.pageNumber === index + 1).map((markup) => ({ ...markup, pageNumber: 1 }));
    if (!homes.size) {
      if (!floor.pageNames) return [await reused(whole)];
      // A job file's own pages, each its own file as it was sent.
      const pages = await splitPages(blob, loadPdfLib);
      return Promise.all(pages.map((page, index) => reused({
        name: floor.pageNames[index] || name, blob: page, nodes: onPage(nodes, index), pageLocations: onPage(pageLocations, index), markups: pageMarkups(index),
      })));
    }
    const used = [...homes.values()];
    const { file } = used[0];
    const oneFilePerPage = /, page \d+( \(\d+\))?$/.test(pdfBase(file.name));
    if (!file.plotJob && !oneFilePerPage && [...homes].every(([index, home]) => home.file === file && home.pageNumber === index + 1)) {
      return [{ ...whole, document: file, same: await isSame(blob, file) }];
    }
    const parts = [];
    const anyPlot = used.some((home) => home.file.plotJob);
    const pages = await splitPages(blob, loadPdfLib);
    for (const [index, page] of pages.entries()) {
      const markups = pageMarkups(index);
      const part = { name, blob: page, nodes: onPage(nodes, index), pageLocations: onPage(pageLocations, index), markups };
      const pageName = `${pdfBase(name)}, page ${index + 1}.pdf`;
      const sibling = oneFilePerPage ? `${pdfBase(file.name).replace(/, page \d+( \(\d+\))?$/, '')}, page ${index + 1}.pdf` : pageName;
      const byName = files.find((entry) => entry.name === sibling);
      const home = homes.get(index) || (byName ? { file: byName, pageNumber: 1 } : null);
      if (!home) {
        // A Plot job already has this walk's sheets: an empty page adds none.
        if (part.nodes.length || !anyPlot) parts.push({ ...part, name: sibling });
        continue;
      }
      if (home.file.plotJob) {
        // Plot owns its sheet and the spots on it: only the devices' words change.
        parts.push({ ...part, name: home.file.name, markups: [], document: home.file, same: true, keepSpots: true });
        continue;
      }
      const there = await read(home.file);
      const { PDFDocument } = await loadPdfLib();
      const count = (await PDFDocument.load(await bytesOf(there), { ignoreEncryption: true, updateMetadata: false })).getPageCount();
      if (count === 1) {
        parts.push({ ...part, name: home.file.name, document: home.file, same: await sameDrawing(await bytesOf(page), await bytesOf(there), loadPdfLib) });
      } else {
        const to = home.pageNumber - 1;
        parts.push({
          ...part, name: home.file.name, blob: there, document: home.file, same: true,
          nodes: onPage(nodes, index, to), pageLocations: onPage(pageLocations, index, to),
          markups: markups.map((markup) => ({ ...markup, pageNumber: home.pageNumber })),
        });
      }
    }
    // A node on no page still travels, with no spot.
    const loose = nodes.filter((node) => !Number.isInteger(node?.page_index) || node.page_index >= pages.length);
    if (loose.length && parts.length) parts[0] = { ...parts[0], nodes: [...parts[0].nodes, ...loose] };
    return parts;
  };
}

/** The markers this walk or Plot job put in the Project, and if it still has each one. */
function walkMarkers({ walk, files, touchedIds, isWalk }) {
  const incoming = new Set((walk?.floors || []).flatMap((floor) => (floor?.nodes || []).map(deviceId)));
  const touched = new Set(touchedIds);
  const jobId = walk?.walk?.id;
  return files.flatMap((file) => {
    const markers = Object.entries(file.markers).filter(([, marker]) => marker && !marker.deleted && !marker.deletedAt && marker.suiteId);
    // A file of this walk or job: it was just updated, or its devices were here before.
    const own = file.plotJob || !isWalk ? file.plotJob?.jobId === jobId
      : touched.has(file.id) || markers.some(([, marker]) => marker.suiteWalkBaseline && incoming.has(marker.suiteId));
    if (!own) return [];
    return markers.filter(([, marker]) => marker.suiteWalkBaseline)
      .map(([key, marker]) => ({ fileId: file.id, key, marker, gone: !incoming.has(marker.suiteId) }));
  });
}

/** "Camera 4": the devices this walk or Plot job put in the Project and no longer has. */
export function devicesGone(input) {
  const names = new Map(walkMarkers(input).filter(({ gone }) => gone).map(({ marker }) => [marker.suiteId, marker.name || 'no Tag']));
  return [...names.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/**
 * Says it on the devices too: `suiteGone` ('walk' or 'job') on each one that is
 * no longer in it, taken off again when the device comes back.
 * @param {(documentId:string)=>Promise<object>} openDoc
 */
export async function markDevicesGone({ openDoc, ...input }) {
  const word = input.isWalk ? 'walk' : 'job';
  const changes = new Map();
  for (const { fileId, key, marker, gone } of walkMarkers(input)) {
    if (gone ? marker.suiteGone === word : !marker.suiteGone) continue;
    changes.set(fileId, new Map(changes.get(fileId)).set(key, gone));
  }
  for (const [fileId, keys] of changes) {
    const handle = await openDoc(fileId);
    try {
      const next = { ...handle.getSurveyMarkers() };
      for (const [key, gone] of keys) {
        if (!next[key]) continue;
        const { suiteGone: _was, ...marker } = next[key];
        next[key] = gone ? { ...marker, suiteGone: word } : marker;
      }
      handle.applySurveyMarkers(next);
      await handle.drain?.();
      await handle.flushSnapshot?.();
    } finally {
      await handle.destroy?.();
    }
  }
}
