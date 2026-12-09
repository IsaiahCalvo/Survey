// Which rows the desktop tool chrome shows, and what goes in them.
//
// RULED 2026-09-26 owner: flip rows (w44). The tool bar (row 1) holds the tool
// groups and, right of them, the TOOLS inside the chosen group (pen /
// highlighter / eraser; rectangle … counter; text box / callout). The
// formatting controls (colours, width, line style, ends, Aa …) moved down to
// row 2, where the group's tools used to be. The Aa text-formatting bar still
// drops as row 3 below that.
//
// In Select mode, whenever a mark is picked, the tool bar shows THAT mark's
// group's tools and row 2 shows that mark's formatting, so a picked pen stroke
// reads pen / highlighter / eraser up top and its colour and width below.
// Pressing one of those tools arms it and leaves Select (owner answered yes).
// RULED 2026-09-26 owner: select modes in top bar (w46). With nothing picked,
// Select's own tools — the Box / Lasso / Text modes — sit in the tool bar right
// of the group icons, exactly where pen / highlighter / eraser sit for Draw; so
// does a picked mark that no drawing group makes (a text highlight, or marks
// of several kinds picked together). Row 2 then shows only settings that
// really apply (Text mode's highlight colours), and is hidden when none do.
//
// Shared by AppShell (which draws Select's modes and the rule before the
// tools) and PDFViewer (which draws the group tools themselves), so the two
// always agree on which group is showing.
import { isSelectFamilyTool } from './selectModes.js';
import { TOOL_GROUP_BY_TOOL } from './markToolGroup.js';

/**
 * What the Areas tools show for the one render between the viewer entering
 * area editing and RegionSelectionTool publishing its own state: the tool's
 * opening state (Rectangle, Add), with nothing to press yet.
 */
export const REGION_TOOLBAR_OPENING_STATE = Object.freeze({
  toolType: 'rectangular',
  selectionMode: 'add',
  canDelete: false,
});

/**
 * Whether the viewer is editing a Space's areas. The viewer publishes its
 * armed tool a frame ahead of the rest of its state (a layout effect), so the
 * area-edit tool (viewerShared REGION_EDIT_TOOL) counts as well as the
 * regionEditing flag: the bar then switches to the Areas tools in one frame.
 */
export function isAreaEditing(api) {
  return Boolean(api && (api.regionEditing || api.activeTool === 'region-edit'));
}

/**
 * Survey stays open while its controls give way to annotation formatting.
 * The survey bar shows with the Survey Marker tool armed, and (owner
 * 2026-10-22) while a Survey Marker is picked under Select or Pan, as a picked
 * counter shows the counter's bar.
 */
export function showsSurveyRow(api) {
  return Boolean(api?.showSurveyPanel
    && (api.activeTool === 'survey-marker' || api.surveyMarkerPicked)
    && !isAreaEditing(api));
}

// Nightly tools whose button sits in a group's row but which make no mark of
// that group: the row still shows while they are armed (Shift+H, N).
const BETA_TOOL_ROWS = Object.freeze({ hyperlink: 'review', pin: 'review', 'sticky-note': 'review', 'area-redact': 'review' });
/**
 * Does the survey bar push the page down (data-viewer-top-push) or lie over
 * it? Owner 2026-11-10: a click on a Survey Marker must only pick it. The bar
 * that comes in for a pick under Select or Pan used to push, so every click
 * on a marker scrolled the page down a bar's height, and a press still held
 * on the marker turned that glide into a move. A bar that comes in for a pick
 * lies over the page (the room above page 1 still lets you scroll the top out
 * from under it); a bar that comes in for the armed Survey Marker tool, or on
 * the phone, pushes as before. Decided once, when the bar comes in, and kept
 * while it stays, so arming or dropping a tool under it never moves the page.
 * `wasPushing` = the decision so far (null = the bar was not shown).
 */
export function resolveSurveyBarPush({ shown = false, wasPushing = null, pickedOnly = false } = {}) {
  if (!shown) return null;
  if (wasPushing === true || wasPushing === false) return wasPushing;
  return !pickedOnly;
}

/** The tool groups whose tools sit in the tool bar. 'measure' and 'insert'
 * only come up with the Nightly 'tool-groups-five' flag (below). */
export const TOOL_BAR_GROUPS = Object.freeze(['draw', 'shape', 'review', 'forms', 'measure', 'insert']);

