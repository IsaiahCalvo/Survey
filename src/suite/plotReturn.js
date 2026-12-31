// Send to Plot from a Project that holds a Plot job's Sheets: the file says what
// the field changed, so Plot opens its own job and asks which changes to take.
// Without it Plot can only make a second job out of the printed Sheets, title
// block and all (Plot #882).
//
// The job is known from the documents themselves (PLOT_JOB_META), so it works
// from any computer and after the 7 days a transfer lives. Only what changed
// goes: a Device or value the field left alone is Plot's own, and Plot may have
// changed it since.
import { everyRow } from '../../supabase/functions/_shared/suite/everyRow.js';
import { fewAtOnce } from '../../supabase/functions/_shared/suite/fewAtOnce.js';
import JSZip from 'jszip';
import { mediaKeyOf } from './deviceMedia.js';
import { MEDIA_ROOM, markerMedia, packMedia } from './jobMedia.js';
import {
  JOB_MARKUPS_META, buildReturnManifest, checklistLabelsFrom, checklistWords, collectJobMarkups, deviceKeys, jobMarkupKey, jobPagesOf, keptJobMarkups,
  PLOT_MARK_PIECE, sentMarkIds, withReturnPageSizes, writeReturnJob,
} from './jobReturn.js';
import { movedStaysWords } from './movedDrawings.js';
import { ownPagesWords, stayedWords } from './sourcePages.js';
import { factsKept, factsToTell } from './markFacts.js';
import { changedParts, markPrint, printToTell, surveyMarkups } from './surveyMarkup.js';
import {
  MEASURE_SCALES_META_KEY, metaScaleForPage, normalizeMeasureScaleMeta, pageScaleFromObjects,
} from '../utils/measure/measureScale.js';
import { deletedJobDevices } from './walkSheets.js';
import { ARRIVED_IN_META, PLAN_FROM_META, PLOT_JOB_META, SENT_AT_META, SENT_TO_PLOT_META, copyKey, leftOutHere, takenSeenBy } from './walkthruHandoff.js';
import { JOB_FORMAT, JOB_VERSION } from './jobPackage.js';
import { templateVersions } from './goneCategories.js';

const words = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const baseName = (name) => String(name || '').trim().replace(/\.(pdf|kvjob)$/i, '');
const SHEET = /^([A-Z]{1,3}\d{1,3}(?:\.\d+)?)(?=\s|$)/i;

const idOf = (object) => String(object?.data?.id || object?.id || '');
const WORD_MARKS = new Set(['highlight', 'underline', 'strikeout', 'squiggly']);

/** What the last job file said of a mark, to know that a change told since then still counts. */
const cameAs = (entry) => [entry.print, entry.taken || ''];

/**
 * The red lines with how each looks here: its width, dashes and Fill, and a note's type size and box. Plot sized a
 * field note itself before, tiny and in a box nobody drew.
 */
export function withMarkLooks(markups, documents, manifest, marksByDoc, matchedPages = jobPagesOf(documents, manifest)) {
  const sentAs = sentMarkIds(documents, manifest);
  const jobId = manifest?.job?.suiteJobId;
  const looks = new Map();
  const inks = new Map();
  const untouched = new Set();
  const fromWalk = new Map();
  const prints = new Map();
  const facts = new Map();
  const seen = new Map();
  const undone = new Set();
  const parts = new Map();
  for (const doc of documents) {
    const toldMarks = doc.sentToPlot?.[jobId]?.told?.marks;
    const entries = doc.importedMarkups || [];
    for (const entry of entries) if (entry.jobId !== jobId && entry.sourceId && !sentAs.has(entry.id)) fromWalk.set(entry.id, entry.sourceId);
    const known = new Map(entries.filter((entry) => entry.jobId === jobId || fromWalk.has(entry.id)).map((entry) => [entry.id, entry]));
    const pages = new Map([...matchedPages.values()].filter((at) => at.documentId === doc.documentId).map((at) => [Number(at.pageNumber), at.page]));
    for (const [number, page] of Object.entries(marksByDoc.get(doc.documentId) || {})) {
      for (const object of (Array.isArray(page) ? page : page?.objects) || []) {
        const id = idOf(object);
        const entry = known.get(id);
        const size = entry?.page || pages.get(Number(number));
        const print = id && size ? markPrint(object, size) : '';
        if (id) facts.set(sentAs.get(id) || id, factsToTell(object, entry));
        const back = sentAs.get(id) || id;
        if (id) seen.set(back, entry?.taken || '');
        const asCame = Boolean(entry?.print) && print === entry.print;
        // Plot may have taken what it looked like in between, so it hears that the crew put it back.
        if (asCame && same(toldMarks?.[id], cameAs(entry))) undone.add(back);
        else if (asCame) untouched.add(id);
        if (print && !untouched.has(id)) prints.set(back, printToTell(object, size));
        const changed = print && !asCame && changedParts(object, entry, size);
        if (changed?.length) parts.set(back, changed);
      }
    }
  }
  const asSent = new Set(documents.flatMap((doc) => (doc.importedMarkups || []).filter((entry) => untouched.has(entry.id)).map((entry) => entry.key)));
  const scales = new Map(documents.map((doc) => [doc.documentId, normalizeMeasureScaleMeta(doc.measureScales)]));
  for (const at of matchedPages.values()) {
    const page = marksByDoc.get(at.documentId)?.[at.pageNumber];
    const scale = pageScaleFromObjects(Array.isArray(page) ? page : page?.objects) || metaScaleForPage(scales.get(at.documentId), at.pageNumber);
    // Ink that is only its own edge, as the eraser left it: every piece with its holes, as rings of one mark.
    const edges = new Set((Array.isArray(page) ? page : page?.objects || []).filter((one) => one?.polygons?.length && !one.paperCenterlineRuns?.length && !one.paperCenterline?.length).map(idOf));
    for (const form of surveyMarkups(page, { ...at, scale })) {
      const whole = String(form.id || '').replace(PLOT_MARK_PIECE, '');
      if (form.style?.ink && form.rings && edges.has(whole)) {
        const key = jobMarkupKey({ ...form, id: sentAs.get(whole) || whole });
        const first = inks.get(key);
        inks.set(key, first ? { ...first, rings: [...first.rings, ...form.rings] } : form);
      }
      if (form.id && form.style) looks.set(jobMarkupKey({ ...form, id: sentAs.get(form.id) || form.id }), form);
    }
  }
  const sent = new Set(sentAs.values());
  return markups.map((one) => {
    // Plot offers its designer only what the field changed.
    // A mark only the walk sent says which: Plot may show it as something else, a length as its own Dimension.
    const walkMarkId = fromWalk.get(one.id);
    const mark = {
      ...one, ...(asSent.has(jobMarkupKey(one)) || (walkMarkId && untouched.has(one.id)) ? { untouched: true } : {}),
      ...(walkMarkId ? { walkMarkId } : {}),
      // Plot gives this back with the mark once it is taken (`taken`), so Survey knows which look Plot took.
      ...(prints.has(one.id) ? { print: prints.get(one.id) } : {}),
      ...(undone.has(one.id) ? { undone: true } : {}),
      // Where only one part changed here, Plot keeps what its designer gave the others (KAL-1055).
      ...(parts.has(one.id) ? { changedParts: parts.get(one.id) } : {}),
      ...(seen.has(one.id) ? { takenSeen: seen.get(one.id) } : {}),
      ...facts.get(one.id),
    };
    const form = mark.id ? looks.get(jobMarkupKey(mark)) : null;
    // Plot draws a mark on words its own way, so it only has to know which it is.
    if (form && WORD_MARKS.has(form.shape)) return { ...mark, wordMark: form.shape };
    const ink = mark.id && mark.shape === 'pen' ? inks.get(jobMarkupKey(mark)) : null;
    if (ink) return { ...mark, shape: 'polygon', points: ink.points, rings: ink.rings, style: ink.style, ...(ink.color ? { color: ink.color } : {}) };
    // A sticky note's words are the mark itself: without them it was a plain square there (KAL-1055).
    if (form?.style?.sticky) return { ...mark, shape: form.shape, points: form.points, box: form.box, text: form.text, color: form.color, style: form.style };
    if (!form || form.shape !== mark.shape) return mark;
    return {
      ...mark, style: form.style,
      ...(form.measure && form.reading ? { measure: form.measure, reading: form.reading } : {}),
      ...(form.box ? { box: form.box } : {}),
      // A box drawn at an angle goes with its own corners, not as the upright box around them.
      ...(form.rotationDeg && ['rectangle', 'cloud'].includes(form.shape) ? { points: form.points.slice(0, 4), rotationDeg: form.rotationDeg } : {}),
      // Plot has the picture itself; it needs to know where its corners are now.
      ...(form.shape === 'image' ? { points: form.points } : {}),
      // A Callout's line has its own color in the look, so its color here is its words'.
      ...(form.shape === 'callout' && !sent.has(mark.id) ? { color: form.color } : {}),
    };
  });
}

