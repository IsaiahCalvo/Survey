// Pinned tools (Survey Nightly, beta flag 'pinned-tools'; owner 2026-10-22).
//
// A dock of favourite tools, each pin a tool WITH its own settings: three pens
// in three colours and widths are three pins. Drawboard PDF's "Favorites
// toolbar" is the model (its free plan stops at 7; Survey has no limit), and
// walkthu's favourite-tools dock is the starting point for the dock itself:
// it docks on the left, right or bottom of the page area and is dragged
// between them by its grip.
//
// This file is the pure part: which tools can be pinned, what a pin holds, the
// saved list (one per browser, not per document) and the dock's placement
// maths. components/PinnedToolsDock.jsx draws it and arms pins.

import { MORE_PIN_KINDS } from './morePinKinds.js';
import { SEED_MARKER_KINDS, isSurveyPinKind, sanitizeSurveyRef, surveyPinDescription, surveyPinKind } from './surveyPins.js';

export const PINNED_TOOLS_STORAGE_KEY = 'survey:pinned-tools.v1';

// The tools a pin can hold, in tool-bar order. `id` is the pin's own kind;
// `tool` is the tool it arms. Cloud is the Shapes row's Cloud button:
// Rectangle with the Cloud line style.
export const PINNABLE_TOOLS = Object.freeze([
  { id: 'pen', tool: 'pen', label: 'Pen', iconName: 'pen', group: 'Draw' },
  { id: 'highlighter', tool: 'highlighter', label: 'Highlighter', iconName: 'highlighter', group: 'Draw' },
  { id: 'eraser', tool: 'eraser', label: 'Eraser', iconName: 'eraser', group: 'Draw' },
  { id: 'rect', tool: 'rect', label: 'Rectangle', iconName: 'rect', group: 'Shapes' },
  { id: 'ellipse', tool: 'ellipse', label: 'Ellipse', iconName: 'ellipse', group: 'Shapes' },
  { id: 'polygon', tool: 'polygon', label: 'Polygon', iconName: 'polygon', group: 'Shapes' },
  { id: 'cloud', tool: 'rect', label: 'Cloud', iconName: 'shapeCloud', group: 'Shapes', lineStyle: 'cloud' },
  { id: 'polyline', tool: 'polyline', label: 'Polyline', iconName: 'polyline', group: 'Shapes' },
  { id: 'line', tool: 'line', label: 'Line', iconName: 'line', group: 'Shapes' },
  { id: 'arrow', tool: 'arrow', label: 'Arrow', iconName: 'arrow', group: 'Shapes' },
  { id: 'counter', tool: 'counter', label: 'Counter', iconName: 'counter', group: 'Shapes' },
  { id: 'text', tool: 'text', label: 'Text box', iconName: 'textBox', group: 'Text' },
  { id: 'callout', tool: 'callout', label: 'Callout', iconName: 'callout', group: 'Text' },
].map((entry) => Object.freeze(entry)));

// Action tools that can be found in "Find a tool" and pinned to the dock when
// their Nightly flag is on (#1663). Kept separate from PINNABLE_TOOLS because
// they run an action rather than carrying stroke/width settings.
export const INSERT_IMAGE_PIN_KIND = Object.freeze({
  id: 'image',
  tool: 'image',
  label: 'Insert image',
  iconName: 'image',
  group: 'Insert',
  action: 'insert-image',
});

// The kinds in use. Walkthru runs this same dock with its own tool names and
// its Node, and hands them in through setPinKinds; Survey keeps the list above.
let offeredKinds = PINNABLE_TOOLS;
let moreKinds = MORE_PIN_KINDS;
let kindById = new Map([...MORE_PIN_KINDS, ...PINNABLE_TOOLS].map((entry) => [entry.id, entry]));

