import { deepClone as cloneJson } from './deepClone.js';

export function sameJson(left, right) {
  if (left === right) return true;
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

function isPlainRecord(value) {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOwn(record, key) {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function hasField(record, key) {
  return hasOwn(record, key) && record[key] !== undefined;
}

function samePath(left, right) {
  return left.length === right.length
    && left.every((segment, index) => String(segment) === String(right[index]));
}

// Plain objects that must still travel as ONE field: a text markup's character
// range and its text-layer model describe one selection and are never merged
// key by key (a half-restored range would point at different characters).
const ATOMIC_FIELD_PATHS = [
  ['data', 'textRange'],
  ['data', 'textRangeModel'],
];

// Linked fields: when any one of a group differs, Undo/Redo writes the WHOLE
// group from the snapshot, because the values only make sense together.
//  - Text markups: the drawn box (left/top/width/height) and data.quads are
//    computed from the same selection as data.selectedText / textRange.
//  - Point-based shapes (polygon, polyline, ink path, line): a vertex edit or
//    move rewrites points/path together with left/top/size/pathOffset (and a
//    rotated one its transform), so restoring only some of them would bend or
//    shift the shape.
// Rects, ellipses, text boxes and callouts have independent geometry fields
// (a move is left/top, a resize width/height/scale) and are not grouped.
const TEXT_MARKUP_LINKED_FIELDS = [
  ['left'], ['top'], ['width'], ['height'],
  ['data', 'quads'], ['data', 'selectedText'], ['data', 'textRange'], ['data', 'textRangeModel'],
];
const POINT_GEOMETRY_LINKED_FIELDS = [
  'left', 'top', 'width', 'height', 'points', 'path', 'pathOffset',
  'x1', 'y1', 'x2', 'y2', 'scaleX', 'scaleY', 'angle', 'flipX', 'flipY',
].map((key) => [key]);
const POINT_GEOMETRY_TYPES = new Set(['polygon', 'polyline', 'path', 'line']);

/**
 * The linked field group an annotation's fields belong to, or null. The shared
 * store (annotationMarkStore.js) keeps each group as ONE stored value so two
 * people's concurrent edits can never leave half of one group and half of
 * another; Undo/Redo writes the same group whole. One definition for both.
 * Returns { name, paths } with name 'textMarkup' | 'pointGeometry'.
 */
export function getAnnotationLinkedFieldGroup(object) {
  if (!isPlainRecord(object)) return null;
  if (object.data?.type === 'text-markup' || Array.isArray(object.data?.quads)) {
    return { name: 'textMarkup', paths: TEXT_MARKUP_LINKED_FIELDS };
  }
  if (POINT_GEOMETRY_TYPES.has(String(object.type || '').toLowerCase())) {
    return { name: 'pointGeometry', paths: POINT_GEOMETRY_LINKED_FIELDS };
  }
  return null;
}

/** Paths whose plain-object value is one field (never merged key by key). */
export const ANNOTATION_ATOMIC_FIELD_PATHS = ATOMIC_FIELD_PATHS;

function linkedFieldGroupsFor(before, after) {
  const probe = isPlainRecord(after) ? after : before;
  const group = getAnnotationLinkedFieldGroup(probe);
  return group ? [group.paths] : [];
}

function readAtPath(record, path) {
  let cursor = record;
  for (const key of path) {
    if (!isPlainRecord(cursor) || !hasField(cursor, key)) return { present: false, value: undefined };
    cursor = cursor[key];
  }
  return { present: true, value: cursor };
}

function diffFieldsRecursive(before, after, prefix, changes) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    const hadBefore = hasField(before, key);
    const hasAfter = hasField(after, key);
    if (!hadBefore && !hasAfter) continue;
    const path = [...prefix, key];
    const left = hadBefore ? before[key] : undefined;
    const right = hasAfter ? after[key] : undefined;
    if (
      hadBefore && hasAfter
      && isPlainRecord(left) && isPlainRecord(right)
      && !ATOMIC_FIELD_PATHS.some((atomic) => samePath(atomic, path))
    ) {
      diffFieldsRecursive(left, right, path, changes);
      continue;
    }
    if (hadBefore === hasAfter && sameJson(left, right)) continue;
    changes.push({
      path,
      before: hadBefore ? cloneJson(left) : undefined,
      after: hasAfter ? cloneJson(right) : undefined,
      hadBefore,
      hasAfter,
    });
  }
  return changes;
}

/**
 * Field-level diff of two annotation snapshots. Returns one entry per changed
 * leaf field: { path: string[], before, after, hadBefore, hasAfter }.
 * Plain objects are walked key by key; arrays, primitives and the
 * ATOMIC_FIELD_PATHS are leaves (an ink path or a polygon's points change as
 * one unit). When any field of a linked group changed, every field of that
 * group is listed (see linkedFieldGroupsFor). Two non-object snapshots
 * compare as one whole-value entry with path [].
 */
export function diffAnnotationFields(before, after) {
  if (!isPlainRecord(before) || !isPlainRecord(after)) {
    if (sameJson(before, after)) return [];
    return [{
      path: [],
      before: before === undefined ? undefined : cloneJson(before),
      after: after === undefined ? undefined : cloneJson(after),
      hadBefore: before !== undefined,
      hasAfter: after !== undefined,
    }];
  }
  const changes = diffFieldsRecursive(before, after, [], []);
  for (const group of linkedFieldGroupsFor(before, after)) {
    const touchesGroup = changes.some((change) => (
      group.some((path) => pathsOverlap(path, change.path))
    ));
    if (!touchesGroup) continue;
    for (const path of group) {
      if (changes.some((change) => samePath(change.path, path))) continue;
      const left = readAtPath(before, path);
      const right = readAtPath(after, path);
      if (!left.present && !right.present) continue;
      changes.push({
        path: [...path],
        before: left.present ? cloneJson(left.value) : undefined,
        after: right.present ? cloneJson(right.value) : undefined,
        hadBefore: left.present,
        hasAfter: right.present,
      });
    }
  }
  return changes;
}

function pathsOverlap(left, right) {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    if (String(left[index]) !== String(right[index])) return false;
  }
  return true;
}

