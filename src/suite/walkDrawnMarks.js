// The marks drawn on a live Walkthru walk, for New / Import > Walkthru
// (KAL-1000). A job file brings its marks along; this way in reads the walk
// itself and used to leave them all behind, a redaction box too: the page came
// in with what the box hides in plain sight.
import { renumberCounters } from '../utils/counterNumbering.js';
import { isRedactionStroke, takeRedactions, walkMarkups } from './walkMarkup.js';

const PAGE = 500;

/**
 * A layer switched off in Walkthru stays out, as in Walkthru's own
 * PDF. A mark whose layer is gone is on the default one. What a redaction hides stays hidden, and
 * the plan scale is no drawing.
 */
function onHiddenLayer(state) {
  const layers = Array.isArray(state?.layers) ? state.layers : [];
  const known = new Set(layers.map((layer) => layer?.id));
  const hidden = new Set(layers.filter((layer) => layer?.visible === false).map((layer) => layer.id));
  return ({ stroke }) => hidden.has(known.has(stroke?.layerId) ? stroke.layerId : 'default')
    && !isRedactionStroke(stroke) && !stroke?.pageScale;
}

/** Every mark of a walk. Throws when they can't be read: a redaction may be among them. */
export async function readDrawnMarks(supabase, walkthroughId) {
  const db = supabase.schema('walkthru');
  const marks = [];
  const walk = await db.from('walkthroughs').select('*').eq('id', walkthroughId).maybeSingle();
  if (walk.error) throw new Error(`Could not read the walk's layers: ${walk.error.message || walk.error}`);
  const off = onHiddenLayer(walk.data?.annotation_layers);
  // In a duplicated walk a mark goes by the one it is a copy of, so it is known here (KAL-1055). A page copied
  // since has the same marks a second time: those go by their own ids.
  const named = new Set();
  const nameOf = (mark, first) => { if (!first || named.has(first)) return mark; named.add(first); return { ...mark, id: first }; };
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from('annotations')
      .select(`id, floor_id, page_index, kind, stroke, version, created_at${walk.data?.copied_from ? ', copied_from' : ''}`)
      .eq('walkthrough_id', walkthroughId).is('deleted_at', null)
      .order('created_at').order('id').range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not read the walk's marks: ${error.message || error}`);
    marks.push(...(data || []).map(({ copied_from: first, ...mark }) => nameOf(off(mark) ? { ...mark, off: true } : mark, first)));
    if ((data || []).length < PAGE) return marks;
  }
}

/** A pin's number is counted when it is drawn, so the one saved on it can be old. */
function counted(marks) {
  const pins = marks.filter((mark) => mark.stroke?.counter);
  if (!pins.length) return [...marks];
  const { all } = renumberCounters({ all: { objects: pins.map(({ id, stroke }) => ({ id, data: { ...stroke.counter, type: 'counter' } })) } });
  const numbers = new Map(all.objects.map(({ id, data }) => [id, data]));
  return marks.map((mark) => {
    const data = numbers.get(mark.id);
    if (!data) return mark;
    const { displayNumber, seriesStart } = data;
    return { ...mark, stroke: { ...mark.stroke, counter: { ...mark.stroke.counter, displayNumber, seriesStart } } };
  });
}

/** `drawnMarks` for sendWalkToProject. */
export function walkDrawnMarks(rows, { cut } = {}) {
  // As Walkthru stacks them: a mark never moved keeps the order it was made in.
  // A pin on a hidden layer still counts, so the others keep their numbers.
  const marks = counted(rows || []).filter((mark) => !mark.off).sort((a, b) => (a.stroke?.stackOrder ?? 0) - (b.stroke?.stackOrder ?? 0));
  return {
    rowsOf(floorId) {
      const own = marks.filter((mark) => mark.floor_id === floorId);
      // The pages its links go to are followed to where they end up, too.
      const targets = new Set(marks.map(({ stroke }) => stroke?.link).filter((link) => link?.floorId === floorId).map((link) => link.pageIndex));
      return [...own, ...[...targets].map((index) => ({ id: `page:${index}`, page_index: index, stroke: null }))];
    },
    /**
     * @param {object[]} rows  this drawing's marks, page_index as the pages now are
     * @param {object[]} before  the same marks with the walk's own page_index
     */
    async place({ floorId, blob, rows: placed, before, turnOf }) {
      const was = new Map(before.map((mark) => [mark.id, mark.page_index]));
      const pageName = (floor, index) => `${floor}:${index}`;
      const turnOfPage = (pageId) => (pageId.startsWith(`${floorId}:`) ? turnOf(Number(pageId.slice(floorId.length + 1))) : 0);
      const pageNumbers = new Map();
      const found = placed.filter((mark) => Number.isInteger(mark.page_index)).flatMap((mark) => {
        pageNumbers.set(pageName(floorId, was.get(mark.id)), mark.page_index + 1);
        // The page's plan scale is kept as a mark in Walkthru.
        if (mark.stroke?.pageScale) return [{ mark: { shape: 'pageScale', pageId: pageName(floorId, was.get(mark.id)), points: [], scale: mark.stroke.pageScale }, pageNumber: mark.page_index + 1 }];
        return walkMarkups(mark, { pageId: pageName(floorId, was.get(mark.id)), pageIdOf: pageName, turnOf: turnOfPage })
          .map((markup) => ({ mark: markup, pageNumber: mark.page_index + 1 }));
      });
      const { kept, boxes } = takeRedactions(found.map(({ mark }) => mark));
      const pageOf = new Map(found.map(({ mark, pageNumber }) => [mark.pageId, pageNumber]));
      const stays = new Set(kept);
      let out = blob;
      if (boxes.size) {
        const cutRedactions = cut || (await import('../utils/cutRedactions.js')).cutRedactions;
        const bytes = await cutRedactions(new Uint8Array(await blob.arrayBuffer()), [...boxes].map(([pageId, list]) => ({ pageNumber: pageOf.get(pageId), boxes: list })));
        out = new Blob([bytes], { type: 'application/pdf' });
      }
      return {
        blob: out,
        // Which page each of these is now, for a link from another drawing.
        pageNumbers,
        markups: found.filter(({ mark }) => stays.has(mark)).map((entry) => {
          const linkPage = pageNumbers.get(entry.mark.link?.pageId);
          return linkPage ? { ...entry, linkPage } : entry;
        }),
      };
    },
  };
}
