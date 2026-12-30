// What somebody did on a drawing after a device, or a whole page, went on to
// another one: in the moment of the send, or with no internet for a day
// (KAL-1055). The marker left behind has it (_shared/suite/wentOn.js), and a
// page that was emptied has what is new on it. Both go after the rest.
import { MARKER_WENT_TO } from '../../supabase/functions/_shared/surveyMarkerDocSync.js';
import { WENT_ON_META, caughtUp, hasLateWork, movedLate, withLateWork, workPrint } from '../../supabase/functions/_shared/suite/wentOn.js';
import { PLAN_MOVES_META, bringPage, followPlan, leavePage, stepOf } from './planMove.js';

const LONGEST_WAY = 20;

/**
 * Takes late work on `documentId` to where its devices and pages are now.
 * @param {object} input
 * @param {(id:string) => Promise<object>} input.openDoc
 * @param {(id:string) => Promise<string|null>} [input.newestOf] the version of a drawing in use now, or null when it can't be written
 * @returns {Promise<number>} how many devices and marks went across
 */
export async function carryWentOn({ openDoc, documentId, newestOf = async (id) => id }) {
  const old = await openDoc(documentId);
  const open = new Map(); // drawing -> { handle, markers, next }
  const drawing = async (asked) => {
    const id = await newestOf(asked);
    if (!id || id === documentId) return null;
    if (!open.has(id)) {
      const handle = await openDoc(id);
      const markers = handle.getSurveyMarkers() || {};
      open.set(id, { handle, markers, next: { ...markers }, refused: handle.getHistoryQuarantineGeneration?.() ?? 0 });
    }
    return open.get(id);
  };
  // Where the plan went after the page came to its sheet.
  const movedSince = (handle, { pageNumber, moves }) => followPlan((handle.getMeta(PLAN_MOVES_META) || []).slice(moves), pageNumber);
  let carried = 0;
  try {
    const gone = old.getMarkersGoneOn?.() || {};
    const notes = {};
    for (const [key, late] of Object.entries(gone)) {
      if (!hasLateWork(late)) continue;
      let went = late[MARKER_WENT_TO];
      let spot = movedLate(late) ? late : null;
      let waits = false; // that drawing can't be written now: the work stays here for the next time
      for (let step = 0; went && step < LONGEST_WAY; step += 1) {
        const there = await drawing(went.documentId);
        if (!there) { waits = true; break; }
        const { handle, next } = there;
        if (spot && went.from) {
          spot = followPlan([{ pageNumber: 1, from: went.from, to: went.to }], 1)?.marker(spot) || null;
          spot = spot && (movedSince(handle, went)?.marker(spot) || spot);
        } else spot = null; // the sender put it at a spot of its own
        const at = next[key] ? key : late.suiteId && Object.keys(next).find((one) => next[one]?.suiteId === late.suiteId);
        if (at) {
          next[at] = { ...withLateWork(next[at], late), ...(spot ? { bounds: spot.bounds } : {}) };
          carried += 1;
          break;
        }
        went = handle.getMarkersGoneOn?.()[key]?.[MARKER_WENT_TO] || null; // it went on again, or somebody deleted it there
      }
      if (!waits) notes[key] = caughtUp(late);
    }
    // One deleted here since goes from its new drawing too, unless somebody did more on it there.
    const keysHere = old.getSurveyMarkerKeys ? new Set(old.getSurveyMarkerKeys()) : null;
    const meta = old.getMeta(WENT_ON_META);
    const devices = {};
    for (const [id, keys] of Object.entries(meta?.devices || {})) {
      const known = Object.entries(keys);
      const deleted = known.filter(([key]) => keysHere && !keysHere.has(key));
      const there = deleted.length ? await drawing(id) : null;
      for (const [key, print] of there ? deleted : []) {
        if (!there.next[key] || workPrint(there.next[key]) !== print) continue;
        delete there.next[key];
        carried += 1;
      }
      const left = there ? known.filter(([key]) => keysHere.has(key)) : known;
      if (left.length) devices[id] = Object.fromEntries(left);
    }
    const settled = JSON.stringify(devices) !== JSON.stringify(meta?.devices || {});
    for (const { handle, markers, next } of open.values()) {
      if (Object.keys(next).length !== Object.keys(markers).length || Object.keys(next).some((key) => next[key] !== markers[key])) handle.applySurveyMarkers(next);
    }

    const left = [];
    for (const [page, went] of Object.entries(meta?.pages || {})) {
      const from = Number(page);
      const isNew = old.getByPage()?.[page]?.objects?.length || Object.values(old.getSurveyMarkers() || {}).some((marker) => marker?.bounds && (marker.pageNumber ?? 1) === from);
      const there = isNew ? await drawing(went.documentId) : null;
      const step = there && stepOf(went);
      if (!step) continue;
      const now = bringPage({ old, from, handle: there.handle, to: went.pageNumber, step, after: movedSince(there.handle, went) });
      carried += now.objects.length + Object.keys(now.markers).length;
      const landed = there.handle.getSurveyMarkers() || {};
      left.push({ from, went: { ...now, markers: Object.fromEntries(Object.entries(now.markers).filter(([key]) => landed[key])) }, to: went });
    }
    for (const { handle, refused } of open.values()) {
      await handle.drain?.();
      const { healthy, queueSize } = handle.getSyncStatus?.() || {};
      if (healthy === false || queueSize > 0 || (handle.getHistoryQuarantineGeneration?.() ?? 0) !== refused) throw new Error('The other drawing did not take it.');
      await handle.flushSnapshot?.();
    }
    // Off here only once the other drawings have it.
    for (const one of left) leavePage({ old, ...one });
    if (Object.keys(notes).length) old.setMarkersGoneOn?.(notes);
    if (settled) old.setMeta(WENT_ON_META, { ...old.getMeta(WENT_ON_META), devices });
    if (settled || left.length || Object.keys(notes).length) {
      await old.drain?.();
      await old.flushSnapshot?.();
    }
    return carried;
  } finally {
    for (const { handle } of open.values()) await handle.destroy?.();
    await old.destroy?.();
  }
}
