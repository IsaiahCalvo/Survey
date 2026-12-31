// A job file sent into a Project again (#2632): which file in the Project each
// of its sheets already is, and whether the drawing changed.
//
//   - an unchanged sheet is reused: Plot writes new dates into every PDF it
//     exports, so "unchanged" compares the PDFs with those left out;
//   - a changed sheet becomes the new version of its earlier file, which
//     brings the marks and answers across (Dashboard's replaceDocId);
//   - only a sheet the Project doesn't have yet is added.
//
// A sheet is found by its file name ("<job> - B01 First Floor Plan.pdf").
// Plot renumbers sheets when one is put in between, and its page ids are those
// numbers, so a sheet with no file of its name is looked for by its title
// without the number, then as the same part of a list ("1 of 2" is now
// "1 of 3"), then by the name Plot keeps for the page when its number changes,
// then by its number (a sheet that got a new title).
//
// Each file keeps which job it is from and what that job called it, so a job
// or a file that got a new name is still found (KAL-1055).

import { dropLinksAway, keepOwnPictures } from '../../supabase/functions/_shared/suite/pdfOwnPictures.js';
import { plainPdfBytes } from '../utils/plainPdf.js';
import { everyRow } from '../../supabase/functions/_shared/suite/everyRow.js';
import { freeFileName } from './projectFileName.js';
import { PLOT_FIELD_MARK, PLOT_MARK_PIECE } from './jobReturn.js';
import { pageSentAs } from './sourcePages.js';

const pdfBase = (name) => String(name || '').trim().replace(/\.pdf$/i, '');
const SHEET_NUMBER = /^[A-Z]{1,3}\d{1,3}(?:\.\d+)?(?=\s|$)/i;

function sheetWords(label) {
  const number = SHEET_NUMBER.exec(label)?.[0] || '';
  const title = label.slice(number.length).trim().toLowerCase();
  // "Cable Schedule 2 of 3" is the second part, however many there are now.
  const part = /^(.*\S) (\d+) of \d+$/.exec(title);
  return { number: number.toLowerCase(), title, part: part ? `${part[1]} ${part[2]}` : title && `${title} 1` };
}

/** Entries whose key is used once, by that key. */
function byUnique(list, keyOf) {
  const seen = new Map();
  for (const entry of list) {
    const key = keyOf(entry);
    if (key) seen.set(key, seen.has(key) ? null : entry);
  }
  return seen;
}

/**
 * @param {string[]} names  the job's sheet file names
 * @param {Array<{id:string,name:string}>} files  the Project's current files, newest first
 * @param {string} jobName
 * @param {(names:string[], files:object[])=>Map<string, object>} [byDevices]  asked before the titles: two sheets can swap those
 * @param {Map<string, {id:string,name:string}>} [known]  the sheets something surer than a name tells: two can swap their names too
 * @param {(of:string|object)=>string|null} [pageOf]  the job's own name for a sheet's or a file's page, which stays when its number changes
 * @returns {Map<string, {id:string,name:string}>}  sheet name -> the file it already is
 */
