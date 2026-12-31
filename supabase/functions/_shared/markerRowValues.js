// src/services/markerRowValues.js
//
// The ONE shared builder for a Survey Marker's visible Excel-row values. Export writes these
// exact strings into the cells and fingerprints them; import recomputes the SAME strings from
// the live marker to compare against that baseline. If export and import built values even
// slightly differently, every matched row would false-flag as a "both sides changed" conflict.
// So both sides MUST go through this single module — that is the whole point of it existing.
//
// The value shape is the {changedBy, changedDate, item, entity, notes, answers} record that
// rowFingerprint.computeRowFingerprints consumes (answers keyed by checklist-item id).
//
// Pure and deterministic given its inputs. It deliberately does NOT default a missing
// changedDate to "now" — that metadata-defaulting is the caller's choice (the export path
// runs markers through ensureSurveyMarkerMetadata first, and the import path mirrors it), so
// this builder stays free of wall-clock reads and is trivially testable.

/**
 * Resolve the per-item module data block the export uses as the ENTITY fallback. Mirrors the
 * export's lookup exactly (match an item by name + itemType === categoryName, then read its
 * module-specific block). Shared so export and import resolve the fallback identically; any
 * drift here would change the `entity` value on one side only and manufacture a false conflict.
 *
 * @param {object} params
 * @param {object} [params.items]          the live items map (id → item)
 * @param {string} [params.markerName]     the marker's name (matches item.name)
 * @param {string} [params.categoryName]   resolved category name (matches item.itemType)
 * @param {string} [params.moduleDataKey]  the module's data key (e.g. from getModuleDataKey)
 * @returns {object} the module data block, or {} when there is no match
 */
export const resolveMarkerModuleData = ({
  items = {},
  markerName = '',
  categoryName = '',
  moduleDataKey = ''
} = {}) => {
  if (!moduleDataKey) return {};
  const match = Object.values(items || {}).find(
    (it) => it && it.name === markerName && it.itemType === categoryName
  );
  return (match && match[moduleDataKey]) || {};
};

// One per time zone: making one is slow, and a sheet asks thousands of times.
const dayWriters = new Map();
const dayWriterFor = (timeZone) => {
  if (!dayWriters.has(timeZone)) dayWriters.set(timeZone, new Intl.DateTimeFormat('en-US', { timeZone }));
  return dayWriters.get(timeZone);
};

/**
 * A marker's Changed Date as the day it was where the people are, "M/D/YYYY".
 * The browser goes by its own clock. The server's clock is UTC, so it is told
 * the time zone: without it, work done after 7 pm in New York was written into
 * the live sheet as the next day. A value that is only a day (no time) is that
 * day in every time zone.
 */
export const changedDay = (raw, timeZone = null) => {
  if (!raw) return '';
  const words = String(raw).trim();
  let day = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(words);
  if (day) return `${+day[2]}/${+day[3]}/${day[1]}`;
  day = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(words);
  if (day) return `${+day[1]}/${+day[2]}/${day[3]}`;
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) return '';
  return timeZone ? dayWriterFor(timeZone).format(at) : at.toLocaleDateString('en-US');
};

/** A time zone name this computer knows ("America/New_York"), else null. */
export const knownTimeZone = (name) => {
  if (typeof name !== 'string' || !name || name.length > 64) return null;
  try { return new Intl.DateTimeFormat('en-US', { timeZone: name }).resolvedOptions().timeZone; } catch { return null; }
};

/**
 * Build the visible Excel-row values for one Survey Marker. The strings produced here are the
 * literal cell contents the export writes and the import reads back.
 *
 * @param {object} params
 * @param {object} params.marker          the Survey Marker (export passes it metadata-ensured)
 * @param {Array}  [params.checklistItems] the category's checklist items ([{id, text}, ...])
 * @param {object} [params.moduleData]    the entity-fallback block from resolveMarkerModuleData
 * @param {string} [params.timeZone]      whose day Changed Date is (the server passes the sheet's)
 * @returns {{changedBy:string, changedDate:string, item:string, entity:string, notes:string,
 *           answers:Object<string,string>}}
 */
export const buildMarkerRowValues = ({ marker = {}, checklistItems = [], moduleData = {}, timeZone = null } = {}) => {

  const responses = marker?.checklistResponses || {};
  const answers = {};
  (checklistItems || []).forEach((ci) => {
    if (!ci || ci.id == null) return;
    answers[ci.id] = responses[ci.id]?.selection || '';
  });

  return {
    changedBy: marker?.changedBy || '',
    changedDate: changedDay(marker?.changedDate, timeZone),
    item: marker?.name || '',
    entity: marker?.entityName || moduleData?.entityName || '',
    notes: marker?.note?.text || '',
    answers
  };
};
