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
import { fewAtOnce } from '../../supabase/functions/_shared/suite/fewAtOnce.js';
import { dropLinksAway, keepLayers, keepOwnPictures, noteLayers } from '../../supabase/functions/_shared/suite/pdfOwnPictures.js';
import { plainPdfBytes } from '../utils/plainPdf.js';
import { crewNamed, lastSent, markInWalk, pdfPageDrawings, sameDrawing, sameUnderTheForm } from './jobSheets.js';
import { pdfName, walkPageId } from './walkthruHandoffRun.js';
import { asItWent, pageSentAs } from './sourcePages.js';
import { SENT_TO_NEW_JOB, copyKey } from './walkthruHandoff.js';
import { categoryRenames } from './categoryChange.js';

const PAGE_FILE = 'walk:';
/** The name a file came with, whatever the crew calls it now. */
const cameAs = (file) => (crewNamed(file) ? file.filedAs : file.name);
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
      drawing = { ...floor, id: `${PAGE_FILE}${drawingId}`, name: floor.name.replace(/, page \d+$/, ''), files: [], pageNames: [], pageIds: [], nativeIds: [], nodes: [], markups: [], pageLocations: [] };
      drawings.set(drawingId, drawing);
      floors.push(drawing);
    }
    const index = drawing.files.length;
    drawing.files.push(floor.id);
    drawing.pageIds.push(pageOf.get(floor.id)?.pageId);
    drawing.nativeIds.push(native);
    // A walk named after its only drawing says that name once: "Plan, page 2", not "Plan - Plan, page 2".
    const sameName = walk.floors.length > 1 && floor.name !== drawing.name && drawing.name === String(walk.walk?.name || '').trim();
    drawing.pageNames.push(sameName ? `${floor.name}.pdf` : pdfName(walk.walk?.name, floor, walk.floors.length));
    drawing.asset = { storage_path: drawing.files.length > 1 ? `${PAGE_FILE}${drawingId}` : floor.id, format: 'pdf' };
    drawing.nodes.push(...floor.nodes.map((node) => ({ ...node, page_index: index })));
    drawing.pageLocations.push(...(floor.pageLocations || []).map((row) => ({ ...row, floor_id: drawing.id, page_index: index })));
    drawing.markups.push(...(floor.markups || []).map((markup) => ({ ...markup, pageNumber: index + 1 })));
  }
  // A link to a page of the same drawing goes by that page's number again, one to another drawing by both.
  const pageAt = new Map([...drawings.values()].flatMap((drawing) => drawing.files.map((file, index) => [file, { floorId: drawing.id, pageNumber: index + 1 }])));
  for (const floor of floors) {
    if (!floor.markups?.length) continue;
    floor.markups = floor.markups.map(({ linkPage: own, linkTo, ...markup }) => {
      const to = linkTo ? pageAt.get(linkTo.floorId) || linkTo : null;
      if (!to) return own ? { ...markup, linkPage: floor.files ? markup.pageNumber : own } : markup;
      return to.floorId === floor.id ? { ...markup, linkPage: to.pageNumber } : { ...markup, linkTo: to };
    });
  }
  return {
    walk: { ...walk, floors },
    download: async (path) => {
      const drawing = path.startsWith(PAGE_FILE) ? drawings.get(path.slice(PAGE_FILE.length)) : null;
      if (!drawing) return download(path);
      const pdfLib = await loadPdfLib();
      const { PDFDocument } = pdfLib;
      // No dates: the same walk gives the same bytes on every send.
      const out = await PDFDocument.create({ updateMetadata: false });
      for (const file of drawing.files) {
        const { data, error } = await download(file);
        if (error || !data) return { data: null, error: error || { message: 'no file' } };
        const page = await PDFDocument.load(await plainPdfBytes(await bytesOf(data)), { updateMetadata: false });
        noteLayers(pdfLib, page);
        for (const copied of await out.copyPages(page, page.getPageIndices())) out.addPage(copied);
      }
      keepLayers(pdfLib, out);
      return { data: pdfBlob(await out.save()), error: null };
    },
  };
}

const deviceId = (node) => String(node?.suite_device_id || node?.id || '');
const answered = (marker) => Object.keys(marker?.checklistResponses || {}).length > 0;

/** Where the Plot sheet or the drawing here that a walk's plan was made from is in the Project: the walk says which one it is (KAL-1055). `whole` when the printed page itself was the plan. */
function sheetCameFrom(from, files) {
  if (from?.app === 'survey') {
    const sheet = pageSentAs(from.nativeId, files);
    return sheet && { ...sheet, score: 1, whole: true };
  }
  if (from?.app !== 'plot') return null;
  for (const file of files) {
    const page = file.plotJob?.jobId === from.jobId ? file.plotJob.pages?.find(({ nativeId }) => nativeId === from.nativeId) : null;
    if (page) return { file, pageNumber: page.pageNumber || 1, score: 1, whole: from.part !== 'plan' };
  }
  return null;
}

/**
 * The files here whose pages are all of other floors of this walk. A device the walker moved from there to this
 * floor says nothing about the file: this page took its place, and the other floor's plan came in a second time (KAL-1055).
 */