export function matchJobSheets(names, files, jobName, byDevices = () => new Map(), known = new Map(), pageOf = () => null) {
  const found = new Map();
  const taken = new Set();
  const take = (name, file) => { found.set(name, file); taken.add(file.id); };
  const newest = new Map();
  for (const file of files) if (!newest.has(file.name)) newest.set(file.name, file);
  for (const [name, file] of known) take(name, file);
  for (const name of names) if (!found.has(name) && newest.has(name) && !taken.has(newest.get(name).id)) take(name, newest.get(name));
  const rest = names.filter((name) => !found.has(name));
  for (const [name, file] of byDevices(rest, files.filter((one) => !taken.has(one.id)))) take(name, file);

  const labelled = (entry, name) => {
    const base = pdfBase(name);
    return base.startsWith(`${jobName} - `) ? { entry, page: pageOf(entry), ...sheetWords(base.slice(jobName.length + 3)) } : null;
  };
  for (const key of ['title', 'part', 'page', 'number']) {
    const sheets = names.filter((name) => !found.has(name)).map((name) => labelled(name, name)).filter(Boolean);
    // A set that once came in twice has two files of each name: the newest is the one.
    const left = [...newest.values()].filter((file) => !taken.has(file.id)).map((file) => labelled(file, file.name)).filter(Boolean);
    const leftBy = byUnique(left, (sheet) => sheet[key]);
    for (const [value, sheet] of byUnique(sheets, (entry) => entry[key])) {
      const file = sheet && leftBy.get(value);
      // Another page has that number now (KAL-1055).
      if (key === 'number' && file?.page && sheet.page && file.page !== sheet.page) continue;
      if (file) take(sheet.entry, file.entry);
    }
  }
  return found;
}

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** What a PDF draws, as one hash: the file without its dates, writer and file id. Null when unreadable. */
export async function pdfDrawingHash(bytes, loadPdfLib = () => import('pdf-lib')) {
  try {
    const { PDFDocument, PDFName } = await loadPdfLib();
    const doc = await PDFDocument.load(await plainPdfBytes(bytes), { updateMetadata: false });
    const { trailerInfo } = doc.context;
    if (trailerInfo.Info) doc.context.delete(trailerInfo.Info);
    delete trailerInfo.Info;
    delete trailerInfo.ID;
    const key = PDFName.of('Metadata');
    const metadata = doc.catalog.get(key);
    if (metadata) {
      doc.context.delete(metadata);
      doc.catalog.delete(key);
    }
    const plain = await doc.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false });
    return hex(await crypto.subtle.digest('SHA-256', plain));
  } catch {
    return null;
  }
}

// pdf-lib rests after every 100 objects unless told otherwise, and a job has many drawings to read.
const PARSE_SPEED = 1500;
const PAGE_KEYS = ['MediaBox', 'CropBox', 'Rotate', 'Resources', 'Contents', 'Annots', 'Group'];
const NOT_DRAWN = new Set(['/Parent', '/P', '/Metadata', '/PieceInfo', '/LastModified', '/StructParent', '/StructParents']);

/**
 * What each page draws, one entry a page, whatever file it sits in: a page cut
 * out of a PDF and put back in another keeps its entry, where the file's own
 * hash changes (KAL-1005). Null when unreadable.
 */
export async function pdfPageDrawings(bytes, loadPdfLib = () => import('pdf-lib'), keys = PAGE_KEYS) {
  try {
    const pdfLib = await loadPdfLib();
    const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFStream } = pdfLib;
    const doc = await PDFDocument.load(await plainPdfBytes(bytes), { updateMetadata: false, ignoreEncryption: true, parseSpeed: PARSE_SPEED });
    // A page alone and the same page in its set list different pictures, fonts and links, and draw the same.
    for (const page of doc.getPages()) {
      keepOwnPictures(pdfLib, doc, page);
      dropLinksAway(pdfLib, doc, page);
    }
    const known = new Map();
    const say = async (object) => {
      if (object instanceof PDFRef) {
        if (known.has(object)) return known.get(object);
        known.set(object, 'loop');
        const words = await say(doc.context.lookup(object));
        const short = words.length > 1024 ? hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(words))) : words;
        known.set(object, short);
        return short;
      }
      if (object instanceof PDFStream) {
        const data = hex(await crypto.subtle.digest('SHA-256', object.getContents()));
        return `${await say(object.dict)}${data}`;
      }
      if (object instanceof PDFDict) {
        const parts = [];
        for (const [key, value] of object.entries()) {
          if (!NOT_DRAWN.has(key.toString()) && key.toString() !== '/Length') parts.push(`${key} ${await say(value)}`);
        }
        return `<<${parts.sort().join(' ')}>>`;
      }
      if (object instanceof PDFArray) {
        const parts = [];
        for (const value of object.asArray()) parts.push(await say(value));
        return `[${parts.join(' ')}]`;
      }
      return String(object);
    };
    const pages = [];
    for (const page of doc.getPages()) {
      const parts = [];
      for (const key of keys) {
        const value = page.node.getInheritableAttribute(PDFName.of(key));
        // A page that says it isn't turned lies as one that says nothing.
        if (value && !(key === 'Rotate' && page.getRotation().angle % 360 === 0)) parts.push(`${key} ${await say(value)}`);
      }
      pages.push(parts.join('\n'));
    }
    return pages;
  } catch {
    return null;
  }
}

