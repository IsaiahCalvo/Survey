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
// "1 of 3"), then by its number (a sheet that got a new title).

import { keepOwnPictures } from '../../supabase/functions/_shared/suite/pdfOwnPictures.js';
import { freeFileName } from './projectFileName.js';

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
 * @returns {Map<string, {id:string,name:string}>}  sheet name -> the file it already is
 */
export function matchJobSheets(names, files, jobName) {
  const found = new Map();
  const taken = new Set();
  const take = (name, file) => { found.set(name, file); taken.add(file.id); };
  const newest = new Map();
  for (const file of files) if (!newest.has(file.name)) newest.set(file.name, file);
  for (const name of names) if (newest.has(name)) take(name, newest.get(name));

  const labelled = (entry, name) => {
    const base = pdfBase(name);
    return base.startsWith(`${jobName} - `) ? { entry, ...sheetWords(base.slice(jobName.length + 3)) } : null;
  };
  for (const key of ['title', 'part', 'number']) {
    const sheets = names.filter((name) => !found.has(name)).map((name) => labelled(name, name)).filter(Boolean);
    // A set that once came in twice has two files of each name: the newest is the one.
    const left = [...newest.values()].filter((file) => !taken.has(file.id)).map((file) => labelled(file, file.name)).filter(Boolean);
    const leftBy = byUnique(left, (sheet) => sheet[key]);
    for (const [value, sheet] of byUnique(sheets, (entry) => entry[key])) {
      const file = sheet && leftBy.get(value);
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
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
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
    const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
    // A page alone and the same page in its set list different pictures and draw the same.
    for (const page of doc.getPages()) keepOwnPictures(pdfLib, doc, page);
    const known = new Map();
    const say = async (object) => {
      if (object instanceof PDFRef) {
        if (known.has(object)) return known.get(object);
        known.set(object, 'loop');
        const words = await say(doc.context.lookup(object));
        const short = words.length > 64 ? hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(words))) : words;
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
        if (value) parts.push(`${key} ${await say(value)}`);
      }
      pages.push(parts.join('\n'));
    }
    return pages;
  } catch {
    return null;
  }
}

export async function sameDrawing(a, b, loadPdfLib) {
  const [one, two] = await Promise.all([pdfDrawingHash(a, loadPdfLib), pdfDrawingHash(b, loadPdfLib)]);
  if (one && one === two) return true;
  const [pagesOne, pagesTwo] = await Promise.all([pdfPageDrawings(a, loadPdfLib), pdfPageDrawings(b, loadPdfLib)]);
  return Boolean(pagesOne && pagesTwo) && pagesOne.length === pagesTwo.length && pagesOne.every((page, index) => page === pagesTwo[index]);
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
  const [, id] = /^pages\/([0-9a-f-]{36})\.pdf$/.exec(floor?.id || '') || [];
  const own = id && documents.find((doc) => doc.id === id && !doc.archived && !doc.user_archived_at && !doc.superseded_by && (!projectId || doc.project_id === projectId));
  const stored = own?.file_path && await Promise.resolve(readFile(own.file_path)).catch(() => null);
  if (!stored) return null;
  return await sameUnderTheForm(await bytesOf(stored), await bytesOf(blob), loadPdfLib) ? own : null;
}

/** The Project's current files (not archived, not an older version), newest first. */
async function currentFiles(supabase, projectId) {
  const { data, error } = await supabase.from('documents').select('id, name, file_path')
    .eq('project_id', projectId).eq('archived', false).is('user_archived_at', null).is('superseded_by', null)
    .order('created_at', { ascending: false });
  if (error) throw new Error('Could not read the Project\'s files. Check your connection and try again.');
  return data || [];
}

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());

/**
 * The file each sheet's devices are on, for a sheet no name finds: "High School 1"
 * in the walk is "B02 High School 1 — Basement" in the Plot job made from it.
 * Most of the devices of each must be on the other, all on one page, and another
 * Plot job's file is never taken.
 */
async function filesByDevices({ sheets, files, readMarks, jobId }) {
  const wanted = sheets.filter(({ devices }) => devices.size);
  const pairs = [];
  for (const file of wanted.length ? files : []) {
    const { markers, plotJob } = await readMarks(file.id);
    const here = Object.values(markers || {}).filter((marker) => marker?.suiteId && marker.suiteOrigin && !marker.deleted && !marker.deletedAt);
    if (!here.length || (plotJob?.jobId && plotJob.jobId !== jobId) || here.some((marker) => (marker.pageNumber ?? 1) !== 1)) continue;
    for (const { floor, devices } of wanted) {
      const both = here.filter((marker) => devices.has(marker.suiteId)).length;
      if (both * 2 > here.length && both * 2 > devices.size) pairs.push({ floor, file, both });
    }
  }
  const out = new Map();
  for (const { floor, file } of pairs.sort((a, b) => b.both - a.both)) {
    if (!out.has(floor) && ![...out.values()].includes(file)) out.set(floor, file);
  }
  return out;
}

/**
 * Where each sheet of a job lands in the Project.
 * @param {object} input
 * @param {Array<{name:string, floor:object}>} input.sheets  each file name with its walk floor
 * @param {(documentId:string)=>Promise<{markers:Record<string,object>, markupJobs:string[]}>} input.readMarks
 * @param {(path:string)=>Promise<Blob|null>} input.readFile
 * @param {Array<{id:string,name:string,file_path:string}>} [input.files]  the job's own files when it is in no Project, newest first
 * @param {boolean} [input.sure]  the job was sent into this Project, so its one sheet with the name of a file here is that file
 * @returns {Promise<(floor:object, blob:Blob)=>Promise<{document:object|null, same:boolean}>>}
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
  let found = matchJobSheets(names, files, jobName);
  if (names.length === 1 && found.size && !sure
    && !(await fromThisJob(found.get(names[0]), sheets[0].floor))) {
    // One drawing named like the job may be anyone's file: keep both.
    found = new Map();
  }
  if (!found.size && names.length > 1) {
    // The job has a new name: the file that holds one of its devices says
    // what it was called.
    for (const [floor, name] of nameOf) {
      if (!devicesOn(floor).size) continue;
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

  const byDevices = await filesByDevices({
    sheets: [...nameOf].filter(([, name]) => !found.has(name)).map(([floor]) => ({ floor, devices: devicesOn(floor) })),
    files: files.filter((file) => ![...found.values()].includes(file)), readMarks, jobId,
  });

  return async (floor, blob) => {
    const name = nameOf.get(floor);
    let document = found.get(name) || null;
    if (!document && byDevices.has(floor)) {
      // One sheet can't take the place of a file with more pages.
      const file = byDevices.get(floor);
      const there = await readFile(file.file_path).catch(() => null);
      const pages = there && await pdfPageDrawings(await bytesOf(there), loadPdfLib);
      if (pages?.length === 1) document = file;
    }
    if (!document) return { document: null, same: false };
    // A file that can't be read is treated as changed: the new sheet goes in
    // as its next version and nothing on the old one is lost.
    const old = document.name === name ? await readFile(document.file_path).catch(() => null) : null;
    return { document, same: Boolean(old) && await sameDrawing(await bytesOf(old), await bytesOf(blob), loadPdfLib) };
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