/**
 * Put another app's tools in the dock. `offered` is what "Pin a tool" lists,
 * in order; `kept` are kinds that saved pins still hold but nobody can add.
 * An entry is a PINNABLE_TOOLS entry, plus, for a tool with no line or fill:
 * `plain: true`, and with it any of `cleanRef(raw)` (what the pin names, or
 * null for a bad one), `currentRef(api)`, `describe(pin)`, `color(pin)`,
 * `onArm(pin, api)`, `isArmed(pin, api)` and `words` for the search.
 */
export function setPinKinds(offered = PINNABLE_TOOLS, kept = []) {
  offeredKinds = offered;
  moreKinds = offered === PINNABLE_TOOLS ? MORE_PIN_KINDS : [];
  kindById = new Map([...moreKinds, ...kept, ...offered].map((entry) => [entry.id, entry]));
}

// Other words people type for a tool in the "Pin a tool" search.
const PIN_KIND_WORDS = Object.freeze({
  pen: 'ink draw freehand pencil marker sketch',
  highlighter: 'highlight marker',
  eraser: 'erase rubber delete',
  rect: 'square box rectangle',
  ellipse: 'circle oval round',
  polygon: 'shape area outline',
  cloud: 'revision cloud bubble',
  polyline: 'path lines run',
  line: 'straight dimension',
  arrow: 'pointer leader',
  counter: 'count number tally',
  text: 'type note words label',
  callout: 'note leader label comment',
  image: 'image insert picture photo paste',
});

/** The pinnable tools whose name, group or other words hold every typed word. */
export function matchPinKinds(query, { includeImage = false, more = null } = {}) {
  const extra = more ? moreKinds.filter(more) : [];
  const image = includeImage ? [INSERT_IMAGE_PIN_KIND] : [];
  const pool = extra.length || image.length ? [...offeredKinds, ...image, ...extra] : offeredKinds;
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return pool;
  const found = pool.filter((kind) => {
    const hay = `${kind.label} ${kind.group} ${kind.words || PIN_KIND_WORDS[kind.id] || ''}`.toLowerCase();
    return words.every((word) => hay.includes(word));
  });
  // Enter pins the first one, so a tool with that name leads: "line" is Line,
  // not Polygon for its "outline".
  const named = (kind) => kind.label.toLowerCase().startsWith(words.join(' '));
  return [...found.filter(named), ...found.filter((kind) => !named(kind))];
}

// One rule for every pin (owner 2026-10-27, "they all follow the same
// rules"): a pin keeps what the settings row shows for its tool - the colour
// dot, the size box and the Style picker - and shows the colour as its glyph
// and the size in its corner. Which of those a tool has, by
// the pin's kind:
// Tools whose line style (solid / dashed / dotted / cloud) is part of the pin.
const LINE_STYLE_TOOLS = new Set(['rect', 'ellipse', 'polygon', 'polyline', 'line', 'arrow', 'callout', 'text']);
const LINE_STYLES = new Set(['solid', 'dashed', 'dotted', 'longDash', 'dashDot', 'cloud']);
const CLOUD_LINE_TOOLS = new Set(['ellipse', 'polygon', 'callout', 'text']);
// Tools with a fill as well as a line.
const FILL_TOOLS = new Set(['rect', 'ellipse', 'polygon', 'cloud', 'callout', 'counter']);
// Tools with a size and no colour: the eraser.
const SIZE_ONLY_TOOLS = new Set(['eraser']);

// Survey pins (surveyPins.js) and action pins are kinds too, so the dock draws and names them.
export const pinKind = (id) => kindById.get(id) || (id === INSERT_IMAGE_PIN_KIND.id ? INSERT_IMAGE_PIN_KIND : null) || surveyPinKind(id);

/** The pin kind for an armed tool and line style ('rect' + cloud = Cloud). */
export function pinKindForTool(tool, lineStyle) {
  const kinds = offeredKinds.filter((kind) => kind.tool === tool);
  return kinds.find((kind) => kind.lineStyle && kind.lineStyle === lineStyle)
    || kinds.find((kind) => !kind.lineStyle)
    || null;
}