/**
 * The plan the last send brought to a drawing the crew has since given a version of its own, or null. A drawing that
 * started here never was sent: what went out is the version its page names.
 */
export async function lastSent(file, floor, readFile) {
  const id = file.planFrom || String(floor?.startedAs || (floor?.cameFrom?.app === 'survey' ? floor.cameFrom.nativeId : '')).replace(/:[^:]*$/, '');
  const path = id !== file.id && file.earlierPaths?.[id];
  return path ? readFile(path).catch(() => null) : null;
}

export async function sameDrawing(a, b, loadPdfLib) {
  if (a.length === b.length && a.every((byte, index) => byte === b[index])) return true;
  const [pagesOne, pagesTwo] = await Promise.all([pdfPageDrawings(a, loadPdfLib), pdfPageDrawings(b, loadPdfLib)]);
  if (pagesOne && pagesTwo) return pagesOne.length === pagesTwo.length && pagesOne.every((page, index) => page === pagesTwo[index]);
  const [one, two] = await Promise.all([pdfDrawingHash(a, loadPdfLib), pdfDrawingHash(b, loadPdfLib)]);
  return Boolean(one) && one === two;
}

/** The same pages, whatever sits on top of them: a form with another answer typed in it (KAL-1033). */
export async function sameUnderTheForm(a, b, loadPdfLib) {
  const drawn = PAGE_KEYS.filter((key) => key !== 'Annots');
  const [was, now] = await Promise.all([a, b].map((bytes) => pdfPageDrawings(bytes, loadPdfLib, drawn)));
  return Boolean(was && now) && was.length === now.length && was.every((page, index) => page === now[index]);
}

/**
 * The document one of Survey's own job files was made from, when it is still
 * here with the same pages: the file's page names it. The marks inside the PDF
 * don't count, they travel beside it. Null when it is another drawing now.
 */
export async function ownDocumentOf({ floor, blob, documents, projectId = null, readFile, loadPdfLib }) {
  const [, id] = /^pages\/((?:device-)?[0-9a-f-]{36})\.pdf$/.exec(floor?.id || '') || [];
  const own = id && documents.find((doc) => doc.id === id && !doc.archived && !doc.user_archived_at && !doc.superseded_by && (!projectId || doc.project_id === projectId));
  const stored = own?.file_path && await Promise.resolve(readFile(own.file_path)).catch(() => null);
  if (!stored) return null;
  return await sameUnderTheForm(await bytesOf(stored), await bytesOf(blob), loadPdfLib) ? own : null;
}

/** The Project's current files (not archived, not an older version), newest first. */
async function currentFiles(supabase, projectId) {
  const { data, error } = await everyRow(() => supabase.from('documents').select('id, name, file_path')
    .eq('project_id', projectId).eq('archived', false).is('user_archived_at', null).is('superseded_by', null)
    .order('created_at', { ascending: false }));
  if (error) throw new Error('Could not read the Project\'s files. Check your connection and try again.');
  return data || [];
}

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());

/** What a page or file is called without its sheet number: "B01 First Floor" is "first floor". */
export const pageTitle = (name) => sheetWords(pdfBase(name)).title;

/** A mark's id in the walk it was drawn in, also when Plot sends it on in pieces. */
export const markInWalk = (id) => String(id || '').replace(PLOT_FIELD_MARK, '').replace(PLOT_MARK_PIECE, '');