/** The Project's current documents (or the one asked for) with their markers, marks and Plot job. */
export async function readReturnDocuments({ client, projectId, documentId = null, openDoc, templates = [] }) {
  // Only current files: an older version of a sheet holds the same devices
  // with their old Tags, and the first one read would win (#2632).
  // One document is read wherever it is: it may be in no Project, or go to another one.
  const { data: rows, error } = await everyRow(() => {
    let query = client.from('documents').select('id, name, file_path, project_id').eq('archived', false);
    // What is in Archive stays here.
    if (!documentId) query = query.eq('project_id', projectId).is('user_archived_at', null);
    return documentId ? query.eq('id', documentId) : query.is('superseded_by', null);
  });
  if (error) throw error;
  const documents = await fewAtOnce(rows, async (row) => {
    const handle = await openDoc(row.id);
    try {
      return {
        documentId: row.id,
        name: row.name || '',
        filePath: row.file_path,
        markers: handle.getSurveyMarkers() || {},
        importedMarkups: handle.getMeta(JOB_MARKUPS_META),
        plotJob: structuredClone(handle.getMeta(PLOT_JOB_META) || null),
        sentToPlot: structuredClone(handle.getMeta(SENT_TO_PLOT_META) || null),
        sentAt: structuredClone(handle.getMeta(SENT_AT_META) || null),
        measureScales: handle.getMeta(MEASURE_SCALES_META_KEY) || null,
        marks: handle.getByPage() || {},
        ownPages: handle.ownPages?.() || null,
        ownPlan: Boolean(handle.getMeta(PLAN_FROM_META)) && handle.getMeta(PLAN_FROM_META) !== row.id,
        versions: templateVersions(handle, templates),
      };
    } finally {
      await handle.destroy?.();
    }
  }, 6);
  await dropMovedDevices({ client, projectId: documentId ? rows?.[0]?.project_id || null : projectId, documents, openDoc, whole: !documentId });
  return documents;
}

/**
 * One document sent by itself: a device moved to another drawing of the job was not deleted. With no Project, those are
 * found by the job's name. A whole Project: nor was one on a drawing in Archive.
 */
async function dropMovedDevices({ client, projectId, documents, openDoc, whole }) {
  const missing = documents.map((doc) => [doc, deletedJobDevices(documents, doc.plotJob?.jobId)]).filter(([, gone]) => gone.size);
  if (!missing.length) return;
  const here = () => client.from('documents').select('id, name, user_archived_at').eq('archived', false).is('superseded_by', null);
  const listed = (await rows(everyRow(() => (projectId ? here().eq('project_id', projectId) : here().is('project_id', null))))).filter((row) => !whole || row.user_archived_at);
  const others = projectId ? listed : listed.filter((row) => isSheetOf(row, words(documents[0].plotJob.name)));
  await fewAtOnce(others.filter((other) => !documents.some((doc) => doc.documentId === other.id)), async ({ id }) => {
    const handle = await openDoc(id);
    try {
      const otherJob = handle.getMeta(PLOT_JOB_META)?.jobId;
      const markers = Object.entries(handle.getSurveyMarkers() || {});
      for (const [doc, gone] of missing) {
        // Another Plot job can have the same name, or be a copy of this one with the same devices.
        if (otherJob && otherJob !== doc.plotJob.jobId) continue;
        for (const [key, marker] of markers) {
          if (!marker) continue;
          const { suiteWalkBaseline: base } = marker;
          const suiteId = marker.suiteId || key;
          const found = doc.sentToPlot?.[doc.plotJob.jobId]?.devices;
          if (found) delete found[suiteId];
          const sent = leftOutHere(gone, suiteId, base?.from) ? doc.plotJob.devices?.[suiteId] : null;
          if (!sent) continue;
          const rest = base?.from ? sent.slice(2).filter((id) => id !== base.from) : [];
          if (rest.length) doc.plotJob.devices[suiteId] = [...sent.slice(0, 2), ...rest];
          else delete doc.plotJob.devices[suiteId];
        }
      }
    } finally {
      await handle.destroy?.();
    }
  }, 6);
}