const HEX = /^#[0-9a-f]{6}$/i;
const SHORT_HEX = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const cleanColor = (value) => {
  if (typeof value !== 'string') return undefined;
  const text = value.trim().toLowerCase();
  if (HEX.test(text)) return text;
  const short = SHORT_HEX.exec(text);
  return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : undefined;
};
const cleanNumber = (value, min, max) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
};

// The rest of a tool's settings (pen type, heads, text style...), as the app
// names them: plain values under short names, one level of grouping. The app
// that wrote them checks each value again before it uses it.
const MORE_KEY = /^[a-z][A-Za-z]{0,31}$/;
function cleanMore(raw, grouped = false) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const more = {};
  for (const key of Object.keys(raw).filter((name) => MORE_KEY.test(name)).sort().slice(0, 32)) {
    const value = raw[key];
    if (typeof value === 'string') more[key] = value.slice(0, 80);
    else if (typeof value === 'boolean' || value === null || Number.isFinite(value)) more[key] = value;
    else if (!grouped) {
      const group = cleanMore(value, true);
      if (group) more[key] = group;
    }
  }
  return Object.keys(more).length ? more : undefined;
}
// Keys are in one order, so equal settings read the same.
const sameMore = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * A pin's settings from a tool's remembered settings (PDFViewer's
 * readToolStyle). Only the fields that kind of tool really uses are kept.
 */
export function pinStyleFor(kindId, raw = {}) {
  const kind = pinKind(kindId);
  if (!kind || kind.survey || kind.action || kind.plain) return {};
  const style = {};
  const more = cleanMore(raw.more);
  if (more) style.more = more;
  if (SIZE_ONLY_TOOLS.has(kind.id)) {
    const size = cleanNumber(raw.strokeWidth, 1, 100);
    if (size !== undefined) style.strokeWidth = Math.round(size);
    return style;
  }
  const strokeColor = cleanColor(raw.strokeColor);
  if (strokeColor) style.strokeColor = strokeColor;
  const strokeOpacity = cleanNumber(raw.strokeOpacity, 0, 100);
  if (strokeOpacity !== undefined) style.strokeOpacity = strokeOpacity;
  const strokeWidth = cleanNumber(raw.strokeWidth, 0.1, 200);
  if (strokeWidth !== undefined) style.strokeWidth = strokeWidth;
  if (FILL_TOOLS.has(kind.id)) {
    const fillColor = cleanColor(raw.fillColor);
    if (fillColor) style.fillColor = fillColor;
    const fillOpacity = cleanNumber(raw.fillOpacity, 0, 100);
    if (fillOpacity !== undefined) style.fillOpacity = fillOpacity;
  }
  if (kind.lineStyle) style.lineStyle = kind.lineStyle;
  else if (LINE_STYLE_TOOLS.has(kind.id)) {
    // A clouded rectangle is the Cloud pin, and a line or arrow is never
    // clouded, so those fall back to solid.
    const cloudOk = CLOUD_LINE_TOOLS.has(kind.id);
    style.lineStyle = LINE_STYLES.has(raw.lineStyle) && (raw.lineStyle !== 'cloud' || cloudOk)
      ? raw.lineStyle
      : 'solid';
  }
  return style;
}

const STYLE_FIELDS = ['strokeColor', 'strokeOpacity', 'strokeWidth', 'fillColor', 'fillOpacity', 'lineStyle'];

/** Whether `style` holds every setting `pinStyle` sets (it may hold more). */
export function pinStyleCovers(style = {}, pinStyle = {}) {
  return STYLE_FIELDS.every((field) => pinStyle[field] === undefined || style[field] === pinStyle[field])
    && Object.entries(pinStyle.more || {}).every(([key, value]) => sameMore(style.more?.[key], value));
}

/** Whether two pin styles hold the same settings. */
export function pinStylesEqual(a = {}, b = {}) {
  return STYLE_FIELDS.every((field) => (a[field] ?? null) === (b[field] ?? null)) && sameMore(a.more, b.more);
}