/** The walk's marks a Plot sheet has, by the id they had in the walk. */
export const walkMarksOn = (floor) => new Set((floor?.markups || []).map(({ mark }) => String(mark?.id || ''))
  .filter((id) => id.startsWith(PLOT_FIELD_MARK)).map((id) => id.slice(PLOT_FIELD_MARK.length).replace(PLOT_MARK_PIECE, '')));

/**
 * The file each sheet came from, for a sheet no name finds: "High School 1" in
 * the walk is "B02 High School 1 — Basement" in the Plot job made from it. Its
 * devices tell: most of the devices of each must be on the other, all on one
 * page. Then its marks do, then the page of a drawing made here that it started
 * as. Another Plot job's file is never taken.
 *
 * A page with none of these goes by its name: the pairs found say what the walk's
 * files start with, and the sheet has the title its page had there.
 */
async function filesOfTheWalk({ sheets, files, readMarks, jobId, titleOf }) {
  const out = new Map();
  const open = [];
  for (const file of sheets.length ? files : []) {
    const read = await readMarks(file.id);
    if (!read.plotJob?.jobId || read.plotJob.jobId === jobId) open.push({ file, ...read });
  }
  const left = () => open.filter(({ file }) => ![...out.values()].includes(file));
  const pairBy = (idsOnSheet, idsInFile) => {
    const pairs = [];
    for (const one of left()) {
      const here = idsInFile(one);
      for (const { floor } of here?.size ? sheets : []) {
        const wanted = idsOnSheet(floor);
        const both = [...here].filter((id) => wanted.has(id)).length;
        if (both) pairs.push({ floor, file: one.file, both, most: both * 2 > here.size && both * 2 > wanted.size });
      }
    }
    return pairs.sort((a, b) => b.both - a.both);
  };
  const take = (pairs) => pairs.forEach(({ floor, file }) => { if (!out.has(floor) && ![...out.values()].includes(file)) out.set(floor, file); });
  take(pairBy((floor) => new Set((floor?.nodes || []).map((node) => node.suite_device_id).filter(Boolean)), ({ markers }) => {
    const here = Object.values(markers || {}).filter((marker) => marker?.suiteId && (marker.suiteOrigin || marker.suiteWalkBaseline) && !marker.deleted && !marker.deletedAt);
    return here.some((marker) => (marker.pageNumber ?? 1) !== 1) ? null : new Set(here.map((marker) => marker.suiteId));
  }).filter(({ most }) => most));
  // Plot sends back only the marks it can draw, so one of the walk's own is enough.
  take(pairBy(walkMarksOn, ({ markPages }) => new Set(Object.keys(markPages || {}))));
  take(sheets.map(({ floor }) => ({ floor, file: pageSentAs(floor?.startedAs, left().map((one) => ({ ...one, id: one.file.id })))?.file.file })).filter(({ file }) => file));

  const starts = new Set([...out].flatMap(([floor, file]) => {
    const [title, name] = [titleOf(floor), pdfBase(file.name).toLowerCase()];
    return title && name.length > title.length && name.endsWith(title) ? [name.slice(0, -title.length)] : [];
  }));
  if (starts.size !== 1) return out;
  const [start] = starts;
  const byTitle = byUnique(sheets, ({ floor }) => titleOf(floor));
  const byName = byUnique(left().map(({ file }) => file), (file) => pdfBase(file.name).toLowerCase());
  for (const [title, sheet] of byTitle) {
    const file = sheet && !out.has(sheet.floor) && byName.get(`${start}${title}`);
    if (file) out.set(sheet.floor, file);
  }
  return out;
}

/** Whether the crew gave a file another name than the one it came with. Survey itself puts a number after a name that was taken. */
export function crewNamed({ name, filedAs }) {
  const [now, sent] = [pdfBase(name), pdfBase(filedAs)];
  return Boolean(sent) && now !== sent && now.replace(/ \(\d+\)$/, '') !== sent;
}

