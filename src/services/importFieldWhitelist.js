// src/services/importFieldWhitelist.js
import { freezeSuiteFields, stripSuiteFields } from '../survey/suiteMarkerFields.js';
//
// Stage 0 attribute-only import boundary. Excel is an asynchronous attribute
// mirror: an import may edit answers / name / note / entity and may PROPOSE a
// new (unplaced) row, but it can NEVER place a marker, move one, or otherwise
// write geometry. Geometry = `pageNumber` + `bounds`; those are owned solely by
// the app/PDF. These helpers enforce that boundary at the marker-write points in
// the import paths so a malformed or hostile workbook can't inject or alter
// placement, and a future edit can't silently regress the invariant.

// The only marker fields an Excel import is allowed to author/update.
export const IMPORTABLE_MARKER_FIELDS = Object.freeze([
  'name',
  'entityId',
  'entityName',
  'entityColor',
  'note',
  'checklistResponses',
  'excelRowIndex',
  'changedBy',
  'changedDate',
]);

// Geometry / placement fields an import must never write.
export const GEOMETRY_FIELDS = Object.freeze(['pageNumber', 'bounds']);

// Kal Voe suite fields (KAL-588): the shared id, library links and place.
// Excel can never write them; an import keeps the marker's own.
export { SUITE_MARKER_FIELDS } from '../survey/suiteMarkerFields.js';

/**
 * Force a marker to be unplaced (no geometry). Used when an import CREATES a new
 * proposed marker — it always lands in the Survey panel as an unplaced item with
 * the orange locate button, never pre-placed on a page.
 *
 * @param {object} marker  the constructed new marker
 * @returns {object}  the same marker with geometry forced null
 */
export function forceUnplacedImportedMarker(marker) {
  // A row made from a workbook brings no shared id or place from the sheet.
  return { ...stripSuiteFields(marker), pageNumber: null, bounds: null };
}

/**
 * The copy of a marker an import may write to. The save compares a marker with the
 * very object the screen last showed, so an import that writes its answers or note
 * into that object leaves nothing to save: they show, then are gone on reopen.
 *
 * @param {object} marker  the marker on the screen
 * @returns {object}  a copy whose answers and note can be changed safely
 */
export function copyMarkerForImport(marker) {
  const copy = { ...marker, checklistResponses: { ...(marker.checklistResponses || {}) } };
  if (marker.note && typeof marker.note === 'object') copy.note = { ...marker.note };
  return copy;
}

/**
 * Preserve an existing marker's geometry across an import update, no matter what
 * the import wrote. `updated` is the import's candidate marker; `original` is the
 * marker as it existed before the import. Placement always comes from `original`.
 *
 * @param {object} updated   the import's candidate (attributes may have changed)
 * @param {object} original  the pre-import marker (source of truth for geometry)
 * @returns {object}  `updated` with original geometry restored
 */
export function freezeGeometryFromOriginal(updated, original) {
  // The suite fields (shared id, library links, place) are frozen the same way.
  const safe = original ? freezeSuiteFields(updated, original) : stripSuiteFields(updated);
  for (const field of GEOMETRY_FIELDS) {
    safe[field] = original ? original[field] ?? null : null;
  }
  return safe;
}

/**
 * Return only the importable (attribute) fields from a candidate patch — drops
 * geometry and any non-whitelisted key. Useful for asserting/normalising an
 * inbound attribute patch.
 *
 * @param {object} candidate
 * @returns {object}  a patch containing only importable fields present in candidate
 */
export function pickImportableFields(candidate) {
  const out = {};
  if (!candidate || typeof candidate !== 'object') return out;
  for (const field of IMPORTABLE_MARKER_FIELDS) {
    if (field in candidate) out[field] = candidate[field];
  }
  return out;
}