/** The group tabs of "Pin a tool", in tool-bar order; anything else follows. */
const PIN_GROUPS = ['Draw', 'Shapes', 'Text', 'Insert', 'Measure'];
export function pinGroupsOf(kinds) {
  const groups = [...new Set(kinds.map((kind) => kind.group))];
  const place = (group) => (PIN_GROUPS.indexOf(group) + 1) || PIN_GROUPS.length + 1;
  return groups.sort((a, b) => place(a) - place(b));
}

/** Whether a pin has settings of its own to open (a Survey Marker or an image has none). */
export const pinHasSettings = (pin) => Object.keys(pin?.style || {}).length > 0;

/** The colour a pin's glyph is drawn in: a counter shows its fill. */
export function pinFaceColor(pin) {
  if (isSurveyPinKind(pin?.kind)) return pin.ref?.color || null;
  if (!pin?.style) return null;
  if (pinKind(pin.kind)?.plain) return pinKind(pin.kind).color?.(pin) || null;
  return pin.kind === 'counter'
    ? (pin.style.fillColor || pin.style.strokeColor || null)
    : (pin.style.strokeColor || null);
}

/** The small number in the pin's corner (its width), as Drawboard shows it. */
export function pinBadge(pin) {
  const width = pin?.style?.strokeWidth;
  if (!Number.isFinite(width)) return '';
  return Number(width.toFixed(2)).toString().replace(/^0(?=\.)/, '');
}

/** Plain words for a pin, in the settings row's units: "Pen, red, 3 pt". */
export function pinDescription(pin) {
  const kind = pinKind(pin?.kind);
  if (!kind) return '';
  if (kind.survey) return surveyPinDescription(pin);
  if (kind.plain) return kind.describe?.(pin) || kind.label;
  const parts = [kind.label];
  const color = pinFaceColor(pin);
  if (color) parts.push(colorName(color));
  const badge = pinBadge(pin);
  if (badge) parts.push(`${badge} pt`);
  const lineStyle = pin.style?.lineStyle;
  if (lineStyle && lineStyle !== 'solid' && !kind.lineStyle) parts.push(lineStyle);
  return parts.join(', ');
}

const NAMED_COLORS = {
  '#ff0000': 'red', '#0000ff': 'blue', '#000000': 'black', '#ffffff': 'white',
  '#ffff00': 'yellow', '#00ff00': 'green', '#008000': 'green', '#ef4444': 'red',
  '#c42747': 'crimson', '#1e293b': 'dark slate', '#ffa500': 'orange', '#800080': 'purple',
};
export function colorName(hex) {
  const key = String(hex || '').toLowerCase();
  return NAMED_COLORS[key] || key;
}

