// Kal Voe suite fields on a Survey Marker (KAL-588, suite spec KAL-584).
//
// Every tracked device carries the same shared id in Walkthru, Plot and
// Survey, plus where it is. On a Survey Marker these are plain fields of the
// marker record, so they ride the live-editing doc (each field its own entry
// under 'survey-marker-fields') and the row copy's annotation_data:
//
//   suiteId             the shared id. A marker made in Survey uses its own
//                       id; a copy (paste, duplicate, copy to another Module)
//                       keeps the original's, so one real camera never splits
//                       into two. A marker that arrived from another app keeps
//                       the id it came with.
//   libraryEntryId      the library Category it is (KAL-585)
//   libraryTypeEntryId  the library Category Type, when there is one
//   building, wing, floor, location   where it is
//
// Excel never writes any of these: they are not Excel columns, and an import
// always keeps the marker's own values (importFieldWhitelist.js).
// Dependency-free so the Node tests run it as it is.

export const SUITE_ID_FIELD = 'suiteId';
export const SUITE_LINK_FIELDS = Object.freeze(['libraryEntryId', 'libraryTypeEntryId']);
export const SUITE_PLACE_FIELDS = Object.freeze(['building', 'wing', 'floor', 'location']);
export const SUITE_MARKER_FIELDS = Object.freeze([SUITE_ID_FIELD, ...SUITE_LINK_FIELDS, ...SUITE_PLACE_FIELDS]);

const nonEmpty = (value) => typeof value === 'string' && value.trim() !== '';

/**
 * The marker's shared id: the one it carries, else its own id (a marker made
 * in Survey before this field existed still has one, with no rewrite).
 * @param {object} record  the marker record
 * @param {string} [ownId] the marker's key in the surveyMarkers map, when the
 *   record does not carry its own `id` / `annotationId`
 */
export function suiteIdOf(record, ownId = null) {
  if (record && nonEmpty(record.suiteId)) return record.suiteId;
  const id = ownId ?? record?.id ?? record?.annotationId ?? null;
  return id == null || id === '' ? null : String(id);
}

/** The suite fields a record carries (only those set), with the shared id resolved. */
export function suiteFieldsOf(record, ownId = null) {
  const out = {};
  const suiteId = suiteIdOf(record, ownId);
  if (suiteId) out.suiteId = suiteId;
  for (const field of [...SUITE_LINK_FIELDS, ...SUITE_PLACE_FIELDS]) {
    if (record && nonEmpty(record[field])) out[field] = record[field];
  }
  return out;
}

/**
 * The suite fields a COPY of this marker gets: the same shared id (one real
 * device), the same library links and the same place.
 */
export function suiteFieldsForCopy(record, ownId = null) {
  return suiteFieldsOf(record, ownId);
}

/**
 * The marker's library Category: its own link, else the link of the template
 * category it sits in (templates save their links since KAL-585).
 */
export function libraryEntryIdOf(record, template = null) {
  if (record && nonEmpty(record.libraryEntryId)) return record.libraryEntryId;
  if (!record?.categoryId || !template) return null;
  const modules = template.modules || template.spaces || template.config?.modules || [];
  const ordered = [...modules].sort((a, b) => (a?.id === record.moduleId ? -1 : b?.id === record.moduleId ? 1 : 0));
  for (const mod of ordered) {
    const category = (mod?.categories || mod?.cats || []).find((c) => c?.id === record.categoryId);
    if (category && nonEmpty(category.libraryEntryId)) return category.libraryEntryId;
  }
  return null;
}

/**
 * Keep the marker's own suite fields over anything an import wrote: the
 * import's candidate comes in, the original's suite fields go back on.
 */
export function freezeSuiteFields(candidate, original) {
  const safe = { ...candidate };
  for (const field of SUITE_MARKER_FIELDS) delete safe[field];
  // Only what the original stores: a marker with no stored suiteId keeps
  // none (its own id stands in), so an import adds nothing new to the record.
  if (original) Object.assign(safe, suiteFieldsFromRowData(original));
  return safe;
}

/** A marker made by an import carries no suite field from the workbook. */
export function stripSuiteFields(candidate) {
  const safe = { ...candidate };
  for (const field of SUITE_MARKER_FIELDS) delete safe[field];
  return safe;
}

export const SUITE_LANDING_FIELDS = Object.freeze(['closet', 'panel', 'port']);

/** Where Plot lands this marker's cable, or null when it says nothing. */
export function suiteLandingOf(marker) {
  const landing = marker?.suiteLanding;
  if (!landing || typeof landing !== 'object' || Array.isArray(landing)) return null;
  const out = {};
  for (const field of SUITE_LANDING_FIELDS) if (nonEmpty(landing[field])) out[field] = landing[field].trim();
  return Object.keys(out).length ? out : null;
}