export function restrictFieldChanges(changes, fields) {
  if (!Array.isArray(fields)) return changes;
  const paths = fields.filter(Array.isArray);
  return changes.filter((change) => paths.some((path) => pathsOverlap(path, change.path)));
}

// A key that the merge ADDS back (it had been removed) is put where the
// snapshot has it, not at the end: string fingerprints of the object (the
// save pipeline's history hashes, sameJson) are key-order sensitive, and an
// order-only difference would otherwise read as a change later.
function orderKeysLike(record, template) {
  if (!isPlainRecord(template)) return record;
  const out = {};
  Object.keys(template).forEach((key) => {
    if (hasOwn(record, key)) out[key] = record[key];
  });
  Object.keys(record).forEach((key) => {
    if (!hasOwn(out, key)) out[key] = record[key];
  });
  return out;
}

function setFieldAtPath(node, path, value, present, template) {
  if (path.length === 0) return present ? cloneJson(value) : node;
  const [key, ...rest] = path;
  const base = isPlainRecord(node) ? node : {};
  if (rest.length === 0 && !present) {
    if (!hasOwn(base, key)) return node;
    const { [key]: _removed, ...others } = base;
    return others;
  }
  let child;
  if (rest.length === 0) {
    child = cloneJson(value);
  } else {
    const next = base[key];
    // Nothing to remove under a branch that no longer exists.
    if (!isPlainRecord(next) && !present) return node;
    child = setFieldAtPath(
      isPlainRecord(next) ? next : {},
      rest,
      value,
      present,
      isPlainRecord(template) ? template[key] : undefined,
    );
  }
  const existed = hasOwn(base, key);
  const out = { ...base, [key]: child };
  return existed ? out : orderKeysLike(out, template);
}

/**
 * Write the fields an update changed (before -> after, optionally limited to
 * `fields`) onto `current`, leaving every other field of `current` as it is.
 * With no concurrent change (`current` equals `before`) the result equals
 * `after` (key order included), so single-user Undo/Redo is unchanged.
 */
export function mergeAnnotationUpdateOntoCurrent(current, before, after, fields = null) {
  const changes = restrictFieldChanges(diffAnnotationFields(before, after), fields);
  return changes.reduce(
    (object, change) => setFieldAtPath(object, change.path, change.after, change.hasAfter, after),
    current,
  );
}