/** What this job called a file here when it sent it, under the job's name of today. Null when it isn't this job's, or nobody wrote it down. */
function calledInJob(file, { plotJob, filedAs }, { jobId, jobName }) {
  if (!jobId || plotJob?.jobId !== jobId) return null;
  const [now, job] = [pdfBase(file.name), String(plotJob.name || '').trim()];
  const renamed = filedAs ? crewNamed({ name: file.name, filedAs }) : !(job && now.startsWith(job));
  const base = renamed ? pdfBase(filedAs) : now;
  return base ? { renamed, name: `${job && base.startsWith(job) ? `${jobName}${base.slice(job.length)}` : base}.pdf` } : null;
}

/**
 * The sheets of a job a file here is for certain: made from the same page of the walk, else with the same plan drawn on
 * it. Two pages with no device on them, put in another order and renamed in one go, were taken for each other (KAL-1055).
 */
function samePages(names, files, { floorOf, marksOf }) {
  const found = new Map();
  for (const [onSheet, onFile] of [['walkPage', 'walkPage'], ['drawn', 'planDrawn']]) {
    const open = files.filter((file) => ![...found.values()].includes(file));
    const here = byUnique(open, (file) => marksOf(file)?.[onFile]);
    for (const [key, name] of byUnique(names.filter((one) => !found.has(one)), (one) => floorOf(one)?.[onSheet])) {
      const file = name && here.get(key);
      if (file) found.set(name, file);
    }
  }
  return found;
}

/** Most of the devices of each on the other, for sheets and files of one job. */
function sameDevices(names, files, { devicesIn, devicesOn }) {
  const found = new Map();
  for (const name of names) {
    const wanted = devicesOn(name);
    const file = wanted.size && files.find((one) => {
      const here = devicesIn(one);
      const both = [...here].filter((id) => wanted.has(id)).length;
      return both * 2 > here.size && both * 2 > wanted.size;
    });
    if (file && ![...found.values()].includes(file)) found.set(name, file);
  }
  return found;
}

/**
 * Where each sheet of a job lands in the Project.
 * @param {object} input
 * @param {Array<{name:string, floor:object}>} input.sheets  each file name with its walk floor
 * @param {(documentId:string)=>Promise<{markers:Record<string,object>, markupJobs:string[]}>} input.readMarks
 * @param {(path:string)=>Promise<Blob|null>} input.readFile
 * @param {Array<{id:string,name:string,file_path:string}>} [input.files]  the job's own files when it is in no Project, newest first
 * @param {boolean} [input.sure]  the job was sent into this Project, so its one sheet with the name of a file here is that file
 * @returns {Promise<(floor:object, blob:Blob)=>Promise<{document:object|null, same:boolean, keepName?:string, rename?:boolean}>>}  `keepName` is what the crew calls the file, `rename` says the file takes the name on `document`, `keepPlan` on it says its own new plan stays
 */