// Nightly 'tool-groups-five' (owner 2026-11-26: "Drawboard has freeform,
// shape, review, but then they have measure and insert ... maybe all of our
// stuff from the nightly version in the top toolbar can be redistributed
// better"). The Text row had grown to 19 buttons, and Measure hid in a menu
// at the end of Shapes. With the flag on the bar has five groups, as
// Drawboard PDF: Draw, Shapes, Text (Drawboard's Review), Measure, Insert.
// Only where a button sits changes: each tool still makes the same mark, and
// a mark's group for picking and restyling (utils/markToolGroup.js) is as
// before.
/** The Text row's tools with five groups, in row order. */
export const FIVE_GROUP_TEXT_IDS = Object.freeze([
  'text', 'callout', 'text-highlight', 'text-underline', 'text-squiggly', 'text-strikeout',
  'text-remove', 'text-redact', 'area-redact',
]);
/** The Insert row's tools, in row order (Drawboard's Insert strip order).
 * Camera is not one of them: it is Take photo on Image's menu (owner
 * 2026-12-08, components/ImageInsertMenu.jsx). */
export const FIVE_GROUP_INSERT_IDS = Object.freeze([
  'sticky-note', 'pin', 'image', 'hyperlink', 'audio-note', 'snapshot', 'signature', 'stamp',
]);
/** Tools whose button no row shows any more, though their marks stay (owner
 * 2026-12-08 tools audit: Equation, typed math, has no place on a site
 * survey). A picked equation still opens again from its bar. */
export const FIVE_GROUP_HIDDEN_IDS = Object.freeze(['equation']);
/** Insert tools that stay armed (the rest open a card or a picker once). */
export const FIVE_GROUP_INSERT_ARMED_TOOLS = Object.freeze(['sticky-note', 'pin', 'hyperlink', 'snapshot']);
/** The Measure row's tools besides the measure kinds: Counter counts. */
export const FIVE_GROUP_MEASURE_TOOLS = Object.freeze(['counter']);
/** The Shapes row's tools with five groups (Counter and Measure moved out). */
export const FIVE_GROUP_SHAPE_IDS = Object.freeze(['rect', 'ellipse', 'polygon', 'cloud', 'polyline', 'line', 'arrow']);

/**
 * With five groups, the row a tool's button sits in, or null when the tool
 * sits where it always did. `measureMode` is the armed measure kind: a
 * measure rides the Line / Polygon / Polyline tool, so the kind (not the
 * tool) says it is a Measure.
 */
export function fiveGroupRowForTool(tool, { measureMode = null } = {}) {
  if (measureMode && ['line', 'polygon', 'polyline'].includes(tool)) return 'measure';
  if (FIVE_GROUP_MEASURE_TOOLS.includes(tool)) return 'measure';
  if (FIVE_GROUP_INSERT_ARMED_TOOLS.includes(tool)) return 'insert';
  return null;
}

/** The group each drawing tool (or picked mark's tool) belongs to — kept in
 * utils/markToolGroup.js, the one tool / mark -> group table. */
export { TOOL_GROUP_BY_TOOL };

/**
 * Which group's tools the tool bar shows right of the group icons.
 *   'draw' | 'shape' | 'review' | 'forms' — that group's tool buttons;
 *   'select' — Select's Box / Lasso / Text modes (Select armed, and nothing
 *              picked or a picked mark no drawing group makes, such as a
 *              text highlight);
 *   null      — nothing (Pan with nothing picked, Survey Marker placement).
 * `contextTool` is the picked mark's own tool while Select or Pan holds a
 * pick (see PDFViewer's toolbar publish), else the armed tool.
 */
