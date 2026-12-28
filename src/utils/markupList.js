// The Markups list (Nightly flag 'markup-list', Drawboard Projects + PDF Pro
// trial audit 2026-11-09): every mark in the document in one list, grouped
// by kind, with who made it, a search, kind / person / layer filters,
// "measurements only", measurement totals and a CSV copy (with each
// measurement's quantity and unit). Drawboard has this; Survey only had
// History (changes, not marks).
//
// Pure part: the page lists in, rows out.
import { MARK_KIND_KEYS, markKindOf, markKindTitle, markKindTitles } from './markKind.js';
import { getAnnotationAuthorId } from '../lib/collab/permissionScope.js';
import { DEVICE_ACTOR_ID } from '../services/deviceFiles.js';
import { normalizeLayerState, resolveLayerId } from './layers.js';
import { isAnnotationVisibleInSurveyMode } from './annotationVisibilityRules.js';
import {
  MEASURE_UNITS,
  buildMeasureLabel,
  getMeasureKind,
  isValidMeasureScale,
  pageScaleFromObjects,
} from './measure/measureScale.js';
import { markSubjectOf } from './markSubject.js';
import { markNoteOf } from './markNote.js';

// Page furniture the list leaves out: Spaces' regions, form fields, Survey
// Markers (they have their own panel), and helper objects.
const SKIP_KINDS = new Set(['space', 'region', 'formField', 'surveyMarker']);

// Kinds the list shows, in this order, with their words: [key, one, many].
export const MARKUP_KINDS = Object.freeze(MARK_KIND_KEYS
  .filter((key) => !SKIP_KINDS.has(key))
  .map((key) => [key, markKindTitle(key), markKindTitles(key)]));
const KIND_ORDER = Object.fromEntries(MARKUP_KINDS.map(([key], i) => [key, i]));

function textOf(obj) {
  const data = obj?.data || {};
  if (getMeasureKind(obj)) {
    try {
      const label = buildMeasureLabel(obj, data.measure?.scale || null);
      // A caption's lines read on one row; with every line switched off the
      // row still shows the reading.
      if (label?.text) return String(label.text).replace(/\s*\n\s*/g, ' · ');
      if (label?.reading) return String(label.reading);
    } catch { /* a broken measure still lists, without its reading */ }
  }
  const raw = typeof obj?.text === 'string' ? obj.text
    : typeof data.text === 'string' ? data.text
      : typeof data.calloutText === 'string' ? data.calloutText
        : typeof data.label === 'string' ? data.label
          // A callout is a group: its words ride on the box child and the
          // callout record it was drawn from.
          : typeof data.legacyCallout?.text === 'string' ? data.legacyCallout.text
            : (calloutBoxOf(obj)?.text ?? '');
  return String(raw).replace(/\s+/g, ' ').trim();
}

function calloutBoxOf(obj) {
  if (obj?.data?.type !== 'callout' || !Array.isArray(obj?.objects)) return null;
  return obj.objects.find((child) => child?.data?.calloutPart === 'textBox') || null;
}

// "rgba(255, 0, 0, 1)" reads as "#FF0000" (with an alpha pair when see-through),
// the way every other colour in the list and the CSV is written.
function plainColour(value) {
  if (typeof value !== 'string') return value;
  const m = value.trim().match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
  if (!m) return value;
  const hex = (n) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, '0').toUpperCase();
  let alpha = m[4] == null ? 1 : (m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]));
  if (!Number.isFinite(alpha)) alpha = 1;
  const base = `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`;
  return alpha >= 1 ? base : `${base}${hex(alpha * 255)}`;
}

function colorOf(obj) {
  // A counter's colour is its disc (its ring is white).
  const counter = obj?.data?.type === 'counter' && typeof obj?.fill === 'string' && obj.fill !== 'transparent';
  // A callout's colour is its border (the group itself has none).
  const callout = obj?.data?.type === 'callout'
    ? (obj.data.legacyCallout?.style?.borderColor || obj.data.legacyCallout?.style?.lineColor || calloutBoxOf(obj)?.stroke || null)
    : null;
  const c = callout || (counter ? obj.fill : (obj?.stroke && obj.stroke !== 'transparent' ? obj.stroke : obj?.fill));
  return typeof c === 'string' && c !== 'transparent' && c !== '' ? plainColour(c) : null;
}

// One shape for Created: an ISO time, whether the mark kept a time string or
// a raw epoch number (counters stamp Date.now()).
export function markCreatedAt(obj) {
  return createdAtOf(obj);
}

