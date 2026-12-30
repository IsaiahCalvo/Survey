// What the viewer needs to know of a walk's or job's devices before anything is sent: which ones wait for a
// Category, and where one is. Its own small file, as every start of the app loads it; walkthruHandoff.js, with
// the whole hand-off, loads when somebody sends or brings in a walk.

export const SUITE_PAGE_LOCATIONS_META_KEY = 'suitePageLocations';

const nonEmpty = (value) => typeof value === 'string' && value.trim() !== '';
const clean = (value) => (nonEmpty(value) ? value.trim() : null);

// A device whose Category is in no Template here waits for one (KAL-1005). It
// is a marker like any other, on its page, under an id that says what it waits
// for. Devices imported before this carry the same ids, so they wait too.
export const WAITING_MODULE_ID = 'suite-transfer';

/** True for a marker no Template Category has taken yet. */
export function isWaitingMarker(marker) {
  return /^suite:/.test(String(marker?.categoryId ?? ''));
}

/** Whether a person worked on this marker's checklist: a send never takes that away. */
export const hasAnswers = (marker) => Object.values(marker.checklistResponses || {})
  .some((answer) => (answer && typeof answer === 'object' ? Object.entries(answer).some(([key, value]) => key !== 'label' && (Array.isArray(value) ? value.length : value)) : answer));

/**
 * A waiting device with answers to the checklist of a Category that is gone here. Only that Category, or one with
 * its name, takes it: under the Category for all doors its answers would be seen nowhere. A person picks for it.
 */
export const keepsToItsOwn = (marker) => Boolean(marker?.suiteLeft) && !marker.deleted && isWaitingMarker(marker) && hasAnswers(marker);

export function waitingCategoryId(type) {
  const name = [clean(type?.doorCode), clean(type?.doorType)].filter(Boolean).join(' ') || clean(type?.name);
  return name ? `suite:name:${name}` : `suite:${type?.id ?? 'unknown'}`;
}

// A Category can also leave: its Template was deleted or archived, or the
// Category was taken out of it. A device that came with a walk or a job and
// still points there must not vanish with it (KAL-1005).
const cameWithSuite = (marker) => Boolean(marker) && !marker.deleted && !marker.deletedAt
  && Boolean(marker.suiteCategory || marker.suiteWalkBaseline || marker.suiteOrigin);

/** The Categories of these walk or job devices that are not in `known` (a Set of ids). */
export function unseenCategoryIds(markers, known) {
  const ids = new Set();
  for (const marker of Object.values(markers || {})) {
    if (!cameWithSuite(marker) || !marker.categoryId || isWaitingMarker(marker)) continue;
    if (!known.has(marker.categoryId)) ids.add(marker.categoryId);
  }
  return ids;
}

/**
 * The markers with every walk or job device of these Categories waiting; its
 * answers stay. `suiteLeft` keeps the Category it had, so a Template that comes
 * back from the Archive gets its devices again, also one from before KAL-1005
 * that has no Category name to be found by (templateRule.js connectWaiting).
 */
export function withWaitingFor(markers, ids) {
  let next = markers;
  if (!ids?.size) return next;
  for (const [key, marker] of Object.entries(markers || {})) {
    if (!cameWithSuite(marker) || !ids.has(marker.categoryId)) continue;
    if (next === markers) next = { ...markers };
    next[key] = {
      ...marker, categoryId: waitingCategoryId(marker.suiteCategory), moduleId: WAITING_MODULE_ID,
      suiteLeft: { categoryId: marker.categoryId, ...(marker.moduleId != null ? { moduleId: marker.moduleId } : {}) },
    };
  }
  return next;
}

/**
 * Format Building / Wing / Floor / Location as a concise place string.
 * Deduplicates segments so e.g. building="Numbat Hall" + location="Numbat Hall · Level 1"
 * never repeats itself.
 */
export function formatPlaceLabel({ building = null, wing = null, floor = null, location = null } = {}) {
  const parts = [];
  const seen = new Set();
  for (const raw of [building, wing, floor, location]) {
    const val = clean(raw);
    if (!val) continue;
    const norm = val.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    parts.push(val);
  }
  return parts.join(' · ');
}