const arrived = (doc) => Object.values(doc.markers).some((marker) => words(marker?.suiteOrigin?.pageId));
const isSheetOf = (doc, jobName) => {
  const name = baseName(doc.name);
  return Boolean(jobName) && (name === jobName || name.startsWith(`${jobName} - `));
};

async function rows(call) {
  const { data, error } = await call;
  if (error) throw error;
  return data || [];
}

/**
 * The Plot job these documents came from, or null. Documents imported before
 * PLOT_JOB_META existed are matched by the job's name, which starts their file name.
 */
export async function findPlotJob({ client, projectId, documents }) {
  const jobs = new Map();
  for (const doc of documents) {
    if (doc.plotJob?.jobId) jobs.set(doc.plotJob.jobId, { id: doc.plotJob.jobId, name: doc.plotJob.name || '' });
  }
  const older = projectId ? documents.filter((doc) => !doc.plotJob?.jobId && arrived(doc)) : [];
  if (older.length) {
    const [catalog, transfers] = await Promise.all([
      rows(client.rpc('plot_list_jobs').eq('project_id', projectId)),
      rows(client.rpc('suite_list_project_transfers', { p_project_id: projectId })),
    ]);
    const known = [
      ...catalog.map((job) => ({ id: job.id, name: baseName(job.name) })),
      ...transfers.filter((row) => row.source_app === 'plot' && row.target_app === 'survey' && words(row.metadata?.sourceId))
        .map((row) => ({ id: row.metadata.sourceId, name: baseName(row.title) })),
    ];
    for (const job of known) {
      if (!jobs.has(job.id) && older.some((doc) => isSheetOf(doc, job.name))) jobs.set(job.id, job);
    }
  }
  if (jobs.size > 1) {
    throw new Error(`This project holds ${jobs.size} Plot jobs. Use Send to Plot on one of their documents instead.`);
  }
  return [...jobs.values()][0] || null;
}

/** What Plot last sent for a marker: the values a send again keeps, else where it arrived. */
function sentItem(marker, id, names) {
  const origin = marker.suiteOrigin;
  const last = marker.suiteWalkBaseline || {};
  const tag = words('name' in last ? last.name : origin.tag);
  const location = words('location' in last ? last.location : origin.location);
  return {
    suiteId: words(marker.suiteId) || id,
    tag: tag || '',
    library: {
      ...(words(marker.libraryEntryId) ? { categoryEntryId: marker.libraryEntryId } : {}),
      ...(words(marker.libraryTypeEntryId) ? { typeEntryId: marker.libraryTypeEntryId } : {}),
      categoryName: words(names?.categoryName) || '',
      ...(words(names?.typeName) ? { typeName: names.typeName } : {}),
    },
    pageId: origin.pageId,
    position: { x: origin.x, y: origin.y },
    ...(location ? { location } : {}),
    ...(words(last.note) ? { notes: last.note } : {}),
    ...(words(last.description) ? { description: last.description } : {}),
    mediaIds: [],
    source: { app: 'plot', ...(words(last.from) ? { nativeId: last.from } : {}) },
    // Which of Plot's takings that job file knew of: after a later one, Plot reads this against what it took itself.
    takenSeen: takenSeenBy(marker),
  };
}

/**
 * The photos taken in the field, by device (deviceKeys): every one on it that
 * did not come from Plot or Walkthru, which have those already. `also(marker, id)`: one of
 * theirs that goes too, since the field moved it here or put it back.
 */
function fieldPhotos(documents, { shared, keyOf, itemOf }, labelOf, also = () => false) {
  const photos = new Map();
  for (const doc of documents) {
    const wordsOf = checklistWords(labelOf, doc.versions);
    for (const [key, marker] of Object.entries(doc.markers)) {
      if (!marker || marker.deleted) continue;
      const suiteId = words(marker.suiteId) || words(marker.id) || key;
      const sent = shared(suiteId) ? itemOf(suiteId, marker) : null;
      if (shared(suiteId) && !sent) continue;
      const device = sent ? keyOf(sent) : suiteId;
      const own = photos.get(device) || new Map();
      for (const item of markerMedia(marker, { suiteId, markerId: marker.id || key, stepOf: wordsOf.step })) {
        if (item.kind === 'photo' && ((!item.ref.sourceId && !item.ref.source) || also(marker, item.mediaId)) && !own.has(item.mediaId)) own.set(item.mediaId, item);
      }
      if (own.size) photos.set(device, own);
    }
  }
  return photos;
}

/** A device's name in what went to Plot: Plot's own id for it, since copies share the other one. */
const wentAs = (item) => (item.source?.app === 'plot' && item.source.nativeId) || item.suiteId;

/**
 * What the crew did to the photos, videos and voice notes Plot has (KAL-1055, round 113). For a marker: `off` is what
 * it no longer has, `news` whether Plot may still have one of those, and `also(marker, id)` whether a photo that
 * came from Plot or the walk goes back, because the crew gave it to this device or put it back.
 * Plot has what its last job file listed and came in here, and the crew's own that went since (`photos` in SENT_TO_PLOT_META).
 * It may have what a walk brought straight here since that job too: the walk goes to Plot by itself.
 */
