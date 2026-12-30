// A device that has another Category in the walk or job than the last time it came (KAL-1055).
//
// A marker keeps the name its Category had where it came from (`suiteCategory`). A name that is not the same any
// more is one of two things: the Category got a new name there, which changes nothing here, or the device got
// another Category. Only what was sent can tell them apart, by plain rules and never by a guess.
const clean = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const lower = (value) => (clean(value) || '').toLowerCase();
const keyOf = (type) => lower(type?.doorType) || lower(type?.name);
const namesOf = (type) => [type?.doorType, type?.name, ...(type?.aliases || [])].map(lower).filter(Boolean);

/** Whether two names a Category came with are for one Category. A Plot door type is told by its own name. */
function sameCategory(before, now) {
  if (clean(before?.doorType) && clean(now?.doorType)) return lower(before.doorType) === lower(now.doorType);
  const names = new Set(namesOf(before));
  return namesOf(now).some((name) => names.has(name));
}

/**
 * The Categories that only got a new name since the walk or job last came: the old name is on no device in it any
 * more, no device here had the new one, and it is the name most of the old one's devices have now.
 * @param {object} walk
 * @param {Iterable<object>} markers  the markers already here
 * @returns {Map<string,string>} the old name -> the new one
 */
export function categoryRenames(walk, markers) {
  const typeById = new Map((walk?.nodeTypes || []).map((type) => [type.id, type]));
  const typeOf = new Map();
  const inUse = new Set();
  for (const node of (walk?.floors || []).flatMap((floor) => floor?.nodes || [])) {
    const type = typeById.get(node?.node_type_id);
    if (!type) continue;
    typeOf.set(clean(node.suite_device_id) || node.id, type);
    for (const name of namesOf(type)) inUse.add(name);
  }
  const had = new Set();
  const moved = new Map();
  for (const marker of markers || []) {
    const before = marker?.suiteCategory;
    if (!clean(before?.name) || marker.deleted) continue;
    for (const name of namesOf(before)) had.add(name);
    const now = typeOf.get(marker.suiteId);
    if (!now || sameCategory(before, now)) continue;
    const counts = moved.get(keyOf(before)) || new Map();
    counts.set(keyOf(now), (counts.get(keyOf(now)) || 0) + 1);
    moved.set(keyOf(before), counts);
  }
  const renames = new Map();
  for (const [name, counts] of moved) {
    const [[now, count], next] = [...counts].sort((a, b) => b[1] - a[1]);
    // One device alone tells nothing: it is named, so the person can look.
    if (!inUse.has(name) && !had.has(now) && count > 1 && count > (next?.[1] || 0)) renames.set(name, now);
  }
  return renames;
}

/** Whether this marker's device now has another Category where it comes from. `renames` is categoryRenames'. */
export function hasOtherCategory(marker, type, renames) {
  const before = marker?.suiteCategory;
  if (!renames || !clean(before?.name) || !clean(type?.name)) return false;
  return !sameCategory(before, type) && renames.get(keyOf(before)) !== keyOf(type);
}

/** What the devices a send put in each Category here called it where they came from: Category id -> names. */
export function namesByCategory(documents) {
  const names = new Map();
  for (const marker of (documents || []).flatMap((doc) => Object.values(doc?.markers || {}))) {
    const id = clean(marker?.suiteWalkBaseline?.category);
    if (!id || marker.deleted) continue;
    const said = names.get(id) || new Set();
    for (const name of [marker.suiteCategory?.doorType, marker.suiteCategory?.name, ...(marker.suiteCategory?.aliases || [])]) if (clean(name)) said.add(clean(name));
    names.set(id, said);
  }
  return names;
}

/**
 * The Category a person picked here for a device, in place of the one the last send gave it, as a job file says one:
 * its name, the names the job itself has for it, and what it `was`. Null when it is still the one it came with.
 */
export function pickedCategory(marker, libraryOf, cameAs = new Map()) {
  const given = clean(marker?.suiteWalkBaseline?.category);
  const id = clean(marker?.categoryId);
  if (!given || !id || given === id) return null;
  const now = libraryOf(marker);
  const before = libraryOf({ ...marker, categoryId: given, libraryTypeEntryId: null });
  const [name, was] = [clean(now?.categoryName), clean(before?.categoryName) || clean(marker.suiteCategory?.name)];
  // The same Category in another Template is no change.
  if (!name || !was || lower(name) === lower(was)) return null;
  const aliases = [...(cameAs.get(id) || [])].filter((alias) => lower(alias) !== lower(name));
  return {
    ...(clean(now.categoryEntryId) ? { categoryEntryId: clean(now.categoryEntryId) } : {}),
    categoryName: name,
    ...(clean(now.typeName) ? { typeName: clean(now.typeName) } : {}),
    ...(aliases.length ? { aliases } : {}),
    was: { categoryName: was },
  };
}