/** 0 (black) .. 1 (white): WCAG relative luminance of a #rrggbb colour. */
export function colorLuminance(hex) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  if (!match) return 0.5;
  const [r, g, b] = match.slice(1).map((part) => {
    const c = parseInt(part, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

let idCounter = 0;
function newPinId() {
  try {
    if (globalThis.crypto?.randomUUID) return `pin-${globalThis.crypto.randomUUID()}`;
  } catch { /* fall through */ }
  idCounter += 1;
  return `pin-${Date.now().toString(36)}-${idCounter}`;
}

export function makePin(kindId, rawStyle, id = newPinId(), rawRef = null) {
  if (!pinKind(kindId)) return null;
  const pin = { id, kind: kindId, style: pinStyleFor(kindId, rawStyle) };
  if (pinKind(kindId).cleanRef) {
    pin.ref = pinKind(kindId).cleanRef(rawRef);
    return pin.ref ? pin : null;
  }
  if (isSurveyPinKind(kindId) && !surveyPinKind(kindId).drawMode) {
    const ref = sanitizeSurveyRef(kindId, rawRef);
    if (!ref) return null;
    pin.ref = ref;
  }
  return pin;
}

export const DOCK_PLACEMENTS = Object.freeze(['left', 'right', 'bottom']);

export const DEFAULT_PINNED_TOOLS_STATE = Object.freeze({
  visible: true,
  placement: 'right',
  // Compact dock: at most COMPACT_DOCK_SLOTS slots, the rest behind "+N".
  compact: false,
  pins: Object.freeze([]),
  // Survey mode keeps its own pins (owner 2026-11-09). null until Survey is
  // first opened with the dock, which starts it as a copy of the markup pins.
  surveyPins: null,
  presetBars: Object.freeze([]),
  // Nightly 'survey-mode-tools': the Rectangle and Freehand marker pins were
  // put at the front of the survey set once (seedSurveyMarkerPins).
  surveyMarkersSeeded: false,
});

/** The pin sets: markup (everywhere) and survey (while Survey mode is on). */
export const PIN_SETS = Object.freeze(['markup', 'survey']);

// Each kind's starting width: the viewer's own (useDatabase
// DEFAULT_TOOL_PREFERENCES; the eraser's Size box starts at 20). A pin saved
// before its tool kept a width (the eraser before 2026-10-29; Polyline,
// Polygon and Text before 2026-10-27) held none, so it showed no number in
// its corner for good: the armed pin only takes edits once it has settings.
export const PIN_DEFAULT_WIDTH = Object.freeze({
  pen: 3, highlighter: 20, eraser: 20, rect: 2, ellipse: 2, polygon: 2, cloud: 2.5,
  polyline: 2, line: 2, arrow: 2, counter: 14, text: 1, callout: 2,
});

function sanitizePin(raw) {
  if (!raw || typeof raw !== 'object' || !pinKind(raw.kind)) return null;
  if (isSurveyPinKind(raw.kind)) {
    const id = typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 80) : newPinId();
    if (surveyPinKind(raw.kind).drawMode) return { id, kind: raw.kind, style: {} };
    const ref = sanitizeSurveyRef(raw.kind, raw.ref);
    return ref ? { id, kind: raw.kind, style: {}, ref } : null;
  }
  if (pinKind(raw.kind).plain) {
    return makePin(raw.kind, {}, typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 80) : newPinId(), raw.ref);
  }
  const style = pinStyleFor(raw.kind, raw.style || {});
  if (!Number.isFinite(style.strokeWidth) && PIN_DEFAULT_WIDTH[raw.kind] !== undefined) {
    style.strokeWidth = PIN_DEFAULT_WIDTH[raw.kind];
  }
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 80) : newPinId(),
    kind: raw.kind,
    style,
  };
}

const PRESET_FORMAT = 'survey-tool-presets';
const MAX_PRESET_PINS = 500;

function sanitizePreset(raw) {
  const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 80) : '';
  if (!name || !Array.isArray(raw.pins) || raw.pins.length > MAX_PRESET_PINS) {
    throw new Error('Enter a bar name and include up to 500 tools.');
  }
  const pins = raw.pins.map((pin) => {
    if (isSurveyPinKind(pin?.kind)) throw new Error('Portable bars cannot include document-specific Survey tools.');
    const clean = sanitizePin({ kind: pin?.kind, style: pin?.style, ref: pin?.ref });
    if (!clean) throw new Error('The preset bar contains an unknown tool.');
    const { id, ...portable } = clean;
    return portable;
  });
  return { name, pins };
}

export function serializePresetBar(bar) {
  return JSON.stringify({ format: PRESET_FORMAT, version: 1, ...sanitizePreset(bar) }, null, 2);
}

export function parsePresetBar(json) {
  if (typeof json !== 'string' || json.length > 1_000_000) throw new Error('This preset file is too large.');
  let raw;
  try { raw = JSON.parse(json); } catch { throw new Error('Choose a valid JSON preset file.'); }
  if (raw?.format !== PRESET_FORMAT || raw.version !== 1) throw new Error('This preset file format is not supported.');
  return sanitizePreset(raw);
}

function loadPresetBars(bars) {
  if (!Array.isArray(bars)) return [];
  return bars.flatMap((bar) => {
    try { return [sanitizePreset(bar)]; } catch { return []; }
  });
}

