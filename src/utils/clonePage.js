import { deepClone } from './deepClone.js';
import { getAnnotationStorageKey } from './annotationStorageIdentity.js';
import { jsonEqual } from './jsonEqual.js';

/**
 * A page to edit: its own objects list, with a full copy of only the marks
 * that are about to change (`indices`). Every other mark is the same object as
 * before. A page's marks are values (historySnapshotShare.js), so nothing
 * edits one in place, and a sheet with 1,500 marks need not be copied whole on
 * each frame of a resize or on each release (KAL-1053).
 */
export function clonePage(page, indices = []) {
  if (!page || !Array.isArray(page.objects)) return deepClone(page);
  const objects = page.objects.slice();
  for (const index of indices) {
    if (objects[index]) objects[index] = deepClone(objects[index]);
  }
  return { ...page, objects };
}

const markKey = (object) => object?.data?.id ?? getAnnotationStorageKey(object);

/**
 * The page a save brings, with each mark that did not change put back as the
 * very object the page holds now. Callers that copy a whole page before they
 * edit one mark would else make every mark new, and history, the store and the
 * drawing would each go over all of them.
 */
export function keepUnchangedMarks(nextPage, currentPage) {
  const next = nextPage?.objects;
  const current = currentPage?.objects;
  if (!Array.isArray(next) || !Array.isArray(current) || next === current) return nextPage;
  const held = new Set(current);
  let byKey = null;
  let kept = null;
  next.forEach((object, index) => {
    if (!object || typeof object !== 'object' || held.has(object)) return;
    if (!byKey) byKey = new Map(current.map((entry) => [markKey(entry), entry]));
    const key = markKey(object);
    const before = key == null ? null : byKey.get(key);
    if (!before || !jsonEqual(before, object)) return;
    if (!kept) kept = next.slice();
    kept[index] = before;
  });
  return kept ? { ...nextPage, objects: kept } : nextPage;
}
