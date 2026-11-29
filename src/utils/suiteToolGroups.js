// Nightly 'suite-match' (owner 2026-11-29): where the Draw group's tools and
// the Ruler sit, so Survey's tool groups match Walkthru's.
//
// Owner's words: "in the draw tool group of survey, the annotation tool group
// order should go pen, highlighter, eraser, then I guess tape and laser
// pointer ... The ruler should go in the measuring tool group."
//
// Only where a button sits changes. Every tool keeps its id, so its keyboard
// shortcut, its remembered settings and any pinned tool that names it work as
// before. Flag off: the lists come back exactly as they were given.
//
// Pure, so tests can drive it (tests/suiteToolGroups.test.mjs). Used by the
// desktop tool bar (PDFViewer's Draw / Shapes / Measure rows) and the phone
// rail (MobilePdfViewerChrome's TOOL_GROUPS).

/** The Draw group's order with the flag on. Tools not named here keep their
 * place after these (none today). */
export const SUITE_DRAW_ORDER = Object.freeze(['pen', 'highlighter', 'eraser', 'tape', 'laser']);

/**
 * Which group the Ruler's switch sits in.
 *   'draw'    - flag off: as before, last in Draw;
 *   'measure' - flag on, and the bar has a Measure group (desktop Nightly
 *               'tool-groups-five'): last in the Measure row;
 *   'shape'   - flag on with no Measure group (desktop without five groups,
 *               and the phone, where Measure is a menu in the Shapes strip):
 *               right after the Shapes row's Measure button.
 */
export function rulerGroup({ suiteMatch = false, measureGroup = false, shapeFallback = true } = {}) {
  if (!suiteMatch) return 'draw';
  if (measureGroup) return 'measure';
  // The desktop Shapes row has no room for a ninth tool (WIDEST_SUBTOOLS_WIDTH),
  // so without a Measure row the desktop Ruler stays in Draw.
  return shapeFallback ? 'shape' : 'draw';
}

const idOf = (tool) => (tool && (tool.id ?? tool.key)) || null;

/**
 * The Draw row's tools in their flag-on order, with the Ruler taken out when
 * it lives in another group. `tools` is the row's list ({ id, ... }); the
 * same objects come back, in a new array. Flag off: `tools` itself.
 */
export function arrangeDrawTools(tools, { suiteMatch = false, measureGroup = false, shapeFallback = true } = {}) {
  if (!suiteMatch || !Array.isArray(tools)) return tools;
  const rulerHome = rulerGroup({ suiteMatch, measureGroup, shapeFallback });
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
 * the flag-on order: Draw reordered, the Ruler moved after the Shapes strip's
 * Measure button. The group objects not touched come back as they were.
 * Flag off: `groups` itself.
 */
export function arrangeToolGroups(groups, { suiteMatch = false, measureGroup = false } = {}) {
  if (!suiteMatch || !groups?.draw) return groups;
  const ruler = (groups.draw.tools || []).find((tool) => idOf(tool) === 'ruler') || null;
  const home = rulerGroup({ suiteMatch, measureGroup });
  const next = { ...groups, draw: { ...groups.draw, tools: arrangeDrawTools(groups.draw.tools, { suiteMatch, measureGroup }) } };
  if (!ruler) return next;
  if (home === 'measure' && groups.measure) {
    next.measure = { ...groups.measure, tools: placeRuler(groups.measure.tools, ruler) };
  } else if (groups.shape) {
    next.shape = { ...groups.shape, tools: placeRuler(groups.shape.tools, ruler, 'measure') };
  } else {
    // Nowhere else to go: never lose the switch.
    next.draw = { ...next.draw, tools: placeRuler(next.draw.tools, ruler) };
  }
  return next;
}
