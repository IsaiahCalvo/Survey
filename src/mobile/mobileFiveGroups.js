// Nightly 'tool-groups-five' on the phone rail (#1986): the same five groups
// as the desktop tool bar (utils/toolbarRows.js, Drawboard's Draw, Shapes,
// Text, Measure, Insert), in the same order inside each group. Only where a
// button sits changes: every tool keeps its id, so its shortcut, its saved
// settings and any pinned tool that names it work as before.
//
// Pure, so tests can drive it (tests/wave1Phone1984to1989.test.mjs).
import {
  FIVE_GROUP_HIDDEN_IDS,
  FIVE_GROUP_INSERT_IDS,
  FIVE_GROUP_MEASURE_TOOLS,
  FIVE_GROUP_SHAPE_IDS,
  FIVE_GROUP_TEXT_IDS,
  fiveGroupRowForTool,
} from '../utils/toolbarRows.js';

/** The Measure row's kinds, in the desktop Measure strip's order (Page scale
 * first, Drawboard's Calibrate). `measureKind` marks them; 'scale' opens the
 * Page scale card instead of arming. */
export function phoneMeasureKinds({ depth = false, angle = false } = {}) {
  return [
    { id: 'measure-scale', measureKind: 'scale', label: 'Page scale', icon: 'measureScale' },
    { id: 'measure-length', measureKind: 'length', label: 'Length', icon: 'measureLength' },
    ...(depth ? [{ id: 'measure-polylength', measureKind: 'polylength', label: 'Polylength', icon: 'measurePolylength' }] : []),
    { id: 'measure-perimeter', measureKind: 'perimeter', label: 'Perimeter', icon: 'measurePerimeter' },
    { id: 'measure-area', measureKind: 'area', label: 'Area', icon: 'measureArea' },
    ...(depth ? [
      { id: 'measure-wallArea', measureKind: 'wallArea', label: 'Wall area', icon: 'measureWallArea' },
      { id: 'measure-volume', measureKind: 'volume', label: 'Volume', icon: 'measureVolume' },
    ] : []),
    ...(angle ? [{ id: 'measure-angle', measureKind: 'angle', label: 'Angle', icon: 'measureAngle' }] : []),
  ];
}

/**
 * The phone rail's three groups ({ draw, shape, review }, MobilePdfViewerChrome
 * TOOL_GROUPS) laid out as five. A tool that fits none of the five lists stays
 * in Text, so no tool is ever lost.
 */
export function phoneFiveGroups(groups, { depth = false, angle = false } = {}) {
  if (!groups?.draw || !groups?.shape || !groups?.review) return groups;
  const all = [groups.draw, groups.shape, groups.review].flatMap((group) => group.tools || []);
  const byId = new Map(all.map((tool) => [tool.id, tool]));
  const pick = (ids) => ids.map((id) => byId.get(id)).filter(Boolean);
  const drawIds = new Set((groups.draw.tools || []).map((tool) => tool.id));
  const placed = new Set([...drawIds, ...FIVE_GROUP_SHAPE_IDS, ...FIVE_GROUP_TEXT_IDS, ...FIVE_GROUP_MEASURE_TOOLS, ...FIVE_GROUP_INSERT_IDS, ...FIVE_GROUP_HIDDEN_IDS, 'measure']);
  const leftover = all.filter((tool) => !placed.has(tool.id));
  return {
    draw: groups.draw,
    shape: { ...groups.shape, tools: pick(FIVE_GROUP_SHAPE_IDS) },
    review: { ...groups.review, tools: [...pick(FIVE_GROUP_TEXT_IDS), ...leftover] },
    measure: {
      label: 'Measure',
      icon: 'tapeMeasure',
      armsGroup: true,
      tools: [...phoneMeasureKinds({ depth, angle }), ...pick(FIVE_GROUP_MEASURE_TOOLS)],
    },
    insert: {
      label: 'Insert',
      icon: 'insertGroup',
      armsGroup: true,
      tools: pick(FIVE_GROUP_INSERT_IDS),
    },
  };
}

/** Each tool id's group in `groups`. */
export function toolToGroup(groups) {
  const map = {};
  Object.entries(groups || {}).forEach(([groupId, group]) => {
    (group.tools || []).forEach((tool) => { map[tool.id] = groupId; });
  });
  return map;
}

/** The group the armed tool lights: with five groups a measure (which rides
 * the Line, Polygon or Polyline tool) and the Counter light Measure, and an
 * Insert tool that stays armed lights Insert. */
export function phoneActiveGroup(activeTool, { fiveGroups = false, measureMode = null, map = {} } = {}) {
  if (fiveGroups) {
    const row = fiveGroupRowForTool(activeTool, { measureMode });
    if (row === 'measure' || row === 'insert') return row;
  }
  return map[activeTool] || null;
}