export function resolveToolBarGroup({
  activeTool, activeCategoryDropdown, contextTool, regionEditing, textHighlightMode,
  toolGroupsFive = false, measureMode = null, pickedMeasureKind = null,
} = {}) {
  // Editing a Space's areas: the tool bar shows the Areas tools instead
  // (AppShell), never a drawing group's.
  if (regionEditing || activeTool === 'region-edit') return null;
  if (activeTool === 'survey-marker') return null;
  if (toolGroupsFive) {
    const group = resolveToolBarGroup({ activeTool, activeCategoryDropdown, contextTool, regionEditing, textHighlightMode });
    // An armed measure or Counter, or an Insert tool that stays armed, shows
    // its own row whatever row was open before (the viewer keeps
    // activeCategoryDropdown in step, but a tool can arm a frame earlier).
    const armedRow = fiveGroupRowForTool(activeTool, { measureMode });
    if (armedRow) return armedRow;
    // A picked measurement or counter brings up the Measure row, as a picked
    // pen stroke brings up Draw.
    if (isSelectFamilyTool(activeTool) || activeTool === 'pan') {
      if (pickedMeasureKind && contextTool !== 'select') return 'measure';
      if (contextTool === 'counter') return 'measure';
    }
    return group;
  }
  if (TOOL_BAR_GROUPS.includes(activeCategoryDropdown)) return activeCategoryDropdown;
  // The Text group's drag-over-text tools (Highlight / Underline / Squiggle /
  // Strikethrough / Redact text) ride Select text: keep the Text group's row
  // up, with the armed tool pressed, as Drawboard keeps its Review strip.
  if (activeTool === 'text-select' && textHighlightMode) return 'review';
  if (isSelectFamilyTool(activeTool)) return TOOL_GROUP_BY_TOOL[contextTool] || 'select';
  // Owner 2026-10-04: a Pan pick brings up the picked mark's group as a
  // Select pick does (contextTool is then the mark's tool); Pan alone has none.
  if (activeTool === 'pan') return TOOL_GROUP_BY_TOOL[contextTool] || null;
  return TOOL_GROUP_BY_TOOL[activeTool] || BETA_TOOL_ROWS[activeTool] || null;
}

/** The tools whose settings fill the formatting row (the same list every
 * control in the row keys on — colours, width, line style, blend …). */
export const FORMAT_ROW_TOOLS = Object.freeze([
  'pen', 'highlighter', 'tape', 'arrow', 'line', 'rect', 'ellipse', 'polygon', 'polyline',
  'text', 'callout', 'counter', 'text-markup', 'text-select', 'note',
]);

/**
 * Whether the formatting row (row 2) is on screen: exactly when it has
 * settings to show — a drawing tool is armed, a mark with settings is picked,
 * the eraser is armed (its kind and size), a text box is open for typing, or
 * Select's Text mode is armed (the text-highlight colours and blend).
 * RULED 2026-09-26 owner: select modes in top bar (w46). The Box / Lasso /
 * Text modes left row 2 for the tool bar, so Box or Lasso Select with nothing
 * picked has nothing for row 2 and it is hidden; picking a mark brings it
 * back. The row lies over the page (utils/viewerTopOverlay.js), so the page
 * does not move when it comes and goes.
 * Pan (with nothing picked) and Survey Marker placement have no settings: no
 * row. A Pan pick shows the picked mark's row, as under Select (owner
 * 2026-10-04: contextTool is then the mark's tool).
 * w47 (2026-09-26): an ARMED drawing tool always has settings, even for the
 * one render where the viewer has published the new tool but not yet its
 * settings context (Eraser → Pen reported contextTool 'eraser' with
 * activeTool 'pen'); counting only contextTool made row 2 blink out and back.
 */
export function showsFormatRow(api) {
  if (!api) return false;
  // Owner 2026-10-26: area editing has no row 2. Its old actions went to the
  // keys (Enter keeps, Esc drops, Delete removes) and the Erase tool; Full
  // page went too (deleting every area gives the whole page back).
  if (isAreaEditing(api)) return false;
  if (showsSurveyRow(api)) return false;
  if (api.activeTool === 'eraser' || api.richTextEditor) return true;
  return FORMAT_ROW_TOOLS.includes(api.contextTool) || FORMAT_ROW_TOOLS.includes(api.activeTool);
}

/**
 * The tools of one review row (PDFViewer's Text row list): the whole list, or with 'tool-groups-five'
 * only the Text ('review') or Insert ('insert') group's, in Drawboard's order.
 */
export function reviewRowFor(tools, category, toolGroupsFive) {
  if (!toolGroupsFive) return tools;
  const ids = category === 'insert' ? FIVE_GROUP_INSERT_IDS : FIVE_GROUP_TEXT_IDS;
  return tools.filter((t) => ids.includes(t.id)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

/**
 * How many tools the longest review row holds in this layout. The tool bar
 * keeps room for it right of the group icons (useResponsiveToolbar), moving
 * the icons left once for the whole session rather than letting that row run
 * into More while the left of the bar sits empty. Never under the eight a
 * Shapes row holds (WIDEST_SUBTOOLS_WIDTH).
 */
export function widestLoadoutTools(tools, toolGroupsFive) {
  const rows = toolGroupsFive
    ? [reviewRowFor(tools, 'review', true), reviewRowFor(tools, 'insert', true)]
    : [tools];
  return Math.max(8, ...rows.map((row) => row.length));
}