export function sanitizePinnedToolsState(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PINNED_TOOLS_STATE, pins: [] };
  const seen = new Set();
  const pins = (Array.isArray(raw.pins) ? raw.pins : [])
    .map(sanitizePin)
    .filter((pin) => pin && !seen.has(pin.id) && seen.add(pin.id));
  const surveySeen = new Set();
  const surveyPins = Array.isArray(raw.surveyPins)
    ? raw.surveyPins.map(sanitizePin).filter((pin) => pin && !surveySeen.has(pin.id) && surveySeen.add(pin.id))
    : null;
  return {
    visible: typeof raw.visible === 'boolean' ? raw.visible : DEFAULT_PINNED_TOOLS_STATE.visible,
    placement: DOCK_PLACEMENTS.includes(raw.placement) ? raw.placement : DEFAULT_PINNED_TOOLS_STATE.placement,
    compact: typeof raw.compact === 'boolean' ? raw.compact : DEFAULT_PINNED_TOOLS_STATE.compact,
    pins,
    surveyPins,
    presetBars: loadPresetBars(raw.presetBars),
    surveyMarkersSeeded: raw.surveyMarkersSeeded === true,
  };
}

/** Move the pin at `from` to `to` (both indexes into the list). */
export function movePin(pins, from, to) {
  if (from === to || from < 0 || from >= pins.length) return pins;
  const next = [...pins];
  const [moved] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, moved);
  return next;
}

/**
 * The store: one list per browser, saved to localStorage. `storage` may be
 * null (private windows can refuse it); the dock then works for the session.
 */
