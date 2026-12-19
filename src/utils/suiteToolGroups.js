// Nightly 'suite-match' (owner 2026-11-29): where the Draw group's tools and
// the Ruler sit, so Survey's tool groups match Walkthru's.
//
// Owner's words: "in the draw tool group of survey, the annotation tool group
// order should go pen, highlighter, eraser, then I guess tape and laser
// pointer ... The ruler should go in the measuring tool group."
//
// Only where a button sits changes. Every tool keeps its id, so its keyboard
// shortcut, its remembered settings and any pinned tool that names it work as
// before. Flag off: the lists come back as they were given, except that the
// Ruler sits last in Measure whenever the bar has a Measure group (owner
// 2026-12-08, for everyone).
//
// Pure, so tests can drive it (tests/suiteToolGroups.test.mjs). Used by the
// desktop tool bar (PDFViewer's Draw / Shapes / Measure rows) and the phone
// rail (MobilePdfViewerChrome's TOOL_GROUPS).

/** The Draw group's order with the flag on. Tools not named here keep their
 * place after these (none today). */
export const SUITE_DRAW_ORDER = Object.freeze(['pen', 'highlighter', 'eraser', 'tape', 'laser']);

/**
 * Which group the Ruler's switch sits in.
 *   'measure' - the bar has a Measure group ('tool-groups-five'): last in
 *               the Measure row, with or without 'suite-match' (owner
 *               2026-12-08: "The ruler tool should go into the measure tool
 *               group");
 *   'draw'    - no Measure group and the flag off: as before, last in Draw;
 *   'shape'   - flag on with no Measure group (desktop without five groups,
 *               and the phone, where Measure is a menu in the Shapes strip):
 *               right after the Shapes row's Measure button.
 */
export function rulerGroup({ suiteMatch = false, measureGroup = false, shapeFallback = true } = {}) {
  if (measureGroup) return 'measure';
  if (!suiteMatch) return 'draw';
  // The desktop Shapes row has no room for a ninth tool (WIDEST_SUBTOOLS_WIDTH),
  // so without a Measure row the desktop Ruler stays in Draw.
  return shapeFallback ? 'shape' : 'draw';
}

const idOf = (tool) => (tool && (tool.id ?? tool.key)) || null;

/**
 * The Draw row's tools in their flag-on order, with the Ruler taken out when
 * it lives in another group. `tools` is the row's list ({ id, ... }); the
 * same objects come back, in a new array. Flag off: the given order, less the
 * Ruler when it sits in Measure (`tools` itself when nothing moves).
 */
export function arrangeDrawTools(tools, { suiteMatch = false, measureGroup = false, shapeFallback = true } = {}) {
  if (!Array.isArray(tools)) return tools;
  const rulerHome = rulerGroup({ suiteMatch, measureGroup, shapeFallback });
  if (!suiteMatch) {
    return rulerHome === 'draw' || !tools.some((tool) => idOf(tool) === 'ruler')
      ? tools
      : tools.filter((tool) => idOf(tool) !== 'ruler');
  }
  const kept = tools.filter((tool) => idOf(tool) !== 'ruler' || rulerHome === 'draw');
  const rank = (tool) => {
    const at = SUITE_DRAW_ORDER.indexOf(idOf(tool));
    return at === -1 ? SUITE_DRAW_ORDER.length : at;
  };
  // Array#sort is stable, so tools outside SUITE_DRAW_ORDER keep their order.
  return kept
    .map((tool, index) => ({ tool, index }))
    .sort((a, b) => (rank(a.tool) - rank(b.tool)) || (a.index - b.index))
    .map(({ tool }) => tool);
}

/**
 * `tools` with `ruler` put right after the tool whose id (or key) is
 * `afterId`, or at the end when there is none. A list that already holds a
 * Ruler is left as it is.
 */
export function placeRuler(tools, ruler, afterId = null) {
  if (!Array.isArray(tools) || !ruler) return tools;
  if (tools.some((tool) => idOf(tool) === 'ruler')) return tools;
  const at = afterId ? tools.findIndex((tool) => idOf(tool) === afterId) : -1;
  if (at === -1) return [...tools, ruler];
  return [...tools.slice(0, at + 1), ruler, ...tools.slice(at + 1)];
}

/**
 * The phone rail's groups ({ draw: { tools }, shape: { tools }, ... }) with
 * the flag-on order: Draw reordered, the Ruler moved last in Measure (five
 * groups, flag on or off) or after the Shapes strip's Measure button. The
 * group objects not touched come back as they were. Flag off with no Measure
 * group: `groups` itself.
 */
export function arrangeToolGroups(groups, { suiteMatch = false, measureGroup = false } = {}) {
  if (!groups?.draw) return groups;
  const toMeasure = Boolean(measureGroup && groups.measure);
  if (!suiteMatch && !toMeasure) return groups;
  const ruler = (groups.draw.tools || []).find((tool) => idOf(tool) === 'ruler') || null;
  const home = rulerGroup({ suiteMatch, measureGroup: toMeasure });
  const next = { ...groups, draw: { ...groups.draw, tools: arrangeDrawTools(groups.draw.tools, { suiteMatch, measureGroup: toMeasure }) } };
  if (!ruler) return next;
  if (home === 'measure') {
    next.measure = { ...groups.measure, tools: placeRuler(groups.measure.tools, ruler) };
  } else if (groups.shape) {
    next.shape = { ...groups.shape, tools: placeRuler(groups.shape.tools, ruler, 'measure') };
  } else {
    // Nowhere else to go: never lose the switch.
    next.draw = { ...next.draw, tools: placeRuler(next.draw.tools, ruler) };
  }
  return next;
}
