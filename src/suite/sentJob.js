// A job that starts in Survey and goes to Plot or Walkthru (KAL-1055). Plot makes its own sheets of the drawings, and its job file
// brings every device and mark back under the id it left with. Each drawing here keeps what went, the way a walk's
// drawing keeps what the walk brought: so Plot's sheets take the place of these drawings, no device is here twice, and
// a word changed in one app since is told from one changed in the other.
import { fewAtOnce } from '../../supabase/functions/_shared/suite/fewAtOnce.js';
import { extractWalkthruNoteText } from './walkthruNoteText.js';
import { JOB_MARKUPS_META, PLOT_MARK_PIECE, jobMarkupKey } from './jobReturn.js';
import { factsKept } from './markFacts.js';
import { markPrint, partPrints } from './surveyMarkup.js';
import { PAGE_RECORDS_META_KEY } from '../utils/pageRecords.js';
import { SENT_PAGES_META } from '../utils/sentPages.js';
import { pageNameOf, pageNamed, pagesAreFromOutside, sentPagesValue } from './sourcePages.js';
import { PLOT_JOB_META, SENT_TO_NEW_JOB, SENT_TO_PLOT_META, WALK_DEVICES_META, walkSpotOf } from './walkthruHandoff.js';

const words = (value) => (typeof value === 'string' ? value.trim() : '');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const wholeId = (id) => String(id || '').replace(PLOT_MARK_PIECE, '');

const noteOf = (note) => extractWalkthruNoteText((typeof note === 'string' ? note : note?.text) ?? '');

/** What this device was when it went. */
const asSent = (marker, id) => ({
  ...Object.fromEntries(['name', 'building', 'wing', 'floor', 'location', 'description'].map((field) => [field, words(marker[field])])),
  note: noteOf(marker.note), spot: walkSpotOf(marker.bounds, marker.pageNumber), from: id,
});

function rememberIn(handle, { jobId, items, marks, pages, sentMarkers, sentObjects, plotName, sha, sentPages, name, late = false }) {
  // A Plot sheet has all of this from Plot, and goes back as field changes.
  if (handle.getMeta(PLOT_JOB_META)) return false;
  let changed = false;

  // The other app counts the pages as they went (sourcePages.js).
  if (sha && !pagesAreFromOutside(handle) && !(late && handle.getMeta(SENT_PAGES_META))) {
    // `name`: what the drawing was called, so one the crew renames after keeps their name (jobSheets.js).
    // `rotate`: each page's own turn as it went. Plot keeps a plan the way it first came (planMove.js).
    const rotate = [];
    for (const { pageNumber, rotation } of pages.values()) rotate[pageNumber - 1] = rotation;
    const list = { ...(sentPages || sentPagesValue(handle.getMeta(PAGE_RECORDS_META_KEY), sha)), rotate: Array.from(rotate, (one) => one || 0), ...(name && !late ? { name } : {}) };
    const before = handle.getMeta(SENT_PAGES_META);
    if (!same(before, list)) {
      handle.setMeta(SENT_PAGES_META, list);
      // What went before is counted by the new pages too: 0 when its page was taken out here.
      const marksSent = handle.getMeta(JOB_MARKUPS_META);
      if (marksSent?.length && before?.sha === list.sha && !same(before.pages, list.pages)) {
        handle.setMeta(JOB_MARKUPS_META, marksSent.map((entry) => ({ ...entry, pageNumber: pageNamed(list, pageNameOf(before, entry.pageNumber)) || 0 })));
      }
      changed = true;
    }
  }

  // A device copied here shares its shared id with the copy, so each goes by its own id.
  const sent = new Map(items.map((item) => [item.source.nativeId, item]));
  const markers = handle.getSurveyMarkers() || {};
  const next = { ...markers };
  const devices = {};
  const names = {};
  for (const [key, marker] of Object.entries(markers)) {
    const own = words(marker?.id) || key;
    const item = sent.get(own);
    if (!item || marker.deleted || marker.deletedAt) continue;
    if (late && (marker.suiteWalkBaseline || marker.suiteOrigin)) continue;
    names[plotName(item)] = [item.tag || '', item.pageId];
    // One a walk or a job brought keeps what that brought.
    if (marker.suiteOrigin || (marker.suiteWalkBaseline && marker.suiteWalkBaseline.from !== own)) continue;
    const { suiteId } = item;
    devices[suiteId] = [item.tag || '', item.pageId, ...(devices[suiteId]?.slice(2) || []), own];
    const { media, mediaFrom, mediaOff } = marker.suiteWalkBaseline || {};
    const went = asSent(sentMarkers.get(own) || marker, own);
    // Nobody knows by now what the other words were: one filled in here stays, and the other app is asked. Plot has the say on a Tag and a spot.
    const suiteWalkBaseline = { ...(late ? { name: went.name, spot: went.spot, from: own } : went), ...(media ? { media } : {}), ...(mediaFrom ? { mediaFrom } : {}), ...(mediaOff ? { mediaOff } : {}) };
    if (marker.suiteId === suiteId && same(marker.suiteWalkBaseline, suiteWalkBaseline)) continue;
    next[key] = { ...marker, suiteId, suiteWalkBaseline };
    changed = true;
  }
  if (changed) handle.applySurveyMarkers(next);
  const before = handle.getMeta(WALK_DEVICES_META);
  const all = late ? { ...before?.[jobId], ...devices } : devices;
  if (Object.keys(devices).length && !same(before?.[jobId], all)) {
    handle.setMeta(WALK_DEVICES_META, { ...before, [jobId]: all });
    changed = true;
  }

  const sentBefore = handle.getMeta(SENT_TO_PLOT_META);
  const list = { devices: { ...sentBefore?.[SENT_TO_NEW_JOB]?.devices, ...names } };
  if (Object.keys(list.devices).length && !same(list, sentBefore?.[SENT_TO_NEW_JOB])) {
    handle.setMeta(SENT_TO_PLOT_META, { ...sentBefore, [SENT_TO_NEW_JOB]: list });
    changed = true;
  }

  const listed = handle.getMeta(JOB_MARKUPS_META) || [];
  const others = listed.filter((entry) => entry.jobId !== jobId);
  const went = new Map();
  for (const mark of marks) {
    const id = wholeId(mark.id);
    const page = pages.get(mark.pageId);
    if (!id || !page || went.has(id) || (late && listed.some((entry) => entry.id === id))) continue;
    const { pageNumber, ...size } = page;
    const object = sentObjects.get(id);
    const parts = object && partPrints(object, size);
    if (object) went.set(id, { key: jobMarkupKey({ ...mark, id }), id, jobId, pageNumber, pageId: mark.pageId, page: size, sourceId: id, print: markPrint(object, size), ...(parts ? { parts } : {}), facts: factsKept(object) });
  }
  // One deleted here since an earlier send stays on the list, so Plot's copy of it stays out.
  const entries = [...others, ...listed.filter((entry) => entry.jobId === jobId && !went.has(entry.id)), ...went.values()];
  if (went.size && !same(entries, listed)) {
    handle.setMeta(JOB_MARKUPS_META, entries);
    changed = true;
  }
  return changed;
}

