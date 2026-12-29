// Document-level lists that two people can change at the same time (KAL-1051).
//
// Layers, page scales, page turns and spaces were each saved as ONE value, so
// when two people (or two tabs) each added one with no internet, the last
// value to arrive replaced the other and a layer or a space was gone for good.
// Now each item is an entry of its own in the document's meta map,
// `<list>/<item>`, as bookmarks are (src/utils/sharedSidebar.js):
//   { v: <the item>, at: <its place in the list> }, or null once it is deleted.
// A list saved before this stays where it is and its items count until an
// entry for the same item says otherwise. Callers still read and write whole
// lists through getMetaValue / setMetaValue; only what changed is written.
const objectOf = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
// By id, the first of two with one id; an item saved with no id goes by its place.
const itemsOf = (list) => {
  const items = new Map();
  (Array.isArray(list) ? list : []).forEach((item, index) => {
    const id = item && String(item.id ?? `no-id-${index}`);
    if (id && !items.has(id)) items.set(id, item);
  });
  return [...items];
};
const byPage = (pages) => Object.entries(objectOf(pages)).filter(([, value]) => value != null);

// Two people who each added "Space 2" at the same moment: the later in the list
// reads as the next free one, "Space 3", the same on every screen.
function withDistinctNames(items) {
  const key = (name) => String(name ?? '').trim().toLowerCase();
  const taken = new Set(items.map((item) => key(item?.name)));
  const seen = new Set();
  return items.map((item) => {
    const name = key(item?.name);
    if (!name || !seen.has(name)) { seen.add(name); return item; }
    const [, base, number] = /^(.*?)(?:\s+(\d+))?$/.exec(String(item.name).trim());
    let next = Number(number || 1) + 1;
    while (taken.has(key(`${base} ${next}`))) next += 1;
    taken.add(key(`${base} ${next}`));
    seen.add(key(`${base} ${next}`));
    return { ...item, name: `${base} ${next}` };
  });
}

// split: the value as [item key, item] pairs in order. join: back again.
const LISTS = {
  annotationLayers: {
    split: (value) => [
      ...(objectOf(value).pdfOpacity == null ? [] : [['pdfOpacity', value.pdfOpacity]]),
      ...itemsOf(objectOf(value).layers).map(([id, layer]) => [`layer:${id}`, layer]),
    ],
    join: (pairs) => ({
      layers: pairs.filter(([key]) => key.startsWith('layer:')).map(([, layer]) => layer),
      ...Object.fromEntries(pairs.filter(([key]) => key === 'pdfOpacity')),
    }),
  },
  measureScales: {
    split: (value) => [
      ...(objectOf(value).all ? [['all', value.all]] : []),
      ...byPage(objectOf(value).pages).map(([page, scale]) => [`page:${page}`, scale]),
    ],
    join: (pairs) => ({
      all: pairs.find(([key]) => key === 'all')?.[1] || null,
      pages: Object.fromEntries(pairs.filter(([key]) => key.startsWith('page:')).map(([key, scale]) => [key.slice('page:'.length), scale])),
    }),
  },
  pagePresentation: { split: byPage, join: (pairs) => Object.fromEntries(pairs) },
  spaces: { split: itemsOf, join: (pairs) => withDistinctNames(pairs.map(([, space]) => space)) },
};

const listFor = (key) => (Object.hasOwn(LISTS, key) ? LISTS[key] : null);

/** True when one of the changed meta keys belongs to `key`: itself, or an item of that list. */
export function metaKeyChanged(changedKeys, key) {
  if (changedKeys.has(key)) return true;
  if (!listFor(key)) return false;
  for (const changed of changedKeys) if (typeof changed === 'string' && changed.startsWith(`${key}/`)) return true;
  return false;
}

// Every item still in the list, as item key -> { v, at }, and whether any has an entry of its own.
function readItems(map, key, list) {
  const items = new Map(list.split(map.get(key)).map(([item, v], at) => [item, { v, at }]));
  const prefix = `${key}/`;
  let own = false;
  map.forEach((entry, metaKey) => {
    if (!metaKey.startsWith(prefix)) return;
    own = true;
    if (entry) items.set(metaKey.slice(prefix.length), entry);
    else items.delete(metaKey.slice(prefix.length));
  });
  return { items, own };
}

/** The whole list, or undefined for a key that is not one of these lists or has no entries of its own yet. */
export function readSharedList(map, key) {
  const list = listFor(key);
  if (!list) return undefined;
  const { items, own } = readItems(map, key, list);
  if (!own) return undefined;
  // Two people's new items can share a place: the id settles it, the same on every screen.
  const pairs = [...items].sort(([a, x], [b, y]) => (x.at - y.at) || (a < b ? -1 : 1));
  return list.join(pairs.map(([item, { v }]) => [item, v]));
}

/** What to write so the list reads as `value`: { meta key: entry }, or null for a key that is not a list. */
export function sharedListWrites(map, key, value, same) {
  const list = listFor(key);
  if (!list || (value != null && typeof value !== 'object')) return null;
  const { items } = readItems(map, key, list);
  const pairs = list.split(value);
  const writes = {};
  const kept = new Set(pairs.map(([item]) => item));
  for (const item of items.keys()) if (!kept.has(item)) writes[`${key}/${item}`] = null;
  // An item keeps its place while the order allows; a new one goes between its neighbours.
  let last = -1;
  pairs.forEach(([item, v], index) => {
    const now = items.get(item);
    let at = now?.at;
    if (!(at > last)) {
      const next = pairs.slice(index + 1).map(([later]) => items.get(later)?.at).find((place) => place > last);
      at = next === undefined ? Math.floor(last) + 1 : (last + next) / 2;
    }
    last = at;
    if (!now || now.at !== at || !same(now.v, v)) writes[`${key}/${item}`] = { v, at };
  });
  return writes;
}