export async function openJobSheets({ supabase, projectId, jobId = null, jobName, sheets, readMarks, readFile, files: own = null, sure = false, loadPdfLib }) {
  const files = own || await currentFiles(supabase, projectId);
  const devicesOn = (floor) => new Set((floor?.nodes || []).map((node) => node.suite_device_id).filter(Boolean));
  // A file that holds a device or mark this job put there.
  const fromThisJob = async (file, floor) => {
    const { markers, markupJobs } = await readMarks(file.id);
    const devices = devicesOn(floor);
    return Boolean(jobId && markupJobs.includes(jobId))
      || Object.values(markers).some((marker) => marker?.suiteOrigin && devices.has(marker.suiteId));
  };

  // Two sheets with one title were filed as "X.pdf" and "X (2).pdf".
  const nameOf = new Map();
  for (const { name, floor } of sheets) nameOf.set(floor, freeFileName(name, nameOf.values()));
  const names = [...nameOf.values()];
  // This job's own files first, each by the name the job knows it by.
  const called = new Map();
  const devices = new Map();
  const ofJob = new Map();
  for (const file of files) {
    const read = await readMarks(file.id);
    const { plotJob, filedAs, markers } = read;
    if (jobId && plotJob?.jobId === jobId) ofJob.set(file.id, read);
    const name = calledInJob(file, { plotJob, filedAs }, { jobId, jobName });
    if (name) called.set(file.id, name);
    if (jobId && plotJob?.jobId === jobId) devices.set(file.id, new Set(Object.values(markers || {}).filter((marker) => marker?.suiteId && marker.suiteOrigin && !marker.deleted && !marker.deletedAt).map((marker) => marker.suiteId)));
  }
  const fileOf = new Map(files.map((file) => [file.id, file]));
  const inJob = [...files].sort((a, b) => called.has(b.id) - called.has(a.id)).map((file) => ({ ...file, name: called.get(file.id)?.name ?? file.name }));
  const floorOf = new Map([...nameOf].map(([floor, name]) => [name, floor]));
  const pageOf = (of) => (typeof of === 'string' ? floorOf.get(of)?.plotPages : ofJob.get(of.id)?.plotJob.pages)?.find((page) => page?.nativeId)?.nativeId || null;
  let found = new Map([...matchJobSheets(names, inJob, jobName, (left, open) => sameDevices(left, open, {
    devicesIn: (file) => devices.get(file.id) || new Set(), devicesOn: (name) => devicesOn(floorOf.get(name)),
  }), samePages(names, inJob.filter((file) => ofJob.has(file.id)), { floorOf: (name) => floorOf.get(name), marksOf: (file) => ofJob.get(file.id) }), pageOf)].map(([name, { id }]) => [name, fileOf.get(id)]));
  if (names.length === 1 && found.size && !sure
    && !(await fromThisJob(found.get(names[0]), sheets[0].floor))) {
    // One drawing named like the job may be anyone's file: keep both.
    found = new Map();
  }
  if (!found.size && names.length > 1) {
    // The job has a new name: the file that holds one of its devices or marks says
    // what it was called.
    for (const [floor, name] of nameOf) {
      if (!devicesOn(floor).size && !floor?.markups?.length) continue;
      const label = ` - ${pdfBase(name).slice(jobName.length + 3)}`;
      let filedAs = null;
      for (const file of files) {
        const base = pdfBase(file.name);
        if (base.endsWith(label) && await fromThisJob(file, floor)) { filedAs = base.slice(0, -label.length); break; }
      }
      if (filedAs) {
        const renamed = matchJobSheets(names.map((n) => `${filedAs}${n.slice(jobName.length)}`), files, filedAs);
        found = new Map([...renamed].map(([n, file]) => [`${jobName}${n.slice(filedAs.length)}`, file]));
        break;
      }
    }
  }

  const ofTheWalk = await filesOfTheWalk({
    sheets: [...nameOf].filter(([, name]) => !found.has(name)).map(([floor]) => ({ floor })),
    files: files.filter((file) => ![...found.values()].includes(file)), readMarks, jobId,
    titleOf: (floor) => sheetWords(pdfBase(nameOf.get(floor)).slice(jobName.length + 3)).title,
  });

  return async (floor, blob) => {
    const name = nameOf.get(floor);
    let document = found.get(name) || null;
    if (!document && ofTheWalk.has(floor)) {
      // One sheet can't take the place of a file with more pages.
      const file = ofTheWalk.get(floor);
      const there = await readFile(file.file_path).catch(() => null);
      const pages = there && await pdfPageDrawings(await bytesOf(there), loadPdfLib);
      // The crew may have added pages before it went out: then it had more than its PDF has.
      const went = (await readMarks(file.id)).sentPages?.pages?.length ?? 1;
      if (pages?.length === 1 && went === 1) document = file;
    }
    if (!document) return { document: null, same: false };
    // A file that can't be read is treated as changed: the new sheet goes in
    // as its next version and nothing on the old one is lost.
    const inTheJob = called.get(document.id);
    // A drawing that went out from here and first comes back: the name it had then says if the crew renamed it since.
    const marks = await readMarks(document.id);
    const went = ofTheWalk.get(floor) === document ? marks.sentPages?.name : null;
    // One a walk brought says what the walk called it, however long ago the crew renamed it.
    const keepName = inTheJob?.renamed || crewNamed({ name: document.name, filedAs: went }) || (ofTheWalk.get(floor) === document && crewNamed({ name: document.name, filedAs: marks.filedAs }));
    // The crew's own plan is on top, and only the Sheet's title block is new, such as its number: it stays, under the new name.
    if (floor?.drawn && floor.drawn === marks.planDrawn && marks.planFrom && marks.planFrom !== document.id) {
      const [mine, theirs] = await Promise.all([readFile(document.file_path), lastSent({ ...document, ...marks }, floor, readFile)].map((file) => Promise.resolve(file).catch(() => null)));
      if (mine && !(theirs && await sameDrawing(await bytesOf(mine), await bytesOf(theirs), loadPdfLib))) {
        const rename = !keepName && document.name !== name;
        return { document: { ...document, keepPlan: true, ...(rename ? { name } : {}) }, same: true, ...(rename ? { rename } : {}), ...(keepName ? { keepName: document.name } : {}) };
      }
    }
    const old = (inTheJob?.renamed ? inTheJob.name : document.name) === name ? await readFile(document.file_path).catch(() => null) : null;
    const now = old && await bytesOf(blob);
    const same = Boolean(old) && await sameDrawing(await bytesOf(old), now, loadPdfLib);
    const sent = old && !same ? await lastSent({ ...document, ...marks }, floor, readFile) : null;
    const keepPlan = Boolean(sent) && await sameDrawing(await bytesOf(sent), now, loadPdfLib);
    return {
      document: keepPlan ? { ...document, keepPlan } : document, same: same || keepPlan,
      ...(keepName ? { keepName: document.name } : {}),
    };
  };
}