/** The file each of these drawings has now, by id. Asked for 100 at a time: a longer list of ids does not fit in one address. */
export async function drawingShas(supabase, ids) {
  const parts = Array.from({ length: Math.ceil(ids.length / 100) }, (_, at) => ids.slice(at * 100, at * 100 + 100));
  const found = await fewAtOnce(parts, async (some) => {
    const { data } = await supabase.from('documents').select('id, content_sha256').in('id', some);
    return data || [];
  });
  return new Map(found.flat().map((row) => [row.id, row.content_sha256]));
}

/**
 * Call once the file is on its way. It keeps what was in the file, not what someone changed since.
 * @param {object} input
 * @param {{manifest:object, markers:Map<string,object>, objects:Map<string,object>, sentPages?:Map<string,object>}} input.packed  from exportSurveyJob, onPacked
 * @param {(documentId:string)=>Promise<object>} input.openDoc  the drawing as the crew has it, not openOnSourcePages
 * @param {(documentId:string)=>(string|undefined)} [input.shaOf]  the stored PDF's content hash
 * @param {boolean} [input.late]  the job is back by now, and `packed` is made from the drawings as they are today
 */
export async function rememberSurveyJob({ packed, openDoc, shaOf = () => undefined, late = false }) {
  const { manifest, markers: sentMarkers, objects: sentObjects, sentPages } = packed || {};
  const jobId = manifest?.job?.suiteJobId;
  if (!jobId) return;
  // Plot holds each shared id once: a copy gets its own id on the end (copyNames.js).
  const first = new Map();
  for (const { suiteId, source } of manifest.items) if (!first.has(suiteId)) first.set(suiteId, source.nativeId);
  const plotName = ({ suiteId, source }) => (first.get(suiteId) === source.nativeId ? suiteId : `${suiteId}:${source.nativeId}`);
  const docs = new Map();
  for (const page of manifest.pages) {
    const documentId = page.pageId.slice(0, page.pageId.lastIndexOf(':'));
    if (!docs.has(documentId)) docs.set(documentId, { name: page.title, pages: new Map() });
    docs.get(documentId).pages.set(page.pageId, { pageNumber: page.pageIndex + 1, width: page.widthPt, height: page.heightPt, rotation: page.rotation || 0 });
  }
  await fewAtOnce(docs, async ([documentId, { name, pages }]) => {
    const items = manifest.items.filter((item) => pages.has(item.pageId));
    const marks = manifest.annotations.filter((mark) => pages.has(mark?.pageId));
    try {
      const handle = await openDoc(documentId);
      try {
        if (rememberIn(handle, { jobId, items, marks, pages, sentMarkers, sentObjects, plotName, sha: shaOf(documentId), sentPages: sentPages?.get(documentId), name, late })) {
          await handle.drain?.();
          await handle.flushSnapshot?.();
        }
      } finally {
        await handle.destroy?.();
      }
    } catch (error) {
      // Someone who can't edit the drawing can still send it, and so can anyone while it is locked: keepLate (suiteArrival.js) makes up for it.
      console.warn('[suite] could not keep what went', error);
    }
  });
}