function mediaNews(documents, jobId) {
  const jobs = new Set([jobId, ...documents.map((doc) => doc.plotJob?.jobId)]);
  const listsOn = (marker) => Object.entries(marker?.suiteWalkBaseline?.mediaFrom || {}).filter(([id]) => id === jobId || !jobs.has(id));
  const listedOn = (marker) => listsOn(marker).flatMap(([, ids]) => ids);
  const known = new Set(documents.flatMap((doc) => Object.values(doc.markers).flatMap(listedOn)));
  const wentOf = new Map();
  for (const doc of documents) {
    const photos = doc.sentToPlot?.[jobId]?.photos || {};
    for (const [key, marker] of Object.entries(doc.markers)) {
      if (!marker) continue;
      const [mine, shared] = [photos[words(marker.suiteWalkBaseline?.from)], photos[words(marker.suiteId) || words(marker.id) || key]];
      wentOf.set(marker, { on: { ...shared?.on, ...mine?.on }, off: { ...shared?.off, ...mine?.off }, since: doc.sentAt?.[jobId] || '', times: doc.sentAt || {} });
    }
  }
  const none = { on: {}, off: {}, since: '', times: {} };
  return {
    of(marker) {
      const { on, since, times } = wentOf.get(marker) || none;
      const media = Array.isArray(marker?.note?.media) ? marker.note.media : [];
      const here = new Set([...media.flatMap((item) => [item?.id, mediaKeyOf(item)]), ...markerMedia(marker, {}).map((item) => item.mediaId)]);
      // One that never came in here (too big, or not read) was not taken off here.
      const came = new Set(marker?.suiteWalkBaseline?.media || []);
      const had = listedOn(marker).filter((id) => came.has(id));
      const mayHave = new Set(listsOn(marker).filter(([id]) => id === jobId || times[id] > since).flatMap(([, ids]) => ids));
      // One the walk moved or deleted since is no change of the crew's: Plot hears that from the walk.
      const walked = marker?.suiteWalkBaseline?.mediaOff || {};
      const off = [...new Set([...had, ...Object.keys(on)])].filter((id) => !here.has(id) && !(walked[id] && !jobs.has(walked[id])));
      return { off, news: off.some((id) => (had.includes(id) && mayHave.has(id)) || on[id] === since) };
    },
    also(marker, id) {
      const { off, since } = wentOf.get(marker) || none;
      // One the crew took off and told of is off in Plot too until its own job says otherwise, whatever the walk still has here.
      if (off[id] !== undefined) return off[id] === since || !marker.suiteWalkBaseline?.mediaFrom?.[jobId]?.includes(id);
      return !listedOn(marker).includes(id) && known.has(id);
    },
  };
}

/** The job's drawings that somebody moved from this Project to another one: this send has nothing of them. */
async function movedAway({ client, projectId, job, own, openDoc }) {
  if (!projectId || !openDoc) return [];
  const names = new Map((await rows(client.rpc('plot_my_projects'))).filter((row) => row.project_id !== projectId).map((row) => [row.project_id, row.name]));
  if (!names.size) return [];
  // Named for the job, or as the rest of the set is.
  const sets = new Set([job.name, ...own.map((doc) => baseName(doc.name).split(' - ').slice(0, -1).join(' - '))].filter(Boolean));
  const listed = (await rows(everyRow(() => client.from('documents').select('id, name, project_id').in('project_id', [...names.keys()])
    .eq('archived', false).is('user_archived_at', null).is('superseded_by', null)))).filter((row) => [...sets].some((name) => isSheetOf(row, name)));
  const found = await fewAtOnce(listed, async (row) => {
    const handle = await openDoc(row.id);
    try {
      return handle.getMeta(ARRIVED_IN_META) === projectId && handle.getMeta(PLOT_JOB_META)?.jobId === job.id ? { name: row.name, projectName: names.get(row.project_id) } : null;
    } finally {
      await handle.destroy?.();
    }
  }, 6);
  return found.filter(Boolean);
}

/** What the field put on the Project's other drawings, in words: a copy a PDF tool made, or a file of its own. Plot has no Sheet for it. */
function fieldWorkElsewhere(others) {
  const sum = { pages: 0, marks: 0, markers: 0 };
  for (const doc of others) {
    const came = new Set((doc.importedMarkups || []).map((entry) => entry.id));
    const drawn = Object.values(doc.marks || {}).flatMap((page) => (Array.isArray(page) ? page : page?.objects) || []);
    const marks = drawn.filter((mark) => !came.has(String(mark?.data?.id || mark?.id || ''))).length;
    const markers = Object.values(doc.markers || {}).filter((marker) => marker && !marker.deleted && !marker.suiteOrigin).length;
    if (marks || markers) sum.pages += 1;
    sum.marks += marks;
    sum.markers += markers;
  }
  return stayedWords(sum, 'Plot', sum.pages === 1 ? 'a drawing that isn’t in this Plot job' : 'drawings that aren’t in this Plot job');
}

/** The crew uploaded a version of their own of a Plot drawing. Plot keeps its Sheet, and is told (`ownPlan` on the page). */
function ownPlanWords(sheets) {
  const own = sheets.filter((doc) => doc.ownPlan);
  if (!own.length) return '';
  return own.length === 1 ? `The new plan on “${baseName(own[0].name)}” stays in Survey.` : `The new plans on ${own.length} drawings stay in Survey.`;
}