// Plot files its sheets in its own Sections (Plot, SECTION_TITLES), so B01 is a
// floor plan there, not Geotechnical. The Sections it leaves blank are told
// apart by the last word of the sheet's title.
const PLOT_SECTIONS = { A: 'Cover', B: 'Floor plans', C: 'Risers', D: 'Schedules' };

/** What a Plot sheet is, for the list's Discipline: "B01 First Floor Plan" -> "Floor plans". '' with no sheet number. */
export function plotSheetKind(label) {
  const { number, title } = sheetWords(String(label || '').trim());
  if (!number) return '';
  const section = PLOT_SECTIONS[number.replace(/[\d.]+$/, '').toUpperCase()];
  if (section) return section;
  // A list too long for one sheet goes on: "Cable Schedule 1 of 2".
  const last = /(schedule|detail|plan)s?(?: \d+ of \d+)?$/.exec(title)?.[1];
  return { schedule: 'Schedules', detail: 'Details', plan: 'Floor plans' }[last] || 'Other';
}

/**
 * Saves what a Plot sheet is as its Discipline. One a person picked stays,
 * also when the sheet becomes a new version (`replacedId`).
 */
export async function savePlotSheetKind(supabase, { documentId, replacedId = null, label }) {
  const kind = plotSheetKind(label);
  if (!documentId || !kind) return;
  const ids = [...new Set([documentId, replacedId].filter(Boolean))];
  const { data, error } = await supabase.from('document_reviews').select('document_id, discipline').in('document_id', ids);
  if (error) return;
  const has = (id) => (data || []).find((row) => row.document_id === id)?.discipline;
  if (has(documentId)) return;
  await supabase.rpc('set_document_discipline', { p_document_id: documentId, p_discipline: has(replacedId) || kind });
}
