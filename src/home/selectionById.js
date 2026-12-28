/* Id-keyed bulk-selection helpers (BL-17 S1 / KAL-298).

   Multi-select surfaces key their selection by stable item id, never by array
   position — a reorder, rebuild or refetch between selecting and acting must
   never retarget the action. These helpers resolve ids → items at ACTION time
   against the current list; ids that no longer match anything are silently
   skipped (a stale id affects nothing, never a different item).

   Contract: ids are expected unique per list (true for document ids and
   module ids by construction). If duplicates ever appear anyway, EVERY
   matching item is affected — filter semantics, no first-wins ambiguity. */

const toIdSet = (ids) => (ids instanceof Set ? ids : new Set(ids));

/* Order-preserving items whose `id` is in `ids`. Non-matching ids are
   skipped silently. */
export const pickByIds = (list, ids) => {
  const set = toIdSet(ids);
  return list.filter((item) => set.has(item.id));
};

/* The list minus every item whose `id` is in `ids`. */
export const removeByIds = (list, ids) => {
  const set = toIdSet(ids);
  return list.filter((item) => !set.has(item.id));
};

/* New list where `clone(item)` is inserted immediately after each item whose
   `id` is in `ids`. `clone` is called once per matching item, in list order. */
export const duplicateAfterByIds = (list, ids, clone) => {
  const set = toIdSet(ids);
  const out = [];
  list.forEach((item) => {
    out.push(item);
    if (set.has(item.id)) out.push(clone(item));
  });
  return out;
};

/* How many items before `index` are in `ids`: how far the open row, kept by
   position, moves when those items are removed (minus) or copied (plus).
   0 when nothing is open (-1). */
export const countPickedBefore = (list, ids, index) => pickByIds((list || []).slice(0, Math.max(0, index)), ids).length;

/* "Cameras copy", then "Cameras copy 2": a copy never takes a name its list
   already has. `taken` is a Set of lower-case names and learns each new one. */
export const copyNameFor = (name, taken) => {
  let label = `${name} copy`;
  for (let n = 2; taken.has(label.toLowerCase()); n += 1) label = `${name} copy ${n}`;
  taken.add(label.toLowerCase());
  return label;
};
export const namesTaken = (list, field = 'name') => new Set((list || []).map((item) => String(item?.[field] || '').toLowerCase()));