function filesOfOthers(floor, files, floors) {
  // A job file, a live walk and Plot each write a floor's id their own way: walk:<id>, <id>:<page>, walkthru:<id>:<page>.
  const plainId = (id) => String(id || '').replace(/^walk(thru)?:/, '').replace(/:\d+$/, '');
  const idOf = (one) => plainId(one?.copied_from || one?.id);
  const others = new Set(floors.map(idOf).filter((id) => id && id !== idOf(floor)));
  const floorsOf = ({ plotJob, walkPage, walkPages }) => (plotJob ? [walkPage] : Object.values(walkPages || {}).flatMap((pages) => Object.values(pages || {})))
    .filter(Boolean).map(plainId);
  // Once a file here is this floor's own, one of a floor that is gone from the walk is not.
  const known = files.some((file) => floorsOf(file).includes(idOf(floor)));
  return new Set(files.filter((file) => { const of = floorsOf(file); return of.length > 0 && of.every((id) => (known ? id !== idOf(floor) : others.has(id))); }));
}

/** pageIndex -> the file and page in the Project that hold most of its devices. A page with none goes by the marks its Plot sheet has. */
function homesOf(nodes, files, markups = [], cameFrom = null) {
  const score = new Map();
  for (const node of nodes) {
    if (!Number.isInteger(node?.page_index) || !deviceId(node)) continue;
    const pages = score.get(node.page_index) || new Map();
    score.set(node.page_index, pages);
    for (const file of files) {
      for (const [ownId, marker] of Object.entries(file.markers)) {
        // A marker made in Survey goes by its own id until something gives it a shared one.
        if (!marker || (marker.suiteId || ownId) !== deviceId(node) || marker.deleted || marker.deletedAt) continue;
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
  for (const index of new Set(markups.map(({ pageNumber }) => pageNumber - 1))) {
    if (score.has(index)) continue;
    const ids = new Set(markups.filter(({ pageNumber }) => pageNumber === index + 1).map(({ mark }) => markInWalk(mark?.id)).filter(Boolean));
    const file = files.find((entry) => entry.plotJob && Object.keys(entry.markPages || {}).some((id) => ids.has(markInWalk(id))));
    if (file) homes.set(index, { file, pageNumber: 1, score: 1 });
  }
  const sheet = sheetCameFrom(cameFrom, files);
  // A drawing made here can have gone on to Plot since: its devices say which sheet has them now.
  if (sheet && !(cameFrom.app === 'survey' && homes.has(0))) homes.set(0, sheet);
  return homes;
}

async function splitPages(blob, loadPdfLib) {
  const pdfLib = await loadPdfLib();
  const { PDFDocument } = pdfLib;
  const doc = await PDFDocument.load(await plainPdfBytes(await bytesOf(blob)), { updateMetadata: false });
  for (const page of doc.getPages()) {
    keepOwnPictures(pdfLib, doc, page);
    dropLinksAway(pdfLib, doc, page);
  }
  noteLayers(pdfLib, doc);
  return Promise.all(doc.getPageIndices().map(async (index) => {
    const out = await PDFDocument.create({ updateMetadata: false });
    const [page] = await out.copyPages(doc, [index]);
    out.addPage(page);
    keepLayers(pdfLib, out);
    return pdfBlob(await out.save());
  }));
}

/**
 * Which page of `there` each page of `blob` is, by what the pages draw: the
 * page at the same place first, then the first one not taken yet; null for a
 * page that is not in it. `count` is how many pages `there` has. Null when one
 * of the two can't be read.
 */
async function samePages(blob, there, loadPdfLib) {
  const [now, then] = await Promise.all([blob, there].map(async (file) => pdfPageDrawings(await bytesOf(file), loadPdfLib)));
  if (!now || !then) return null;
  const taken = new Set();
  const take = (index) => { taken.add(index); return index; };
  const at = now.map((page, index) => (then[index] === page ? take(index) : null));
  now.forEach((page, index) => {
    if (at[index] != null) return;
    const other = then.findIndex((entry, place) => entry === page && !taken.has(place));
    if (other >= 0) at[index] = take(other);
  });
  return { at, count: then.length };
}

const turnOf = (page) => ((page.getRotation().angle % 360) + 360) % 360;

/**
 * `blob` with its pages turned the way the same pages of `there` are, or null
 * when they already are. A page turned in Walkthru is the same drawing: taking
 * the turn too would leave the marks and markers it has in Survey where they
 * were on the page that lay the other way. Only a page of the same size counts,
 * so a drawing its maker turned stays as they made it. Pages go by their place.
 */
async function turnedAs(blob, there, loadPdfLib) {
  try {
    const { PDFDocument, degrees } = await loadPdfLib();
    const [mine, theirs] = await Promise.all([blob, there].map(async (file) => PDFDocument.load(await plainPdfBytes(await bytesOf(file)), { ignoreEncryption: true, updateMetadata: false, parseSpeed: 1500 })));
    if (mine.isEncrypted) return null;
    const pages = theirs.getPages();
    let turned = false;
    for (const [index, page] of mine.getPages().entries()) {
      const other = pages[index];
      if (!other || turnOf(page) === turnOf(other)) continue;
      const [a, b] = [page.getMediaBox(), other.getMediaBox()];
      if (Math.abs(a.width - b.width) > 1 || Math.abs(a.height - b.height) > 1) continue;
      page.setRotation(degrees(turnOf(other)));
      turned = true;
    }
    return turned ? pdfBlob(await mine.save({ updateFieldAppearances: false })) : null;
  } catch {
    return null;
  }
}

/** Where this page is by its devices. When some of them went to another page of the walk, a copy say, the file is the page's that has the most of them; a Plot sheet takes the words of both. */
function ownHome(homes, index) {
  const home = homes.get(index);
  if (!home || home.file.plotJob) return home;
  const best = [...homes].filter(([, { file, pageNumber }]) => file === home.file && pageNumber === home.pageNumber)
    .reduce((a, b) => (b[1].score > a[1].score ? b : a));
  return best[0] === index ? home : undefined;
}

/**
 * Which page of `main` each page was that draws something else now, by its devices: index -> page number. Null when that
 * leaves a doubt: a page of `main` nobody claims, with no device of the walk that could have said so. A page whose
 * devices are in another file has its place already.
 */
function pagesByDevices(at, count, homes, main) {
  const out = new Map();
  const claimed = new Set(at.filter((page) => page != null).map((page) => page + 1));
  at.forEach((page, index) => {
    const home = page == null ? ownHome(homes, index) : null;
    if (home?.file !== main || claimed.has(home.pageNumber) || home.pageNumber > count) return;
    claimed.add(home.pageNumber);
    out.set(index, home.pageNumber);
  });
  const placed = (index) => at[index] != null || out.has(index) || (homes.has(index) && homes.get(index).file !== main);
  if (at.every((_, index) => placed(index))) return out;
  const told = new Set(Object.values(main.markers || {}).filter((marker) => marker?.suiteWalkBaseline && !marker.deleted && !marker.deletedAt).map((marker) => marker.pageNumber));
  return Array.from({ length: count }, (_, page) => page + 1).every((page) => claimed.has(page) || told.has(page)) ? out : null;
}

/** `file` with some of its pages, by number, drawn anew. One of the same size lies as the old page did (turnedAs). */
async function withPages(file, drawn, loadPdfLib) {
  const pdfLib = await loadPdfLib();
  const { PDFDocument, degrees } = pdfLib;
  const load = async (blob) => {
    const doc = await PDFDocument.load(await plainPdfBytes(await bytesOf(blob)), { updateMetadata: false });
    noteLayers(pdfLib, doc);
    return doc;
  };
  const was = await load(file);
  const kept = was.getPageIndices().filter((index) => !drawn.has(index + 1));
  const out = await PDFDocument.create({ updateMetadata: false });
  const copies = new Map((await out.copyPages(was, kept)).map((page, at) => [kept[at], page]));
  for (const [index, old] of was.getPages().entries()) {
    let page = copies.get(index);
    if (!page) {
      [page] = await out.copyPages(await load(drawn.get(index + 1)), [0]);
      const [a, b] = [page.getMediaBox(), old.getMediaBox()];
      if (Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1 && turnOf(page) !== turnOf(old)) page.setRotation(degrees(turnOf(old)));
    }
    out.addPage(page);
  }
  keepLayers(pdfLib, out);
  return pdfBlob(await out.save());
}

// A page in a file of its own: a link to it still finds it, and one to another page is told where that is (pageLinks.js).
const alone = ({ linkPage, ...markup }, to, floorId) => ({
  ...markup, pageNumber: to, ...(linkPage === markup.pageNumber ? { linkPage: to } : linkPage ? { linkTo: { floorId, pageNumber: linkPage } } : {}),
});
const onPage = (rows, index, to = 0) => rows.filter((row) => (row?.page_index ?? row?.pageIndex) === index)
  .map((row) => ({ ...row, page_index: to, ...('pageIndex' in row ? { pageIndex: to } : {}) }));

/** This file has the device's marker. */
const holds = (file, node) => Object.values(file.markers || {}).some((marker) => marker?.suiteId && marker.suiteId === node?.suite_device_id && !marker.deleted && !marker.deletedAt);

/**
 * place(), for sendWalkToProject: the parts one drawing lands as.
 * @param {Array<{id:string,name:string,file_path:string,markers:object,plotJob:object|null}>} files
 *   the Project's current files, newest first
 * @param {(path:string)=>Promise<Blob|null>} readFile
 * @param {boolean} [copy] the walk is a duplicate of another, whose files may be here under that one's name
 * @param {Array<{id:string, copied_from?:string}>} [floors] every floor of the walk
 * @param {(name:string)=>void} [onReuse] told of each part a file here already holds, unchanged
 */
export function openWalkSheets({ files, readFile, onReuse, floors = [], copy = false, loadPdfLib = () => import('pdf-lib') }) {
  const read = async (file) => {
    const blob = await readFile(file.file_path);
    if (!blob) throw new Error(`Could not read ${file.name} in the Project. Check your connection and try again.`);
    // One that went out as the crew's pages looked is on those pages in the walk too.
    return file.sentPages?.pages ? asItWent(blob, file.sentPages) : blob;
  };
  const pagesIn = async (blob) => {
    const { PDFDocument } = await loadPdfLib();
    return (await PDFDocument.load(await bytesOf(blob), { ignoreEncryption: true, updateMetadata: false })).getPageCount();
  };
  /** One page of a drawing, on its page of a longer file here, which stays as it is. */
  const ontoPage = (part, { file, pageNumber }, there, index, floorId) => ({
    ...part, name: file.name, blob: there, document: file, same: true, keepPlan: true,
    nodes: onPage(part.nodes, index, pageNumber - 1), pageLocations: onPage(part.pageLocations, index, pageNumber - 1),
    markups: part.markups.map((markup) => alone(markup, pageNumber, floorId)), pages: [[index + 1, pageNumber]],
  });
  /** The drawing as it lies in that file (turnedAs), and if it is still the same one. */
  const against = async (blob, there) => {
    const other = await bytesOf(there);
    if (await sameDrawing(await bytesOf(blob), other, loadPdfLib)) return { blob, same: true };
    const turned = await turnedAs(blob, there, loadPdfLib);
    return turned ? { blob: turned, same: await sameDrawing(await bytesOf(turned), other, loadPdfLib) } : { blob, same: false };
  };
  /**
   * The drawing against that file. When the crew put a version of its own on top and the walk still has the plan it
   * sent before, the walker has nothing new: theirs stays, and so does the page each device has on it.
   */
  const onto = async (blob, file, floor) => {
    const there = await read(file);
    const found = await against(blob, there);
    const sent = found.same ? null : await lastSent(file, floor, readFile);
    const before = sent && await against(blob, sent);
    return before?.same && await pagesIn(there) >= await pagesIn(sent) ? { ...before, keepPlan: true } : found;
  };
  /** The file has the name this page would take, but it is a page the walker deleted: its devices are not on this one, and it draws something else. */
  const isAnotherPage = async (file, page, floor) => {
    const ofWalk = Object.values(file.walkDevices || {}).flatMap((devices) => Object.keys(devices || {}));
    if (!ofWalk.some((id) => holds(file, { suite_device_id: id })) || file.plotJob) return false;
    return !(await onto(page, file, floor)).same;
  };
  /** This page as that file's drawing. A new version follows the walk's name for it, but one the crew typed stays. */
  const onFile = (part, file) => ({ ...part, document: file, ...(crewNamed(file) || (!file.filedAs && file.name !== part.name) ? { name: file.name } : { filedAs: part.name }) });
  /** A device of a Plot sheet that the walker moved to this floor stays on its sheet, which gets its words: Plot owns the spot. One of two copies is still on that floor too, and this one is its own. */
  const plotsOwn = (drawing) => {
    const { floor, nodes } = drawing;
    const sheets = [...filesOfOthers(floor, files, floors)].filter((file) => file.plotJob);
    const onSheet = new Map();
    for (const node of nodes) {
      const [file, ...more] = sheets.filter((one) => holds(one, node));
      if (!file || more.length || floors.some((other) => other !== floor && other.id !== floor.id && (other.nodes || []).some((one) => deviceId(one) === deviceId(node)))) continue;
      onSheet.set(file, [...(onSheet.get(file) || []), node]);
    }
    const gone = new Set([...onSheet.values()].flat());
    return {
      mine: gone.size ? { ...drawing, nodes: nodes.filter((node) => !gone.has(node)) } : drawing,
      away: [...onSheet].map(([file, some]) => ({ blob: drawing.blob, name: file.name, nodes: some, pageLocations: [], markups: [], pages: [], document: file, same: true, keepPlan: true, keepSpots: true })),
    };
  };
  const partsOf = async ({ floor, name, blob, nodes, pageLocations, pageIndexes }) => {
    const whole = { name, blob, nodes, pageLocations };
    const ofOthers = filesOfOthers(floor, files, floors);
    const homes = homesOf(nodes, ofOthers.size ? files.filter((file) => !ofOthers.has(file)) : files, floor.markups, floor.cameFrom);
    // A drawing that nothing on it tells: the walk's own id for each page says which file it is, whatever it draws or is called now.
    if (!homes.size && !floor.cameFrom) {
      const count = await pagesIn(blob);
      const owns = Array.from({ length: count }, (_, index) => {
        const page = `walkthru:${walkPageId(floor, index + 1, pageIndexes)}`;
        const sheet = files.find((file) => file.plotJob && file.walkPage === page);
        return sheet ? { file: sheet, pageNumber: 1 } : pageSentAs(page, files);
      });
      const whole = owns.every((own) => own?.file === owns[0]?.file);
      if (owns.every(Boolean) && (await Promise.all([...new Set(owns.map(({ file }) => file))].map(async (file) => await pagesIn(await read(file)) === (whole ? count : 1)))).every(Boolean)) {
        owns.forEach((own, index) => homes.set(index, { ...own, score: 0 }));
      }
    }
    // The job it was made from is here without this sheet: it was deleted here, and an empty page doesn't bring it back.
    if (!homes.size && !nodes.length && floor.cameFrom && files.some(({ plotJob }) => plotJob?.jobId === floor.cameFrom.jobId)) return [];
    const reused = async (part) => {
      // Two drawings of a walk can have one name: each goes to the file that is the same.
      const named = files.filter((entry) => cameAs(entry) === part.name && !entry.plotJob);
      for (const entry of named.length > 1 ? named : []) {
        const found = await onto(part.blob, entry, floor);
        if (found.same) return { ...onFile(part, entry), ...found };
      }
      const [file] = named;
      if (!file && copy && floor.name) {
        const ends = ` - ${pdfBase(floor.name)}.pdf`;
        for (const entry of files.filter((one) => !one.plotJob && cameAs(one)?.endsWith(ends))) {
          const found = await onto(part.blob, entry, floor);
          if (found.same) return { ...part, ...found, name: entry.name, document: entry };
        }
      }
      if (!file) return part;
      const there = await read(file);
      const found = await onto(part.blob, file, floor);
      if (found.same) return { ...onFile(part, file), ...found };
      // Only its form boxes changed: a new version of that file, not a second one.
      return await sameUnderTheForm(await bytesOf(there), await bytesOf(found.blob), loadPdfLib) ? { ...onFile(part, file), blob: found.blob } : part;
    };
    const pageMarkups = (index) => (floor.markups || []).filter((markup) => markup.pageNumber === index + 1).map((markup) => alone(markup, 1, floor.id));
    if (!homes.size) {
      if (!floor.pageNames) return [await reused(whole)];
      // A job file's own pages, each its own file as it was sent.
      const pages = await splitPages(blob, loadPdfLib);
      return Promise.all(pages.map((page, index) => reused({
        name: floor.pageNames[index] || name, blob: page, nodes: onPage(nodes, index), pageLocations: onPage(pageLocations, index), markups: pageMarkups(index), pages: [[index + 1, 1]],
      })));
    }
    const used = [...homes.values()];
    const { file } = used[0];
    // A walk made from drawings here has each page as a plan of its own: one page of a longer PDF is never the whole of it.
    if (floor.cameFrom?.app === 'survey' && homes.has(0) && !file.plotJob) {
      const there = await read(file);
      if (await pagesIn(there) > 1) {
        const { pageNumber } = homes.get(0);
        const loose = nodes.filter((node) => node?.page_index !== 0);
        const part = ontoPage({ name, blob, nodes, pageLocations, markups: pageMarkups(0), pages: [[1, 1]] }, { file, pageNumber }, there, 0, floor.id);
        return [{ ...part, nodes: [...part.nodes, ...loose] }];
      }
    }
    const isPageFile = (entry) => /, page \d+( \(\d+\))?$/.test(pdfBase(cameAs(entry)));
    const oneFilePerPage = isPageFile(file);
    if (!file.plotJob && !oneFilePerPage && [...homes].every(([index, home]) => home.file === file && home.pageNumber === index + 1)) {
      return [{ ...onFile(whole, file), ...await onto(blob, file, floor) }];
    }
    const parts = [];
    // A file here is the whole drawing, but its devices are not on the pages they
    // have in it: a device was moved in Walkthru, or pages were added or put in
    // another order. Where the devices were says nothing about the pages then,
    // so the pages themselves are compared.
    const main = used.map((home) => home.file).find((entry) => !entry.plotJob && !isPageFile(entry));
    let placed = null;
    let base = null;
    let changed = null;
    let keepPlan = false;
    if (main) {
      let there = await read(main);
      const look = async (other) => {
        const turned = await turnedAs(blob, other, loadPdfLib);
        return { turned, found: await samePages(turned || blob, other, loadPdfLib) };
      };
      let { turned, found } = await look(there);
      // The crew's own version on top draws every page anew: the plan the walk sent before says which page is which.
      const sent = !found || found.at.includes(null) ? await lastSent(main, floor, readFile) : null;
      if (sent && await pagesIn(there) >= await pagesIn(sent)) {
        const before = await look(sent);
        if (before.found) { ({ turned, found } = before); there = sent; keepPlan = !found.at.includes(null); }
      }
      if (found) {
        const { at, count } = found;
        const allHere = used.every((home) => home.file === main);
        // A page that has a file of its own is not also the one that looks like it here.
        for (const [index, home] of homes) if (home.file !== main) at[index] = null;
        if (allHere && at.length === count && at.every((to, index) => to == null || to === index)) {
          return [{ ...onFile(whole, main), ...(turned ? { blob: turned } : {}), same: at.every((to) => to != null), ...(keepPlan ? { keepPlan } : {}) }];
        }
        // Pages changed and moved at once. The devices on a page say which one it was; when they
        // can't, the drawing comes in as a file of its own, as it did before.
        if (at.includes(null) && at.filter((to) => to != null).length < count) {
          changed = pagesByDevices(at, count, homes, main);
          if (!changed && allHere) return [await reused(whole)];
          for (const [index, pageNumber] of changed || []) at[index] = pageNumber - 1;
        }
      }
      placed = found?.at || null;
      base = there;
    }
    const anyPlot = used.some((home) => home.file.plotJob);
    const pages = await splitPages(blob, loadPdfLib);
    if (changed?.size) {
      // A new version of the file: its pages stay where they are, and the changed ones get their new drawing.
      const onMain = [...pages.keys()].filter((index) => placed[index] != null);
      const moved = (rows) => onMain.flatMap((index) => onPage(rows, index, placed[index]));
      parts.push({
        name: main.name, document: main, same: false, blob: await withPages(base, new Map([...changed].map(([index, pageNumber]) => [pageNumber, pages[index]])), loadPdfLib),
        nodes: moved(nodes), pageLocations: moved(pageLocations), pages: onMain.map((index) => [index + 1, placed[index] + 1]),
        markups: onMain.flatMap((index) => pageMarkups(index).map((markup) => alone(markup, placed[index] + 1, floor.id))),
      });
    }
    for (const [index, page] of pages.entries()) {
      if (changed?.size && placed[index] != null) continue;
      const markups = pageMarkups(index);
      const part = { name, blob: page, nodes: onPage(nodes, index), pageLocations: onPage(pageLocations, index), markups, pages: [[index + 1, 1]] };
      const pageName = `${pdfBase(name)}, page ${index + 1}.pdf`;
      const sibling = oneFilePerPage && !file.plotJob ? `${pdfBase(cameAs(file)).replace(/, page \d+( \(\d+\))?$/, '')}, page ${index + 1}.pdf` : pageName;
      const byName = files.find((entry) => cameAs(entry) === sibling);
      const byDevices = ownHome(homes, index);
      const named = byName && !byDevices && await isAnotherPage(byName, page, floor) ? null : byName;
      const home = (byDevices && !(placed && byDevices.file === main) ? byDevices : null)
        || (placed?.[index] != null ? { file: main, pageNumber: placed[index] + 1 } : null)
        || (named ? { file: named, pageNumber: 1 } : null);
      if (!home) {
        // A Plot job already has this walk's sheets: an empty page adds none.
        if (part.nodes.length || !anyPlot) parts.push({ ...part, name: sibling });
        continue;
      }
      if (home.file.plotJob) {
        // Plot owns its sheet and the spots on it: only the devices' words change.
        // One that is on another file here stays there, and gets its words there.
        const elsewhere = new Map();
        for (const node of part.nodes) {
          const at = holds(home.file, node) ? null : files.filter((entry) => holds(entry, node));
          if (at?.length === 1) elsewhere.set(at[0], [...(elsewhere.get(at[0]) || []), node]);
        }
        // On the very page Plot printed, a device the walker added has its spot, and so does a mark they drew.
        const added = home.whole ? part.nodes.filter((node) => !files.some((entry) => holds(entry, node))) : [];
        const away = new Set([...added, ...[...elsewhere.values()].flat()]);
        const words = (document, some, pageLocations = [], pages = []) => ({ ...part, pages, pageLocations, name: document.name, nodes: some, markups: [], document, same: true, keepPlan: true, keepSpots: true });
        parts.push(words(home.file, part.nodes.filter((node) => !away.has(node)), part.pageLocations, [[index + 1, home.pageNumber]]));
        for (const [entry, some] of elsewhere) parts.push(words(entry, some));
        if (added.length || (home.whole && markups.length)) {
          const at = home.pageNumber;
          parts.push({
            ...part, name: home.file.name, document: home.file, same: true, keepPlan: true, blob: await read(home.file), pages: [[index + 1, at]],
            nodes: onPage(added, 0, at - 1), pageLocations: [], markups: markups.map((markup) => alone(markup, at, floor.id)),
          });
        }
        continue;
      }
      const there = await read(home.file);
      if (await pagesIn(there) === 1) {
        parts.push({ ...part, name: home.file.name, document: home.file, ...await onto(page, home.file, floor) });
      } else {
        parts.push(ontoPage({ ...part, nodes, pageLocations }, home, there, index, floor.id));
      }
    }
    // A node on no page still travels, with no spot.
    const loose = nodes.filter((node) => !Number.isInteger(node?.page_index) || node.page_index >= pages.length);
    if (loose.length && parts.length) parts[0] = { ...parts[0], nodes: [...parts[0].nodes, ...loose] };
    return parts;
  };
  return async (drawing) => {
    const { mine, away } = plotsOwn(drawing);
    const parts = [...await partsOf(mine), ...away];
    for (const part of parts) if (part.same) onReuse?.(part.document.name);
    return parts;
  };
}

/** The markers this walk or Plot job put in the Project, and if it still has each one. */
function walkMarkers({ walk, files, touchedIds, isWalk }) {
  const incoming = new Set((walk?.floors || []).flatMap((floor) => (floor?.nodes || []).map(deviceId)));
  const touched = new Set(touchedIds);
  const jobId = walk?.walk?.id;
  // One that another walk brought, a duplicate of this one say, was never this walk's to lose.
  const walksOf = new Map();
  for (const file of isWalk ? files : []) for (const [id, devices] of Object.entries(file.walkDevices || {})) for (const suiteId of Object.keys(devices)) walksOf.set(suiteId, [...(walksOf.get(suiteId) || []), id]);
  const ofOther = (suiteId) => walksOf.has(suiteId) && !walksOf.get(suiteId).includes(jobId);
  // But one deleted in the duplicate itself, on a second visit say, is gone.
  const lost = new Set(walk?.walk?.gone || []);
  // A walk's device Plot has no Block for never was in the job. A file from before Survey kept the list can't tell.
  const sentBy = files.map((file) => (!isWalk && file.plotJob?.jobId === jobId ? file.plotJob.devices : null)).filter(Boolean);
  const neverIn = ({ suiteId }) => sentBy.length > 0 && !incoming.has(suiteId) && !sentBy.some((devices) => devices[suiteId]);
  // A copy the job no longer has, though the device it was made from is still in it.
  const nodes = isWalk ? [] : (walk?.floors || []).flatMap((floor) => floor?.nodes || []);
  const made = new Set(files.flatMap((file) => Object.values(file.markers || {}).map((marker) => marker?.suiteWalkBaseline?.from)));
  const copyGone = ({ suiteId, suiteWalkBaseline: { from } }) => !isWalk && Boolean(from)
    && nodes.every((node) => deviceId(node) !== suiteId || (node.id !== from && made.has(node.id)));
  return files.flatMap((file) => {
    const markers = Object.entries(file.markers).filter(([, marker]) => marker && !marker.deleted && !marker.deletedAt && marker.suiteId);
    // A file of this walk or job: it was just updated, or its devices were here before.
    const own = file.plotJob || !isWalk ? file.plotJob?.jobId === jobId
      : touched.has(file.id) || markers.some(([, marker]) => marker.suiteWalkBaseline && incoming.has(marker.suiteId));
    if (!own) return [];
    // One made here and sent (sentJob.js) that never came back under another id was never the walk's or the job's to lose.
    return markers.filter(([key, marker]) => marker.suiteWalkBaseline && marker.suiteWalkBaseline.from !== (marker.id || key) && (!neverIn(marker) || marker.suiteGone === 'job'))
      .map(([key, marker]) => ({ fileId: file.id, key, marker, gone: !neverIn(marker) && ((!incoming.has(marker.suiteId) && (lost.has(marker.suiteId) || !ofOther(marker.suiteId))) || copyGone(marker)) }));
  });
}

/**
 * Devices a walk or Plot job brought here that someone deleted in Survey (KAL-1055): each
 * file keeps which ones it got, and none of the files holds them now. Sent again, they
 * stay out (leftOutHere), and Plot is told. A copy has the shared id of the device it was
 * made from, so it is told from it by the job's own id for it (`nativeId`).
 * @param {Array<{markers:object, plotJob?:object|null, walkDevices?:object|null, sentToPlot?:object|null}>} files
 * @returns {Map<string, {suiteId:string, tag:string, pageId:string, nativeId?:string}>} by shared id, a second one by copyKey
 */
export function deletedJobDevices(files, jobId, { copiedFrom = null, walkIds: madeFrom = null } = {}) {
  const here = new Map();
  for (const [key, marker] of (files || []).flatMap((file) => Object.entries(file?.markers || {}))) {
    if (!marker || marker.deleted || marker.deletedAt) continue;
    here.set(marker.suiteId || key, [...(here.get(marker.suiteId || key) || []), marker.suiteWalkBaseline?.from]);
  }
  const walkIds = new Map();
  for (const file of files || []) {
    for (const [suiteId, [, , ...ids]] of Object.entries(file?.walkDevices?.[jobId] || {})) walkIds.set(suiteId, new Set([...(walkIds.get(suiteId) || []), ...ids]));
  }
  const gone = new Map();
  for (const file of jobId ? files || [] : []) {
    const plots = file?.plotJob?.jobId === jobId ? file.plotJob.devices : null;
    const came = { ...file?.walkDevices?.[jobId], ...plots };
    for (const [suiteId, [tag, pageId, ...ids]] of Object.entries(came)) {
      const live = here.get(suiteId) || [];
      if (!ids.length) { if (!live.length) gone.set(suiteId, { suiteId, tag, pageId }); continue; }
      // One that came before Survey kept the job's own ids could be any of them.
      if (live.some((from) => !from)) continue;
      // So could one a walk brought and Plot's job took over: it has Plot's id now.
      if (!plots?.[suiteId] && live.some((from) => !walkIds.get(suiteId)?.has(from))) continue;
      for (const nativeId of ids.filter((id) => !live.includes(id) && gone.get(suiteId)?.nativeId !== id)) {
        gone.set(gone.has(suiteId) ? copyKey(suiteId, nativeId) : suiteId, { suiteId, tag, pageId, nativeId });
      }
    }
  }
  // Found here, sent to Plot and deleted since: Plot may have taken it.
  for (const file of jobId ? files || [] : []) {
    for (const [suiteId, [tag, pageId]] of Object.entries({ ...file?.sentToPlot?.[SENT_TO_NEW_JOB]?.devices, ...file?.sentToPlot?.[jobId]?.devices })) {
      if (!here.has(suiteId) && !gone.has(suiteId)) gone.set(suiteId, { suiteId, tag, pageId });
    }
  }
  // A duplicated walk has the first one's devices under ids of its own, and so has a Plot job those of the walks it was made from.
  for (const { suiteId, tag, pageId } of [copiedFrom, ...(madeFrom || [])].flatMap((id) => (id && id !== jobId ? [...deletedJobDevices(files, id).values()] : []))) {
    if (!here.has(suiteId) && !gone.has(suiteId)) gone.set(suiteId, { suiteId, tag, pageId });
  }
  return gone;
}

/**
 * Where each device this walk or Plot job brought is now, by shared id, and by copyKey when the job has copies of it. One that
 * went to another sheet there goes to that sheet here too (KAL-1055). A device
 * on two of its files was copied in Survey, and stays as it is. A Plot job also
 * takes over the devices of the walk it was made from: they carry the same ids.
 * @returns {Map<string, {documentId:string, key:string, marker:object}>}
 */
export function deviceHomes(files, jobId, { fromPlot = false } = {}) {
  const homes = new Map();
  const twice = new Set();
  for (const file of jobId ? files || [] : []) {
    const walkOnly = fromPlot && !file.plotJob && Object.keys(file.walkDevices || {}).length > 0;
    if (file.plotJob?.jobId !== jobId && !file.walkDevices?.[jobId] && !walkOnly) continue;
    for (const [key, marker] of Object.entries(file.markers || {})) {
      if (!marker?.suiteWalkBaseline || marker.deleted || marker.deletedAt || !marker.suiteId) continue;
      const { suiteId, suiteWalkBaseline: { from } } = marker;
      for (const name of from ? [suiteId, copyKey(suiteId, from)] : [suiteId]) {
        if (homes.has(name)) twice.add(name);
        homes.set(name, { documentId: file.id, key, marker });
      }
    }
  }
  for (const name of twice) homes.delete(name);
  return homes;
}

/**
 * The files that already are a drawing of this walk or job, by the hash of their bytes: they have its devices or marks, or
 * one of its drawings has their name. No other drawing of it may be taken for one of them (KAL-1055).
 */
export function bytesTaken(files, walk) {
  const jobId = walk?.walk?.id;
  const floors = walk?.floors || [];
  const names = new Set(floors.flatMap((floor) => floor.pageNames || [pdfName(walk.walk?.name, floor, floors.length)]));
  const has = (file) => file.plotJob?.jobId === jobId || Object.keys(file.walkDevices?.[jobId] || {}).length > 0 || file.jobMarks?.[jobId]?.length > 0 || names.has(cameAs(file));
  return new Map((jobId ? files || [] : []).filter((file) => file.content_sha256 && has(file)).map((file) => [file.content_sha256, file.id]));
}

/** The Plot job's drawings that are here and were not in the job this time: their sheets were deleted in Plot. */
export function drawingsGone(files, jobId, stillIn) {
  const own = (files || []).filter((file) => jobId && file.plotJob?.jobId === jobId);
  // An older double of a drawing that is still in the job has its name; one somebody duplicated here has its sheet (KAL-1055).
  const pagesOf = (file) => (file.plotJob.pages || []).map((page) => page?.nativeId).filter(Boolean);
  const inJob = own.filter((file) => stillIn.has(file.id));
  const [names, sheets] = [new Set(inJob.map(cameAs)), new Set(inJob.flatMap(pagesOf))];
  return drawingNames(own.filter((file) => !names.has(cameAs(file)) && !pagesOf(file).some((id) => sheets.has(id))));
}

const drawingNames = (files) => [...new Set(files.map((file) => file.name).filter(Boolean))]
  .map((name) => name.replace(/\.pdf$/i, '')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

/**
 * The drawings this walk put devices or marks on and did not send this time: the walker deleted those pages (KAL-1055).
 * One with devices of another walk, or one a Plot job took over, is not only this walk's to lose.
 */
export function walkDrawingsGone({ walk, files, touchedIds, isWalk, result }) {
  const jobId = walk?.walk?.id;
  if (!isWalk || !jobId || result?.skippedFloors?.length) return [];
  const [touched, incoming, marks] = [new Set(touchedIds), new Set((walk.floors || []).flatMap((floor) => (floor?.nodes || []).map(deviceId))), new Set(result?.markIds)];
  const hers = (lists) => Object.entries(lists || {}).filter(([, list]) => Object.keys(list || {}).length).map(([id]) => id);
  return drawingNames((files || []).filter((file) => {
    const from = new Set([...hers(file.walkDevices), ...hers(file.jobMarks)]);
    if (file.plotJob || touched.has(file.id) || from.size !== 1 || !from.has(jobId)) return false;
    return !Object.keys(file.walkDevices?.[jobId] || {}).some((id) => incoming.has(id)) && !(file.jobMarks?.[jobId] || []).some((id) => marks.has(id));
  }));
}

/** "Camera 4": the devices this walk or Plot job put in the Project and no longer has. */
export function devicesGone(input) {
  const names = new Map(walkMarkers(input).filter(({ gone }) => gone).map(({ marker }) => [marker.suiteId, marker.name || 'no Tag']));
  return [...names.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** How many of the marks this walk or Plot job put on the drawings it came to are here and no longer in it. */
export function marksGone({ walk, files, touchedIds, newIds, result }) {
  // With a drawing left out, nobody can say what it has.
  if (result?.skippedFloors?.length) return 0;
  const [incoming, touched] = [new Set(result?.markIds), new Set([...touchedIds, ...(newIds?.keys() || [])])];
  return (files || []).filter((file) => touched.has(file.id))
    .reduce((sum, file) => sum + (file.jobMarks?.[walk?.walk?.id] || []).filter((id) => !incoming.has(id)).length, 0);
}

/**
 * Says it on the devices too: `suiteGone` ('walk' or 'job') on each one that is
 * no longer in it, taken off again when the device comes back.
 * @param {(documentId:string)=>Promise<object>} openDoc
 * @param {Map<string,string>|null} newIds a drawing that changed is a new document by now: old id to new
 */
export async function markDevicesGone({ openDoc, newIds = null, ...input }) {
  const word = input.isWalk ? 'walk' : 'job';
  const changes = new Map();
  for (const { fileId, key, marker, gone } of walkMarkers(input)) {
    if (gone ? marker.suiteGone === word : !marker.suiteGone) continue;
    changes.set(fileId, new Map(changes.get(fileId)).set(key, gone));
  }
  await fewAtOnce(changes, async ([fileId, keys]) => {
    const handle = await openDoc(newIds?.get(fileId) || fileId);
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
  });
}

/** The Categories that only got a new name in the walk or job since it last came here. */
export const categoriesRenamed = (files, walk) => categoryRenames(walk, (files || []).flatMap((file) => Object.values(file.markers || {})));