function createdAtOf(obj) {
  const legacy = obj?.data?.legacyCallout;
  const raw = obj?.meta?.createdAt || obj?.data?.createdAt || legacy?.meta?.createdAt || legacy?.createdAt
    || obj?.data?.measure?.createdAt || obj?.createdAt || null;
  if (raw == null || raw === '') return null;
  const asNumber = typeof raw === 'number' ? raw : (/^\d{10,13}$/.test(String(raw)) ? Number(raw) : null);
  if (asNumber != null) {
    const ms = asNumber < 1e12 ? asNumber * 1000 : asNumber;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return String(raw);
}

const MEASURE_NAMES = {
  length: 'Length',
  perimeter: 'Perimeter',
  polylength: 'Polylength',
  area: 'Area',
  wallArea: 'Wall area',
  volume: 'Volume',
  angle: 'Angle',
};
// What a quantity measures, so totals only add like with like.
const DIMENSION = { length: 'length', perimeter: 'length', polylength: 'length', area: 'area', wallArea: 'area', volume: 'volume', angle: 'angle' };
const PT_PER_INCH = 72;

/**
 * A measurement's real quantity: { kind, name, text, quantity, unit,
 * dimension, scaled }. Without a page scale the quantity is in paper inches,
 * as the label says.
 */
export function measureQuantity(object, pageScale = null) {
  const kind = getMeasureKind(object);
  if (!kind) return null;
  const own = object?.data?.measure?.scale;
  const scale = isValidMeasureScale(own) ? own : (isValidMeasureScale(pageScale) ? pageScale : null);
  let label = null;
  try { label = buildMeasureLabel(object, scale); } catch { label = null; }
  if (!label || !Number.isFinite(label.value)) return null;
  const dimension = DIMENSION[kind];
  const per = scale ? scale.ptPerUnit : PT_PER_INCH;
  const units = MEASURE_UNITS[scale ? scale.unit : 'in'] || MEASURE_UNITS.in;
  // wallArea's value is perimeter x depth (depth already real); volume's is
  // area x depth.
  let quantity;
  // An angle is degrees whatever the page scale.
  if (kind === 'angle') quantity = label.value;
  else if (kind === 'wallArea') quantity = label.value / per;
  else if (kind === 'volume' || kind === 'area') quantity = label.value / (per * per);
  else quantity = label.value / per;
  const unit = { length: units.label, area: units.area, volume: units.volume, angle: 'degrees' }[dimension];
  const calibration = object?.data?.measure?.calibration === true;
  return {
    kind,
    name: calibration ? 'Calibration' : MEASURE_NAMES[kind],
    text: String(label.reading || label.text || ''),
    quantity: Math.round(quantity * 1000) / 1000,
    unit,
    dimension,
    scaled: kind === 'angle' || Boolean(scale),
    // The line the page was calibrated with sets the scale; it is not part
    // of the takeoff, so totals leave it out.
    calibration,
  };
}

function idOf(obj, pageNumber, index) {
  const id = obj?.id ?? obj?.data?.id ?? obj?.meta?.id;
  return id != null ? String(id) : `p${pageNumber}-i${index}`;
}

/**
 * Every listable mark: { id, pageNumber, index, kind, kindLabel, subject, note, text,
 * color, authorId, createdAt, calloutId, measure, layerId, layerName }.
 * Pages in order, marks in stacking order. `byPage` = { [page]: { objects } };
 * `layerState` (Layers beta) names each mark's layer.
 */
// surveyView ({ showSurveyPanel, selectedModuleId }): list only the marks the
// page draws in this mode, by the page's own rule. A mark drawn in Survey
// mode belongs to its module and is not drawn outside it, so it is not
// listed there either (#2313: the list showed a Cloud the page didn't draw).
// Left out, every mark is listed.
// viewerId: whose list this is, for a mark drawn with no account (markAuthorId).
export function buildMarkupRows(byPage, { layerState = null, surveyView = null, viewerId = null } = {}) {
  const layers = normalizeLayerState(layerState);
  const layerNames = new Map(layers.layers.map((layer) => [layer.id, layer.name]));
  const rows = [];
  const pages = Object.keys(byPage || {})
    .map(Number)
    .filter((n) => Number.isFinite(n) && n >= 1)
    .sort((a, b) => a - b);
  for (const pageNumber of pages) {
    const objects = (byPage[pageNumber] || byPage[String(pageNumber)])?.objects;
    if (!Array.isArray(objects)) continue;
    const pageScale = pageScaleFromObjects(objects);
    objects.forEach((obj, index) => {
      if (!obj || obj.visible === false || obj?.data?.helper) return;
      if (surveyView && !isAnnotationVisibleInSurveyMode({
        moduleId: obj.moduleId,
        regionId: obj.regionId,
        showSurveyPanel: Boolean(surveyView.showSurveyPanel),
        selectedModuleId: surveyView.selectedModuleId ?? null,
        annotation: obj,
      })) return;
      // Imported navigation links use text-markup geometry, but have no visible mark.
      const pdfSubtype = obj.pdfAnnotationType || obj.data?.pdfAnnotationType;
      if (pdfSubtype === 'Link' || (obj.isPdfImported && obj.data?.markupType === 'link')) return;
      const kind = markKindOf(obj);
      if (SKIP_KINDS.has(kind)) return;
      const layerId = layerState ? resolveLayerId(obj, layers) : null;
      rows.push({
        id: idOf(obj, pageNumber, index),
        pageNumber,
        index,
        kind,
        kindLabel: markKindTitle(kind),
        // The mark's own subject (Nightly 'mark-subject'), or null.
        subject: markSubjectOf(obj),
        // The mark's note (Nightly 'mark-note'), or null.
        note: markNoteOf(obj),
        text: textOf(obj),
        color: colorOf(obj),
        // A callout's projected group keeps its creator inside the callout
        // record it carries (data.legacyCallout.meta), not on the group.
        // A mark brought in from a PDF has no member id, only the name the
        // PDF gave (/T): it lists under that name.
        authorId: markAuthorId(obj, viewerId)
          || (pdfAuthorNameOf(obj) ? `${PDF_AUTHOR_PREFIX}${pdfAuthorNameOf(obj)}` : null),
        // The name the PDF gave, for a member id this document doesn't know.
        pdfAuthorName: pdfAuthorNameOf(obj),
        createdAt: createdAtOf(obj),
        calloutId: obj?.data?.type === 'callout' && obj?.data?.id != null ? String(obj.data.id) : null,
        measure: kind === 'measure' ? measureQuantity(obj, pageScale) : null,
        layerId,
        layerName: layerId ? (layerNames.get(layerId) || '') : '',
      });
    });
  }
  return rows;
}

/**
 * How many Survey Markers sit on the pages. They are not Annotations, so the
 * list leaves them out; the empty list says where they are instead of
 * claiming the page has nothing on it (tester report Survey #1613).
 */
export function countSurveyMarkers(byPage) {
  let count = 0;
  for (const key of Object.keys(byPage || {})) {
    const objects = byPage[key]?.objects;
    if (!Array.isArray(objects)) continue;
    for (const obj of objects) {
      if (obj && obj.visible !== false && !obj?.data?.helper && markKindOf(obj) === 'surveyMarker') count += 1;
    }
  }
  return count;
}

const PDF_AUTHOR_PREFIX = 'pdf-author:';

/**
 * Who made a mark: its own author, or the one a callout keeps in its record.
 * On a file kept on this device (no account) a mark with no author was drawn
 * here before every tool wrote one down, so it is this device's, unless it
 * came in with the PDF.
 */
export function markAuthorId(obj, viewerId = null) {
  const own = getAnnotationAuthorId(obj) || getAnnotationAuthorId(obj?.data?.legacyCallout);
  if (own) return own;
  const imported = obj?.isPdfImported || obj?.data?.isPdfImported || obj?.pdfAnnotationId || obj?.data?.pdfAnnotationId || obj?.data?.authorName;
  return obj && viewerId === DEVICE_ACTOR_ID && !imported ? DEVICE_ACTOR_ID : null;
}

/** The name a mark's PDF gave for its maker (/T), or null. */
export function pdfAuthorNameOf(obj) {
  const name = obj?.data?.authorName || obj?.data?.legacyCallout?.authorName;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

/**
 * Who made a mark, in words: "You", a member's name, the name its PDF gave
 * (`pdfName`: a mark exported from another document keeps its maker's id,
 * which means nothing here), or "Someone".
 */
export function authorLabel(authorId, { viewerId = null, peopleById = null, pdfName = null } = {}) {
  if (!authorId) return 'Unknown';
  if (String(authorId).startsWith(PDF_AUTHOR_PREFIX)) return String(authorId).slice(PDF_AUTHOR_PREFIX.length);
  // A mark made with no account was made by whoever is on this device.
  if (String(authorId) === DEVICE_ACTOR_ID) return 'You';
  if (viewerId && String(authorId) === String(viewerId)) return 'You';
  const person = peopleById?.get?.(String(authorId)) || peopleById?.[String(authorId)];
  if (person) return person.name || (person.email ? String(person.email).split('@')[0] : 'Someone');
  return pdfName || 'Someone';
}

/**
 * Rows that match the search words (kind, text, measurement, layer, page
 * "p3" / "page 3", author) and the picked kinds / authors / layers, and only
 * measurements when `measuresOnly`. Empty filters keep everything.
 */
export function filterMarkupRows(rows, {
  query = '', kinds = null, authors = null, layers = null, measuresOnly = false, labelFor = null,
} = {}) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  return (rows || []).filter((row) => {
    if (kinds && kinds.size > 0 && !kinds.has(row.kind)) return false;
    if (authors && authors.size > 0 && !authors.has(row.authorId || '')) return false;
    if (layers && layers.size > 0 && !layers.has(row.layerId || '')) return false;
    if (measuresOnly && !row.measure) return false;
    if (!words.length) return true;
    const hay = [
      row.kindLabel,
      row.subject,
      row.note,
      row.text,
      row.measure?.name,
      row.measure?.text,
      row.measure?.unit,
      row.layerName,
      `p${row.pageNumber}`,
      `page ${row.pageNumber}`,
      labelFor ? labelFor(row.authorId) : '',
    ].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Rows grouped by kind, in MARKUP_KINDS order: [{ kind, label, rows }]. */
/** The ways the list can be grouped (Nightly 'markup-group-by'): Drawboard groups by page. */
export const MARKUP_GROUPINGS = Object.freeze([
  { value: 'kind', label: 'Kind' },
  { value: 'page', label: 'Page' },
  { value: 'author', label: 'Person' },
]);

/**
 * The rows in groups: [{ kind, label, rows }], `kind` being the group's key.
 * By kind (the default) in kind order; by page ("Page 3") in page order; by
 * author (`labelFor(authorId)`, "Someone" without one) by name.
 */
export function groupMarkupRows(rows, { by = 'kind', labelFor = null } = {}) {
  const keyOf = by === 'page'
    ? (row) => `page:${row.pageNumber}`
    : by === 'author'
      ? (row) => `author:${row.authorId || ''}`
      : (row) => row.kind;
  const groups = new Map();
  for (const row of rows || []) {
    const key = keyOf(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const entries = [...groups.entries()];
  if (by === 'page') {
    return entries
      .sort((a, b) => Number(a[1][0].pageNumber) - Number(b[1][0].pageNumber))
      .map(([kind, list]) => ({ kind, label: `Page ${list[0].pageNumber}`, rows: list }));
  }
  if (by === 'author') {
    const name = (id) => (typeof labelFor === 'function' ? labelFor(id || null) : null) || 'Someone';
    return entries
      .map(([kind, list]) => ({ kind, label: name(list[0].authorId), rows: list }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }
  return entries
    .sort((a, b) => (KIND_ORDER[a[0]] ?? 99) - (KIND_ORDER[b[0]] ?? 99))
    .map(([kind, list]) => {
      const entry = MARKUP_KINDS.find(([key]) => key === kind);
      return { kind, label: entry ? entry[2] : 'Other marks', rows: list };
    });
}

/**
 * Totals of the measurements in `rows`, like with like (same kind, same
 * unit): [{ kind, name, unit, quantity, count }], in measure order. Angles
 * are left out: corners added together say nothing about the takeoff.
 */
export function markupTotals(rows) {
  const totals = new Map();
  for (const row of rows || []) {
    const m = row.measure;
    if (!m || m.calibration || m.dimension === 'angle') continue;
    const key = `${m.kind}|${m.unit}`;
    const item = totals.get(key) || { kind: m.kind, name: m.name, unit: m.unit, quantity: 0, count: 0 };
    item.quantity += m.quantity;
    item.count += 1;
    totals.set(key, item);
  }
  const order = Object.keys(MEASURE_NAMES);
  return [...totals.values()]
    .map((t) => ({ ...t, quantity: Math.round(t.quantity * 100) / 100 }))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.unit.localeCompare(b.unit));
}

function csvCell(value) {
  const text = value == null ? '' : String(value);
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * The rows as CSV text (header + one line per mark). A measurement's
 * Quantity is a plain number in its Unit, so a spreadsheet can add it up.
 */
export function markupRowsToCsv(rows, { labelFor = null, subjects = false, notes = false } = {}) {
  // Nightly 'mark-subject' adds Drawboard's Subject column: the mark's own
  // subject, else its kind. Nightly 'mark-note' adds a Note column.
  const head = ['Page', 'Kind', ...(subjects ? ['Subject'] : []), 'Text', ...(notes ? ['Note'] : []), 'Color', 'Author', 'Created', 'Quantity', 'Unit', 'Layer'];
  const lines = [head.join(',')];
  for (const row of rows || []) {
    lines.push([
      row.pageNumber,
      // The calibration line sets the scale; it is not takeoff, so it is
      // named for what it is and leaves Quantity empty, and a column sum
      // matches the panel total (round 3 audit, r3b #7).
      row.measure?.calibration ? 'Calibration' : row.kindLabel,
      ...(subjects ? [row.subject || row.kindLabel] : []),
      row.text,
      ...(notes ? [row.note || ''] : []),
      row.color || '',
      labelFor ? labelFor(row.authorId) : (row.authorId || ''),
      row.createdAt || '',
      row.measure && !row.measure.calibration ? row.measure.quantity : '',
      row.measure && !row.measure.calibration ? (row.measure.unit || '') : '',
      row.layerName || '',
    ].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
