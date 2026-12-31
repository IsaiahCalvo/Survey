// Comments are rows on the server, not part of the drawing's own file, so they
// don't come along by themselves when Plot sends a job again (KAL-1055). A new
// version gets the older one's threads, each on its spot on the plan. A page
// that became a drawing of its own takes its threads with it.
import { mapCommentRow } from '../services/markComments.js';
import { everyRow } from '../../supabase/functions/_shared/suite/everyRow.js';
import { WENT_ON_META } from '../../supabase/functions/_shared/suite/wentOn.js';
import { PAGE_FROM_META, PLAN_MOVES_META, followPlan } from './planMove.js';

const COLUMNS = 'id, document_id, thread_id, mark_id, page_number, sheet_gone, deleted_at, pin_x, pin_y, pin_kind';
const AT_ONCE = 100;

/** The thread starts on these drawings, by drawing. Those on a page somebody deleted stay with that page. */
async function threadsOn(client, documentIds) {
  const byDocument = new Map();
  for (let at = 0; at < documentIds.length; at += AT_ONCE) {
    const ids = documentIds.slice(at, at + AT_ONCE);
    const { data, error } = await everyRow(() => client.from('mark_comments').select(COLUMNS).in('document_id', ids).is('thread_id', null));
    if (error) throw new Error(`comments not read: ${error.message}`);
    for (const row of data || []) if (!row.sheet_gone) byDocument.set(row.document_id, [...(byDocument.get(row.document_id) || []), mapCommentRow(row)]);
  }
  return byDocument;
}

const asSpot = ({ pageNumber, pin }) => ({ pageNumber, ...(pin ? { bounds: { x: pin.x, y: pin.y, width: 0, height: 0 } } : {}) });
const onSource = (handle, spot) => (handle.spotToSource ? handle.spotToSource(spot) : spot);
const onShown = (handle, spot) => (handle.spotToShown ? handle.spotToShown(spot) : spot);
const since = (handle, moves) => (handle.getMeta(PLAN_MOVES_META) || []).slice(moves);
const follow = (moves, spot) => (spot.bounds && followPlan(moves, spot.pageNumber)?.marker(spot)) || spot;
const said = ({ pageNumber, bounds }) => ({ page: pageNumber, ...(bounds ? { x: bounds.x, y: bounds.y } : {}) });

/** Where a spot on a page is on the drawing its page went to: `went` is what planMove.js kept of that. */
function afterPage(went, spot, handle) {
  const there = follow([{ pageNumber: spot.pageNumber, from: went.from, to: went.to }], spot);
  return follow(since(handle, went.moves), { ...there, pageNumber: went.pageNumber });
}

/** { thread id: spot } for the threads of an older version that go to the one that took its place. */
export function spotsOnNewVersion({ threads, old, next, oldId }) {
  // A long file of a walk, and this is the drawing of one of its pages.
  const one = next.getMeta(PAGE_FROM_META);
  const from = one?.documentId === oldId ? one : null;
  const moves = since(next, (old.getMeta(PLAN_MOVES_META) || []).length);
  const elsewhere = old.getMeta(WENT_ON_META)?.pages || {}; // on a drawing of its own by now
  return Object.fromEntries(threads.flatMap((thread) => {
    const spot = onSource(old, asSpot(thread));
    // On a page the crew made: it is the same page there.
    if (!spot) return from ? [] : [[thread.id, said(asSpot(thread))]];
    if (from ? spot.pageNumber !== from.fromPage : elsewhere[spot.pageNumber]) return [];
    const there = onShown(next, from ? afterPage(from, spot, next) : follow(moves, spot));
    return there ? [[thread.id, said(there)]] : [];
  }));
}

/** drawing -> { thread id: spot } for the threads on pages that went to drawings of their own. */
export async function spotsOnOwnDrawings({ threads, old, open }) {
  const pages = old.getMeta(WENT_ON_META)?.pages || {};
  const byDrawing = new Map();
  for (const thread of threads) {
    const spot = onSource(old, asSpot(thread));
    const went = spot && pages[spot.pageNumber];
    const next = went && await open(went.documentId);
    const there = next && onShown(next.handle, afterPage(went, spot, next.handle));
    if (there) byDrawing.set(next.id, { ...byDrawing.get(next.id), [thread.id]: said(there) });
  }
  return byDrawing;
}

/**
 * After a send, and for what somebody wrote on an older drawing since: every
 * thread goes where its page is now. Doing it again brings only what is new.
 * @param {object} input
 * @param {string[]} [input.documentIds] the drawings in use that this send wrote to: their older versions give what they have
 * @param {string[]} [input.leftIds] drawings with pages that went to drawings of their own
 * @param {(id:string) => Promise<string|null>} [input.newestOf] the version of a drawing in use now
 * @returns {Promise<number>} how many comments went
 */
export async function bringComments({ client, openDoc, documentIds = [], leftIds = [], newestOf = async (id) => id }) {
  const earlier = [];
  for (let at = 0; at < documentIds.length; at += AT_ONCE) {
    const ids = documentIds.slice(at, at + AT_ONCE);
    const { data, error } = await everyRow(() => client.from('documents').select('id, superseded_by').in('superseded_by', ids));
    if (error) throw new Error(`older versions not read: ${error.message}`);
    earlier.push(...(data || []));
  }
  const from = [...new Set([...earlier.map((row) => row.id), ...leftIds])];
  const threads = from.length ? await threadsOn(client, from) : new Map();
  if (!threads.size) return 0;

  const open = new Map();
  const opened = async (id) => {
    if (!open.has(id)) open.set(id, await openDoc(id));
    return open.get(id);
  };
  let brought = 0;
  const bring = async (fromId, toId, spots, sameDrawing = false) => {
    if (!Object.keys(spots).length || fromId === toId) return;
    let { data, error } = await client.rpc('bring_page_comments', { p_from_document_id: fromId, p_to_document_id: toId, p_spots: spots });
    if (error?.code === 'PGRST202' || error?.code === '42883') {
      // A server without it yet: a new version still gets them, at the old spots.
      if (!sameDrawing) return;
      ({ data, error } = await client.rpc('carry_mark_comments', { p_from_document_id: fromId, p_to_document_id: toId }));
    }
    if (error) throw new Error(`comments not brought: ${error.message}`);
    brought += Number(data) || 0;
  };
  try {
    for (const { id, superseded_by: nextId } of earlier) {
      if (!threads.has(id)) continue;
      await bring(id, nextId, spotsOnNewVersion({ threads: threads.get(id), old: await opened(id), next: await opened(nextId), oldId: id }), true);
    }
    for (const [id, its] of threads) {
      const byDrawing = await spotsOnOwnDrawings({
        threads: its, old: await opened(id),
        open: async (asked) => { const now = await newestOf(asked); return now ? { id: now, handle: await opened(now) } : null; },
      });
      for (const [toId, spots] of byDrawing) await bring(id, toId, spots);
    }
  } finally {
    for (const handle of open.values()) await handle.destroy?.();
  }
  return brought;
}

/** "3 comments stay in Survey.": comments are between the people of one app, so no send takes them along. '' when there are none or the count can't be read. */
export async function commentsStayWords(client, documentIds) {
  let count = 0;
  try {
    for (const rows of (await threadsOn(client, documentIds)).values()) count += rows.filter((row) => !row.deletedAt).length;
  } catch {
    return '';
  }
  return count ? `${count} ${count === 1 ? 'comment stays' : 'comments stay'} in Survey.` : '';
}