export function createPinnedToolsStore({ storage = safeStorage(), key = PINNED_TOOLS_STORAGE_KEY } = {}) {
  // `saved` is what localStorage holds; `state` is what the dock reads: the
  // same, with `pins` being the set in use (`pinSet`).
  let saved = load(storage, key);
  let pinSet = 'markup';
  const listKey = () => (pinSet === 'survey' ? 'surveyPins' : 'pins');
  const view = () => ({ ...saved, pins: saved[listKey()] || [], pinSet });
  let state = view();
  const listeners = new Set();
  const notify = () => {
    state = view();
    listeners.forEach((listener) => listener());
  };
  // `next` is the dock's view; its `pins` go back to the set in use.
  const commit = (next) => {
    const { pins, pinSet: _set, ...rest } = next;
    saved = { ...saved, ...rest, [listKey()]: pins };
    try { storage?.setItem(key, JSON.stringify(saved)); } catch { /* a full or blocked store must not block the dock */ }
    notify();
  };
  return {
    getState: () => state,
    /** Switch the dock to the markup or the survey pins. */
    setPinSet(next) {
      if (!PIN_SETS.includes(next) || next === pinSet) return;
      pinSet = next;
      if (next === 'survey' && !Array.isArray(saved.surveyPins)) {
        // First time in Survey: start from the markup pins, as new pins of
        // their own, so the two sets part from here.
        commit({ ...state, pins: saved.pins.map((pin) => ({ ...pin, id: newPinId() })) });
        return;
      }
      notify();
    },
    /**
     * Nightly 'survey-mode-tools': once per browser, put the marker pins
     * (Rectangle, Freehand, and Smart fill where it is on) at the front of the
     * survey set, so Survey mode's bar starts with its own tools. Nothing is
     * taken away; a marker kind already pinned is not pinned twice.
     */
    seedSurveyMarkerPins({ smartFill = false } = {}) {
      if (pinSet !== 'survey' || saved.surveyMarkersSeeded) return;
      const kinds = smartFill ? [...SEED_MARKER_KINDS, 'survey-smartfill'] : SEED_MARKER_KINDS;
      const have = new Set(state.pins.map((pin) => pin.kind));
      const fresh = kinds.filter((kind) => !have.has(kind)).map((kind) => makePin(kind, {}));
      commit({ ...state, pins: [...fresh, ...state.pins], surveyMarkersSeeded: true });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    addPin(pin, index = state.pins.length) {
      const clean = sanitizePin(pin);
      if (!clean) return null;
      const pins = [...state.pins];
      pins.splice(Math.max(0, Math.min(pins.length, index)), 0, clean);
      commit({ ...state, visible: true, pins });
      return clean;
    },
    removePin(id) {
      if (!state.pins.some((pin) => pin.id === id)) return;
      commit({ ...state, pins: state.pins.filter((pin) => pin.id !== id) });
    },
    updatePinStyle(id, rawStyle) {
      let changed = false;
      const pins = state.pins.map((pin) => {
        if (pin.id !== id) return pin;
        const style = pinStyleFor(pin.kind, rawStyle);
        if (pinStylesEqual(style, pin.style)) return pin;
        changed = true;
        return { ...pin, style };
      });
      if (changed) commit({ ...state, pins });
    },
    movePin(id, toIndex) {
      const from = state.pins.findIndex((pin) => pin.id === id);
      const pins = movePin(state.pins, from, toIndex);
      if (pins !== state.pins) commit({ ...state, pins });
    },
    setPlacement(placement) {
      if (!DOCK_PLACEMENTS.includes(placement) || placement === state.placement) return;
      commit({ ...state, placement });
    },
    setCompact(compact) {
      if (Boolean(compact) === state.compact) return;
      commit({ ...state, compact: Boolean(compact) });
    },
    setVisible(visible) {
      if (Boolean(visible) === state.visible) return;
      commit({ ...state, visible: Boolean(visible) });
    },
    savePresetBar(name) {
      const bar = sanitizePreset({ name, pins: state.pins.filter((pin) => !isSurveyPinKind(pin.kind)) });
      if (state.presetBars.some((entry) => entry.name === bar.name)) throw new Error('A bar already uses that name.');
      commit({ ...state, presetBars: [...state.presetBars, bar] });
      return bar;
    },
    importPresetBar(json) {
      const bar = parsePresetBar(json);
      let name = bar.name;
      let copy = 2;
      while (state.presetBars.some((entry) => entry.name === name)) {
        const suffix = ` (${copy++})`;
        name = bar.name.slice(0, 80 - suffix.length) + suffix;
      }
      const imported = { ...bar, name };
      commit({ ...state, presetBars: [...state.presetBars, imported] });
      return imported;
    },
    applyPresetBar(name) {
      const bar = state.presetBars.find((entry) => entry.name === name);
      if (!bar || pinSet !== 'markup') return false;
      commit({ ...state, pins: bar.pins.map((pin) => makePin(pin.kind, pin.style, undefined, pin.ref)) });
      return true;
    },
    deletePresetBar(name) {
      commit({ ...state, presetBars: state.presetBars.filter((bar) => bar.name !== name) });
    },
    /** What a workspace keeps of the dock (utils/workspaces.js). */
    exportLayout() {
      const { presetBars, ...layout } = saved;
      return JSON.parse(JSON.stringify(layout));
    },
    /** Put a workspace's dock back: shown, placement, size and both pin sets. */
    importLayout(raw) {
      const next = sanitizePinnedToolsState(raw);
      saved = { ...next, presetBars: saved.presetBars };
      try { storage?.setItem(key, JSON.stringify(saved)); } catch { /* a full or blocked store must not block the dock */ }
      notify();
    },
  };
}

function safeStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function load(storage, key) {
  try {
    const text = storage?.getItem(key);
    return sanitizePinnedToolsState(text ? JSON.parse(text) : null);
  } catch {
    return sanitizePinnedToolsState(null);
  }
}

// Dock placement while dragging (walkthu chooseFavoriteDockPlacementForBounds):
// the bottom band wins when the dock's bottom edge reaches it; otherwise the
// side the dock's centre is on. `current` keeps the bottom target a few pixels
// longer on the way out, so the dock does not flicker on the band's edge.
export function snapDistances(width, height) {
  return {
    side: Math.max(0, width) * 0.5,
    bottom: Math.min(72, Math.max(48, height * 0.09)),
  };
}

export function chooseDockPlacement(bounds, width, height, current = null, exitBuffer = 10) {
  if (!(width > 0) || !(height > 0)) return null;
  const { side, bottom } = snapDistances(width, height);
  if (bounds.bottom >= height - bottom) return 'bottom';
  if (current === 'bottom' && bounds.bottom >= height - bottom - exitBuffer) return 'bottom';
  const center = (bounds.left + bounds.right) / 2;
  return center <= side ? 'left' : 'right';
}

const smoothstep = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.min(1, Math.max(0, t));

/**
 * The magnet (walkthu getMagnetizedTranslation): how far to pull the carried
 * dock toward the zone it would land in. `bounds` is where the grip alone
 * would put it (box in page-area pixels), `home` the zone's centre. The pull
 * grows smoothly from nothing at the middle of the page area to most of the
 * way at the edge (86% at the sides, 56% for the bottom band), and the sides
 * let go of the dock's height as it nears the bottom band so the two magnets
 * never fight. Returns the { x, y } to add.
 */
export function magnetPull(bounds, target, width, height, home) {
  if (!target || !home || !(width > 0) || !(height > 0)) return { x: 0, y: 0 };
  const { side, bottom } = snapDistances(width, height);
  const raw = target === 'left'
    ? 1 - bounds.left / Math.max(1, side)
    : target === 'right'
      ? (bounds.right - (width - side)) / Math.max(1, side)
      : 1 - (height - bounds.bottom) / Math.max(1, bottom);
  const strength = smoothstep(clamp01(raw)) * (target === 'bottom' ? 0.56 : 0.86);
  if (target === 'bottom') {
    return { x: 0, y: (home.bottom - bounds.bottom) * strength };
  }
  const nearBottom = smoothstep(clamp01((bounds.bottom - (height - bottom * 2)) / Math.max(1, bottom)));
  const pull = strength * (1 - nearBottom);
  const cx = (bounds.left + bounds.right) / 2;
  const cy = (bounds.top + bounds.bottom) / 2;
  return { x: (home.x - cx) * pull, y: (home.y - cy) * pull };
}

/**
 * Where a pin sits in slots once the dragged one lands at `to` (an index
 * among the other pins): the others close up behind it and open a gap in
 * front of it. Returns the slot shift (-1, 0 or 1) for the pin at `index`.
 */
export function reorderShift(index, from, to) {
  if (from < 0 || index === from) return 0;
  const among = index > from ? index - 1 : index;
  const final = among < to ? among : among + 1;
  return final - index;
}

/** How long the drop glide lasts: longer for a longer trip (walkthu's rule). */
export function dropDurationMs(from, to) {
  const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
  const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
  return Math.round(Math.min(320, Math.max(240, 240 + Math.hypot(dx, dy) * 0.18)));
}

// A big dock (owner 2026-10-27: 17 pins was "such a big thing" to move between
// edges): the compact dock is 7 slots long, a carried dock 6, and a docked one
// never runs past its edge. When the pins do not all fit, the last slot is a
// "+N" button that holds the rest, so no pin is ever hidden in a silent scroll.
export const COMPACT_DOCK_SLOTS = 7;
export const CARRIED_DOCK_SLOTS = 6;

/** How many slots fit in `room` px, each `slot` px long (gap included). */
export function slotsThatFit(room, slot, gap = 0) {
  if (!Number.isFinite(room)) return Infinity;
  return Math.max(1, Math.floor((room + gap) / slot));
}

/**
 * How many pins the dock shows: all of them when they fit in `slots`, else
 * one fewer than the slots so the "+N" button takes the last one.
 */
export function visiblePinCount(total, slots = Infinity) {
  if (!(total > 0)) return 0;
  if (total <= slots) return total;
  return Math.max(1, slots - 1);
}

/** Which slot a dragged pin lands in, from the pointer and the pins' boxes. */
export function reorderIndexAt(pointer, rects, vertical) {
  let index = 0;
  for (const rect of rects) {
    const mid = vertical ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
    if ((vertical ? pointer.y : pointer.x) > mid) index += 1;
  }
  return index;
}