/** The manifest with the field's photos, and their files in the zip. */
async function withFieldPhotos({ zip, manifest, documents, isSheet = () => true, labelOf, readMedia, onMediaLeftOut, used = 0, moved = '', also }) {
  const keys = deviceKeys(manifest.items);
  const photos = fieldPhotos(documents, keys, labelOf, also);
  const sent = new Set((manifest.media || []).map((entry) => entry.mediaId));
  const media = manifest.items.flatMap((item) => [...(photos.get(keys.keyOf(item))?.values() || [])]).filter((item) => !sent.has(item.mediaId));
  const stays = [ownPlanWords(documents.filter(isSheet)), ownPagesWords(documents), fieldWorkElsewhere(documents.filter((doc) => !isSheet(doc))), moved].filter(Boolean).join(' ');
  if (!media.length) {
    if (stays) onMediaLeftOut(stays);
    return manifest;
  }
  const { packed, left } = await packMedia({ zip, media, read: readMedia, room: Math.max(0, MEDIA_ROOM - used), words: ['photo', 'photos'] });
  if (left || stays) onMediaLeftOut([left, stays].filter(Boolean).join(' '));
  const ids = (item) => packed.filter((entry) => entry.suiteId === item.suiteId && photos.get(keys.keyOf(item))?.has(entry.mediaId)).map((entry) => entry.mediaId);
  return {
    ...manifest,
    media: [...(manifest.media || []), ...packed],
    items: manifest.items.map((item) => ({ ...item, mediaIds: [...(item.mediaIds || []), ...ids(item)] })),
  };
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// jobReturn.js puts these on only when the field changed them.
const PLACES = ['building', 'wing', 'floor'];
const EVIDENCE = ['notes', 'description', 'checklist', 'checklistAnswers'];

/**
 * Only what the field changed on a Device, or null when it changed nothing and took no photo. `told` is what earlier
 * files told Plot since the last job file came. Plot may have taken that, so a word, a spot or a Category put back
 * since goes too, named in `undone`; one the crew cleared goes as null.
 */
function changesOnly(item, sent, photographed, told = {}) {
  const out = { ...item };
  const undone = [];
  // True when Plot hears it: it is not what Plot sent, or it is again and Plot was told otherwise in between.
  const news = (key, changed) => {
    if (!changed && told[key]) undone.push(key);
    return changed || Boolean(told[key]);
  };
  if (!news('spot', item.pageId !== sent.pageId || !same(item.position, sent.position))) delete out.position;
  if (!news('tag', item.tag !== sent.tag)) delete out.tag;
  if (news('location', (item.location || '') !== (sent.location || ''))) out.location = item.location || null;
  else delete out.location;
  if (news('wing', 'wing' in item)) out.wing = item.wing || null;
  if (news('category', Boolean(item.library?.was)) && !item.library?.was) out.library = { ...item.library, was: { categoryName: told.category } };
  if (news('notes', Boolean(item.was) || EVIDENCE.some((key) => !same(item[key], sent[key])))) {
    if (item.was || undone.includes('notes')) {
      const now = Object.fromEntries((item.checklistAnswers || []).map(({ id, selection }) => [id, selection]));
      const was = item.was || { notes: sent.notes || '', answers: now };
      // An answer given and taken back since: Plot has it, though the job file never did.
      const tookBack = Object.entries(told.answers || {}).filter(([id]) => now[id] === was.answers[id]);
      // Two crews may hold the job: Plot tells a note it took from this one by what this one told.
      out.was = { ...was, answers: { ...was.answers, ...Object.fromEntries(tookBack) }, ...(told.notes ? { toldNotes: told.notes } : {}) };
    }
    if (!item.description && (sent.description || told.description)) out.description = null;
  } else for (const key of EVIDENCE) delete out[key];
  const changed = Object.keys(told).length > 0 || ['position', 'tag', 'location'].some((key) => key in out)
    || Boolean(out.library?.was) || PLACES.some((key) => key in item) || Boolean(out.was) || EVIDENCE.some((key) => key in out);
  if (!changed && !photographed) return null;
  return undone.length ? { ...out, undone } : out;
}

const noteText = (notes) => (Array.isArray(notes) ? notes.map((note) => words(note?.text ?? note)).filter(Boolean).join('\n') : words(notes) || '');

/** What this file tells Plot of a Device, added to what earlier ones told it. */
function toldNow(item, before = {}) {
  const answers = Object.fromEntries((item.checklistAnswers || []).filter(({ id, selection }) => item.was?.answers && item.was.answers[id] !== selection).map(({ id, selection }) => [id, selection]));
  const told = {
    ...before,
    ...('position' in item ? { spot: true } : {}),
    ...('tag' in item ? { tag: true } : {}),
    ...('location' in item ? { location: true } : {}),
    ...('wing' in item ? { wing: true } : {}),
    ...(item.library?.was && !item.undone?.includes('category') ? { category: item.library.categoryName } : {}),
    ...(item.was || EVIDENCE.some((key) => key in item) ? { notes: [...new Set([...(before.notes || []), noteText(item.notes)])] } : {}),
    ...(item.description ? { description: true } : {}),
    ...(Object.keys(answers).length ? { answers: { ...before.answers, ...answers } } : {}),
  };
  return Object.keys(told).length ? told : null;
}

/** What the last job file said of a Device, in a few letters: what was told before another one came counts no more. */
const deviceCameAs = (sent) => JSON.stringify([sent.tag, sent.location || '', sent.pageId, sent.position, sent.notes || '', sent.description || '', sent.takenSeen]);

/**
 * The devices a walk brought that Plot never sent, though their sheet is Plot's now: the designer had no Block for them.
 * They go back whole, as one the field added does. With only what changed, Plot had no Tag or Location to name one by.
 */
function walkOnlyIn(documents) {
  const lists = documents.map((doc) => doc.plotJob?.devices).filter(Boolean);
  const sent = new Set(lists.flatMap((devices) => Object.keys(devices)));
  // A file from before Survey kept the list can't tell.
  return (marker, id) => lists.length > 0 && Boolean(marker.suiteWalkBaseline?.walk) && !sent.has(id);
}

/**
 * The devices this job was told are deleted, that are here again (Undo). Plot may have deleted them, so they go whole.
 * What was told counts until a job file comes that has the device: Plot has it then, however it got there.
 */
function toldGone(documents, jobId) {
  const listed = new Set(documents.flatMap((doc) => Object.entries(doc.plotJob?.devices || {}).flatMap(([id, [, , ...ids]]) => (ids.length ? ids : [id]))));
  const gone = new Map(documents.flatMap((doc) => Object.entries(doc.sentToPlot?.[jobId]?.told?.gone || {})
    .filter(([id, at]) => !listed.has(id) || at === (doc.sentAt?.[jobId] || ''))));
  const idOf = (marker, id) => [words(marker.suiteWalkBaseline?.from), id].find((one) => one && gone.has(one)) || null;
  return { idOf, at: (id) => gone.get(id) };
}

/** Everything about a device the field deleted, told, and has again. What Plot's last file said too is no change (`undone`). */
const broughtBack = (item, sent, told = {}) => ({
  ...changesOnly(item, sent, true, { spot: true, tag: true, location: true, wing: true, notes: [noteText(sent.notes)], ...told }), back: true,
});

/** The package.json of the send back, or null when none of the documents is a Sheet of the job. */
export const plotReturnManifest = (input) => plotReturnAndTold(input)?.manifest || null;

/** The package.json, with what it tells Plot of the job's own Devices, by the document each is on. */
function plotReturnAndTold({ job, documents, libraryOf = () => null, templates = [], now }) {
  const shell = {
    format: JOB_FORMAT,
    version: JOB_VERSION,
    sourceApp: 'plot',
    job: { suiteJobId: job.id, name: job.name, source: { app: 'plot', nativeId: job.id } },
  };
  // Another job's document, or one from before PLOT_JOB_META whose name says it is not this job's.
  const own = documents.filter((doc) => (doc.plotJob?.jobId ? doc.plotJob.jobId === job.id : isSheetOf(doc, job.name)));
  const pages = new Map();
  for (const at of jobPagesOf(own, shell).values()) {
    if (pages.has(at.pageId)) continue;
    const doc = own.find((entry) => entry.documentId === at.documentId);
    const nativeId = doc?.plotJob?.pages?.find((page) => page.pageId === at.pageId)?.nativeId;
    pages.set(at.pageId, {
      pageId: at.pageId, title: baseName(doc?.name), widthPt: at.page.width, heightPt: at.page.height,
      source: { app: 'plot', ...(nativeId ? { nativeId } : {}) },
      ...(doc?.ownPlan ? { ownPlan: true } : {}),
    });
  }
  if (!pages.size) return null;

  const items = new Map();
  const annotations = [];
  const gone = toldGone(own, job.id);
  const goneNow = new Map();
  const fromWalk = walkOnlyIn(own);
  const walkOnly = (marker, id) => fromWalk(marker, id) && !gone.idOf(marker, id);
  // A device copied in Plot has the same shared id on each copy.
  const listed = new Set(own.flatMap((doc) => Object.values(doc.plotJob?.devices || {}).flatMap((sent) => sent.slice(2))));
  const copies = new Map();
  const homes = new Map();
  const markerOf = new Map();
  const backAs = new Map();
  for (const marker of own.flatMap((doc) => Object.values(doc.markers))) {
    const from = words(marker?.suiteWalkBaseline?.from);
    if (listed.has(from) && marker.suiteId && marker.suiteOrigin?.pageId) copies.set(marker.suiteId, (copies.get(marker.suiteId) || new Set()).add(from));
  }
  for (const doc of own) {
    for (const [key, marker] of Object.entries(doc.markers)) {
      const id = words(marker?.suiteId) || words(marker?.id) || key;
      if (!marker?.suiteOrigin?.pageId || walkOnly(marker, id)) continue;
      const copied = copies.get(id)?.size > 1;
      if (copied && !copies.get(id).has(marker.suiteWalkBaseline?.from)) continue;
      const device = copyKey(id, copied ? marker.suiteWalkBaseline.from : '');
      if (items.has(device)) continue;
      const item = { ...sentItem(marker, id, libraryOf(marker)), ...(copied ? { copy: true } : {}) };
      items.set(device, item);
      const goneId = gone.idOf(marker, id);
      if (goneId) {
        backAs.set(item, goneId);
        goneNow.set(doc.documentId, { ...goneNow.get(doc.documentId), [goneId]: gone.at(goneId) });
      }
      homes.set(item, doc.documentId);
      markerOf.set(item, marker);
    }
    // The marks Plot sent, so one the field deleted is named as deleted.
    for (const entry of doc.importedMarkups || []) {
      const mark = { kind: 'markup', pageId: entry.pageId, id: entry.sourceId };
      if (entry.jobId === job.id && jobMarkupKey(mark) === entry.key) annotations.push(mark);
    }
  }
  const manifest = { ...shell, pages: [...pages.values()], items: [...items.values()], annotations, media: [] };
  const marksByDoc = new Map(own.map((doc) => [doc.documentId, doc.marks || {}]));
  const removed = deletedJobDevices(documents, job.id);
  const { manifest: back } = buildReturnManifest({
    manifest, documents: own, libraryOf, checklistLabelOf: checklistLabelsFrom(templates),
    markups: withMarkLooks(collectJobMarkups(own, manifest, marksByDoc), own, manifest, marksByDoc), keptMarkups: keptJobMarkups(own, manifest, marksByDoc),
    removed, ...(now ? { now } : {}),
  });
  const keys = deviceKeys(manifest.items);
  const news = mediaNews(own, job.id);
  const photos = fieldPhotos(own, keys, checklistLabelsFrom(templates), news.also);
  const madeHere = new Map(own.flatMap((doc) => Object.entries(doc.markers).filter(([, marker]) => marker && !marker.deleted).map(([key, marker]) => [words(marker.suiteId) || words(marker.id) || key, marker])));
  const sentOf = new Map(manifest.items.map((item) => [keys.keyOf(item), item]));
  const toldBefore = new Map(own.flatMap((doc) => Object.entries(doc.sentToPlot?.[job.id]?.told?.devices || {})));
  const told = new Map();
  const changed = back.items.map((item) => {
    const key = keys.keyOf(item);
    const sent = sentOf.get(key);
    if (!sent) {
      const { off } = news.of(madeHere.get(item.suiteId));
      return off.length ? { ...item, mediaOff: off } : item;
    }
    const media = news.of(markerOf.get(sent));
    const of = deviceCameAs(sent);
    const before = toldBefore.get(key)?.of === of ? toldBefore.get(key).told : undefined;
    const out = backAs.has(sent) ? broughtBack(item, sent, before) : changesOnly(item, sent, photos.has(key) || media.news, before);
    const now = out && toldNow(out, before);
    if (now) told.set(homes.get(sent), { ...told.get(homes.get(sent)), [key]: { of, told: now } });
    return out && media.off.length ? { ...out, mediaOff: media.off } : out;
  }).filter(Boolean);
  for (const { suiteId, nativeId, pageId } of removed.values()) {
    const doc = own.find((one) => one.plotJob?.pages?.some((page) => page.pageId === pageId)) || own[0];
    goneNow.set(doc.documentId, { ...goneNow.get(doc.documentId), [nativeId || suiteId]: doc.sentAt?.[job.id] || '' });
  }
  const walkMedia = mediaOfWalks(own, job);
  return { manifest: { ...back, items: changed, ...(walkMedia.length ? { walkMedia } : {}) }, told, gone: goneNow, also: news.also };
}

/**
 * The photos, videos and voice notes each walk brought straight here, by device (KAL-1055). Plot then knows
 * a photo it gets from here as the walk's, so one the walker moves or deletes next moves in Plot too. `off` are the ones
 * the crew took off, so that walk doesn't put them on again there.
 */
function mediaOfWalks(documents, job) {
  const jobs = new Set([job.id, ...documents.map((doc) => doc.plotJob?.jobId)]);
  return [...new Set(documents.flatMap((doc) => Object.keys(doc.sentAt || {})))].filter((id) => !jobs.has(id)).flatMap((id) => {
    const devices = {};
    const here = new Map();
    let sentAt = '';
    for (const doc of documents) {
      const at = doc.sentAt?.[id];
      if (!at) continue;
      for (const [key, marker] of Object.entries(doc.markers)) {
        const { mediaFrom, media } = marker?.suiteWalkBaseline || {};
        if (marker?.deleted || !mediaFrom?.[id]) continue;
        if (at > sentAt) sentAt = at;
        const suiteId = words(marker.suiteId) || words(marker.id) || key;
        const has = new Set((marker.note?.media || []).map(mediaKeyOf));
        here.set(suiteId, new Set([...(here.get(suiteId) || []), ...has]));
        const one = (devices[suiteId] ||= { ids: [], off: [] });
        one.ids.push(...mediaFrom[id].filter((photo) => !one.ids.includes(photo)));
        one.off.push(...mediaFrom[id].filter((photo) => (media || []).includes(photo)));
      }
    }
    if (!sentAt) return [];
    return [{ id, sentAt, devices: Object.fromEntries(Object.entries(devices).map(([suiteId, { ids, off }]) => {
      const gone = [...new Set(off)].filter((photo) => !here.get(suiteId).has(photo));
      return [suiteId, { ids, ...(gone.length ? { off: gone } : {}) }];
    })) }];
  });
}

/**
 * A Sheet imported before PLOT_JOB_META that arrived with no Device on it says which
 * Sheet it is only in its file name. Its size comes from the PDF.
 *
 * A PDF tool names what it makes after the drawing ("Job - B05 First Floor (rotated)"). That is another
 * drawing, with other pages, so a Sheet that is here already is never found by name.
 */
async function nameOlderSheets(documents, job, pageSizesOf) {
  const here = new Set(documents.flatMap((doc) => (doc.plotJob?.jobId
    ? (doc.plotJob.jobId === job.id ? (doc.plotJob.pages || []).map((page) => words(page.pageId)) : [])
    : Object.values(doc.markers).map((marker) => words(marker?.suiteOrigin?.pageId)))).filter(Boolean));
  // The drawing itself has the shorter name.
  const byName = documents.filter((doc) => !doc.plotJob?.jobId && !arrived(doc) && isSheetOf(doc, job.name)).sort((a, b) => a.name.length - b.name.length);
  for (const doc of byName) {
    const pageId = SHEET.exec(baseName(doc.name).slice(job.name.length + 3))?.[1];
    if (!pageId || here.has(pageId)) continue;
    here.add(pageId);
    const drawn = Object.values(doc.marks || {}).some((entry) => (Array.isArray(entry) ? entry : entry?.objects)?.length);
    if (!drawn && !Object.keys(doc.markers).length) continue;
    const page = (await pageSizesOf(doc))?.(1);
    if (page) doc.plotJob = { jobId: job.id, name: job.name, pages: [{ pageNumber: 1, pageId, page }] };
  }
}

/**
 * Each drawing keeps which devices and red lines made here went to Plot. Plot's next job file holds them, and one the
 * field deleted meanwhile must not come back with it (deletedJobDevices, importJobMarkups).
 */
async function rememberSent({ manifest, told = new Map(), gone = new Map(), documents, openDoc }) {
  const jobId = manifest.job?.suiteJobId;
  if (!jobId || !openDoc) return;
  const made = new Map(manifest.items.filter((item) => item.source?.app === 'survey').map((item) => [item.suiteId, item]));
  const media = new Map(manifest.items.filter((item) => item.mediaIds?.length || item.mediaOff?.length).map((item) => [wentAs(item), item]));
  const drawn = new Map(manifest.annotations.filter((mark) => mark?.id).map((mark) => [mark.id, mark.pageId]));
  const markOf = new Map(manifest.annotations.filter((mark) => mark?.id).map((mark) => [mark.id, mark]));
  const pages = new Map(manifest.pages.map((page) => [page.pageId, { width: page.widthPt, height: page.heightPt, rotation: page.rotation || 0 }]));
  await fewAtOnce(documents, async (doc) => {
    const fromJob = new Set((doc.importedMarkups || []).map((entry) => entry.id));
    const went = Object.values(doc.marks || {}).flatMap((page) => (Array.isArray(page) ? page : page?.objects) || [])
      .map((mark) => [String(mark?.data?.id || mark?.id || ''), mark]).filter(([id]) => drawn.has(id) && !fromJob.has(id));
    const marks = went.map(([id]) => id);
    // How each looked when it went. One that went twice and looked different could be in Plot either way, so it says nothing.
    const printsWith = (before) => Object.fromEntries(went.flatMap(([id, mark]) => {
      const page = pages.get(drawn.get(id));
      const print = page ? markPrint(mark, page) : '';
      const was = before.prints?.[id];
      return [[id, print && (was ? was.print === print : !before.marks?.includes(id)) ? { print, page, facts: factsKept(mark) } : { print: '' }]];
    }));
    const found = Object.entries(doc.markers).map(([key, marker]) => made.get(words(marker?.suiteId) || words(marker?.id) || key)).filter(Boolean);
    // The job's own that went changed: Plot must hear it when one is put back (changesOnly, withMarkLooks).
    const toldMarks = Object.fromEntries((doc.importedMarkups || []).flatMap((entry) => {
      const mark = entry.print ? markOf.get(entry.jobId === jobId ? entry.sourceId : entry.id) : null;
      return mark?.print ? [[entry.id, cameAs(entry)]] : [];
    }));
    const toldHere = { ...(told.has(doc.documentId) ? { devices: told.get(doc.documentId) } : {}), ...(gone.has(doc.documentId) ? { gone: gone.get(doc.documentId) } : {}), ...(Object.keys(toldMarks).length ? { marks: toldMarks } : {}) };
    const tells = Object.keys(toldHere).length > 0;
    // The photos that went, and the ones said to be off a device, each with the job file Survey had then.
    const since = doc.sentAt?.[jobId] || '';
    const at = (ids = []) => Object.fromEntries(ids.map((id) => [id, since]));
    const ofDevice = Object.entries(doc.markers).flatMap(([key, marker]) => {
      const item = marker && media.get(words(marker.suiteWalkBaseline?.from)) || (marker && media.get(words(marker.suiteId) || words(marker.id) || key));
      return item ? [[wentAs(item), item]] : [];
    });
    const photosWith = (before = {}) => ({ ...before, ...Object.fromEntries(ofDevice.map(([key, item]) => [key, { on: { ...before[key]?.on, ...at(item.mediaIds) }, off: { ...before[key]?.off, ...at(item.mediaOff) } }])) });
    const add = ({ told: _before, ...before } = {}) => ({
      marks: [...new Set([...(before.marks || []), ...marks])],
      prints: { ...before.prints, ...printsWith(before) },
      devices: { ...before.devices, ...Object.fromEntries(found.map((item) => [item.suiteId, [item.tag || '', item.pageId]])) },
      ...(ofDevice.length || before.photos ? { photos: photosWith(before.photos) } : {}),
      ...(tells ? { told: toldHere } : {}),
    });
    if ((!marks.length && !found.length && !tells && !ofDevice.length && !doc.sentToPlot?.[jobId]?.told) || same(add(doc.sentToPlot?.[jobId]), doc.sentToPlot?.[jobId])) return;
    try {
      const handle = await openDoc(doc.documentId);
      try {
        const kept = handle.getMeta(SENT_TO_PLOT_META);
        handle.setMeta(SENT_TO_PLOT_META, { ...kept, [jobId]: add(kept?.[jobId]) });
        await handle.drain?.();
        await handle.flushSnapshot?.();
      } finally {
        await handle.destroy?.();
      }
    } catch (error) {
      // Someone who can't edit the drawing can still send it.
      console.warn('[suite] could not keep what went to Plot', error);
    }
  });
}

/** The file to send Plot, or null when these documents came from no Plot job. `known` is the job when it needs no finding; `whole`: all of the Project goes. */
export async function buildPlotReturn({
  client, projectId, documents, known = null, whole = false, libraryOf, templates, pageSizesOf = null, openDoc = null, readMedia = async () => null, onMediaLeftOut = () => {},
}) {
  const job = known || await findPlotJob({ client, projectId, documents });
  if (!job) return null;
  if (pageSizesOf) await nameOlderSheets(documents, job, pageSizesOf);
  const { manifest, told, gone, also } = plotReturnAndTold({ job, documents, libraryOf, templates }) || {};
  if (!manifest) return null;
  const isSheet = (doc) => doc.plotJob?.jobId === job.id || arrived(doc);
  // The send goes on without these words when the other Projects can't be read.
  const moved = whole ? movedStaysWords(await movedAway({ client, projectId, job, own: documents.filter(isSheet), openDoc }).catch(() => [])) : '';
  const zip = new JSZip();
  const sent = await withFieldPhotos({
    zip, manifest, documents, labelOf: checklistLabelsFrom(templates), readMedia, onMediaLeftOut,
    isSheet, moved, also,
  });
  const file = await writeReturnJob(zip, sent);
  await rememberSent({ manifest: sent, told, gone, documents, openDoc });
  return file;
}

/** The send back made from the job file Plot sent, which the user picked; `size` is that file's. */
export async function plotReturnFromFile({
  zip, size = 0, manifest: sent, documents, libraryOf, templates, readPageSizes, openDoc = null, readMedia = async () => null, onMediaLeftOut = () => {},
}) {
  // The drawings know this job: they hold what Plot last sent, and the picked file may be older. Read against an old
  // file, what another crew or the designer changed since would go back to Plot as undone.
  const jobId = words(sent?.job?.suiteJobId);
  if (jobId && documents.some((doc) => doc.plotJob?.jobId === jobId)) {
    const own = documents.filter((doc) => !doc.plotJob?.jobId || doc.plotJob.jobId === jobId);
    return buildPlotReturn({ documents: own, known: { id: jobId, name: own.find((doc) => doc.plotJob)?.plotJob.name || '' }, libraryOf, templates, openDoc, readMedia, onMediaLeftOut });
  }
  const manifest = await withReturnPageSizes(sent, async (path) => {
    const file = zip.file(path);
    if (!file) return null;
    const pageSize = await readPageSizes(await file.async('blob'));
    const sizes = [];
    for (let page = 1; pageSize(page); page += 1) sizes.push(pageSize(page));
    return sizes;
  });
  const matchedPages = jobPagesOf(documents, manifest);
  if (matchedPages.size === 0) throw new Error('This project has no drawings from that Plot job.');
  const marksByDoc = new Map(documents.map((doc) => [doc.documentId, doc.marks || {}]));
  const { manifest: back } = buildReturnManifest({
    manifest, documents, libraryOf, checklistLabelOf: checklistLabelsFrom(templates),
    markups: withMarkLooks(collectJobMarkups(documents, manifest, marksByDoc, matchedPages), documents, manifest, marksByDoc, matchedPages), keptMarkups: keptJobMarkups(documents, manifest, marksByDoc),
    removed: deletedJobDevices(documents, manifest.job?.suiteJobId),
  });
  const sheets = new Set([...matchedPages.values()].map((at) => at.documentId));
  const file = await writeReturnJob(zip, await withFieldPhotos({
    zip, manifest: back, documents, labelOf: checklistLabelsFrom(templates), readMedia, onMediaLeftOut, used: size, isSheet: (doc) => sheets.has(doc.documentId),
  }));
  await rememberSent({ manifest: back, documents, openDoc });
  return file;
}

/** Where a job file holds what Survey changed in the Plot job its drawing came from. Plot reads it by this name. */
export const FIELD_CHANGES_FILE = 'field-changes.kvjob';

/**
 * A drawing sent on its own is a whole job file, so Plot can open it where the
 * Plot job isn't. With the changes inside it, Plot opens the job it has and asks
 * which to take, instead of making a second one out of the printed Sheet.
 */
export async function withFieldChanges(blob, changes) {
  if (!changes) return blob;
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  zip.file(FIELD_CHANGES_FILE, await changes.arrayBuffer());
  return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}