/** Copy the suite fields from the row's annotation_data onto a local marker. */
export function suiteFieldsFromRowData(annotationData) {
  const out = {};
  if (!annotationData || typeof annotationData !== 'object') return out;
  for (const field of SUITE_MARKER_FIELDS) {
    if (nonEmpty(annotationData[field])) out[field] = annotationData[field];
  }
  // Where a marker from a job file arrived (KAL-758, jobReturn.js).
  const origin = annotationData.suiteOrigin;
  if (origin && typeof origin === 'object' && !Array.isArray(origin) && nonEmpty(origin.pageId)) out.suiteOrigin = origin;
  // What the sending app calls its Category (KAL-1005, suite/templateRule.js).
  const came = annotationData.suiteCategory;
  if (came && typeof came === 'object' && nonEmpty(came.name)) {
    const aliases = Array.isArray(came.aliases) ? came.aliases.filter(nonEmpty) : [];
    out.suiteCategory = { name: came.name, ...(aliases.length ? { aliases } : {}), ...(nonEmpty(came.doorType) ? { doorType: came.doorType, doorCode: came.doorCode ?? null } : {}) };
  }
  // Where its cable lands in Plot (KAL-1012): closet, panel or switch, port.
  const landing = suiteLandingOf(annotationData);
  if (landing) out.suiteLanding = landing;
  // The Category it had before its Template went away (suite/walkthruHandoff.js withWaitingFor).
  const left = annotationData.suiteLeft;
  if (left && typeof left === 'object' && nonEmpty(left.categoryId)) {
    out.suiteLeft = { categoryId: left.categoryId, ...(nonEmpty(left.moduleId) ? { moduleId: left.moduleId } : {}) };
  }
  // No longer in the walk or job it came from (KAL-1005, suite/walkSheets.js).
  if (annotationData.suiteGone === 'walk' || annotationData.suiteGone === 'job') out.suiteGone = annotationData.suiteGone;
  // Last arrived Tag/place values from a Walkthru/Plot handoff (#1593), so a
  // resend can tell a field edit from an untouched field.
  const walkBaseline = annotationData.suiteWalkBaseline;
  if (walkBaseline && typeof walkBaseline === 'object' && !Array.isArray(walkBaseline)) {
    const picked = {};
    let hasAny = false;
    for (const key of ['name', ...SUITE_PLACE_FIELDS, 'description']) {
      if (Object.prototype.hasOwnProperty.call(walkBaseline, key)) {
        picked[key] = nonEmpty(walkBaseline[key]) ? walkBaseline[key].trim() : null;
        hasAny = true;
      }
    }
    // The note the last send brought, kept as written (Plot #956).
    if (Object.prototype.hasOwnProperty.call(walkBaseline, 'note')) {
      picked.note = typeof walkBaseline.note === 'string' ? walkBaseline.note : '';
      hasAny = true;
    }
    // What the walk itself last said, kept beside Plot's words for a device both sent.
    const wordsOf = (said) => (said && typeof said === 'object' && !Array.isArray(said)
      ? Object.fromEntries(['name', ...SUITE_PLACE_FIELDS, 'description', 'note']
        .filter((key) => key in said).map((key) => [key, typeof said[key] === 'string' ? said[key] : null])) : null);
    const last = wordsOf(walkBaseline.walk);
    if (last) picked.walk = last;
    // The words it brought straight here over Plot's, with that walk's id and time (KAL-1055).
    const brought = ['location', 'note'].map((key) => [key, walkBaseline.walk?.brought?.[key]]).filter(([, one]) => [one?.said, one?.id, one?.at].every(nonEmpty));
    if (last && brought.length) picked.walk.brought = Object.fromEntries(brought.map(([key, { said, id, at }]) => [key, { said, id, at }]));
    // Which Node that was, and what the other walks with this device said: a walk and its duplicate (KAL-1055).
    if (nonEmpty(walkBaseline.walkFrom)) picked.walkFrom = walkBaseline.walkFrom;
    const others = Object.entries(walkBaseline.said && typeof walkBaseline.said === 'object' ? walkBaseline.said : {})
      .map(([id, said]) => [id, wordsOf(said)]).filter(([, said]) => said);
    if (others.length) picked.said = Object.fromEntries(others);
    // The sending app's own id for it, which tells copies of a device apart (KAL-1055).
    if (nonEmpty(walkBaseline.from)) {
      picked.from = walkBaseline.from;
      hasAny = true;
    }
    // The Category a send gave it, which tells one picked here from it (KAL-1055).
    if (nonEmpty(walkBaseline.category)) {
      picked.category = walkBaseline.category;
      hasAny = true;
    }
    // The answers the last job file brought, so a send back says only the ones changed here.
    const { answers } = walkBaseline;
    if (answers && typeof answers === 'object' && !Array.isArray(answers)) {
      picked.answers = Object.fromEntries(Object.entries(answers).filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value)));
      hasAny = true;
    }
    // Which words Plot took from here have been heard already: each counts once (KAL-1055).
    const heard = Object.entries(walkBaseline.taken && typeof walkBaseline.taken === 'object' ? walkBaseline.taken : {}).filter(([, at]) => nonEmpty(at));
    if (heard.length) picked.taken = Object.fromEntries(heard);
    // Where the walk put it, so it follows its node until someone moves it here.
    const { spot } = walkBaseline;
    if (spot && [spot.page, spot.x, spot.y].every(Number.isFinite)) {
      picked.spot = { page: spot.page, x: spot.x, y: spot.y };
      hasAny = true;
    }
    // The photos and voice notes the sends brought (suite/deviceMedia.js).
    if (Array.isArray(walkBaseline.media)) {
      picked.media = walkBaseline.media.filter(nonEmpty);
      hasAny = true;
    }
    // Which of them each walk or job last had here, and which one took one off.
    const kept = (value, use) => Object.entries(value && typeof value === 'object' && !Array.isArray(value) ? value : {})
      .filter(([, one]) => use(one));
    const from = kept(walkBaseline.mediaFrom, Array.isArray).map(([id, keys]) => [id, keys.filter(nonEmpty)]);
    if (from.length) picked.mediaFrom = Object.fromEntries(from);
    const off = kept(walkBaseline.mediaOff, nonEmpty);
    if (off.length) picked.mediaOff = Object.fromEntries(off);
    if (hasAny) out.suiteWalkBaseline = picked;
  }
  return out;
}
