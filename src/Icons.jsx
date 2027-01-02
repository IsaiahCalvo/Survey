// Minimalist SVG Icons Component
import { getContentTypeIconColor } from './utils/contentTypeColors.js';
import { HATCH_ANGLES, hatchIconLines } from './utils/hatchLines.js';
import { AREA_TOOL_GLYPHS, AREA_TOOL_STROKE_WIDTH } from './utils/areaToolGlyphs.js';
import textBoldUrl from './assets/icons/text-bold.svg';
import textItalicUrl from './assets/icons/text-italic.svg';
import textUnderlineUrl from './assets/icons/text-underline.svg';
import textStrikethroughUrl from './assets/icons/text-strikethrough.svg';
import textHighlightUrl from './assets/icons/text-highlight.svg';
import highlighterToolUrl from './assets/icons/highlighter-tool.svg';
import selectionCursorUrl from './assets/icons/selection-cursor-rounded.svg';
import selectGroupUrl from './assets/icons/select-group-rounded.svg';
import lassoSelectUrl from './assets/icons/lasso-select-rounded.svg';
import textSelectUrl from './assets/icons/text-select-rounded.svg';
import textSquiggleUrl from './assets/icons/text-squiggle.svg';
import textRedactUrl from './assets/icons/text-redact.svg';
import panHandUrl from './assets/icons/pan-hand-closed.svg';
import counterIconUrl from './assets/icons/counter.svg';
import calloutIconUrl from './assets/icons/callout-arrow-outline.svg';
import textBoxIconUrl from './assets/icons/text-box-selection.svg';
import shapesIconUrl from './assets/icons/shapes.svg';
import {
  logoKalVoe, logoSurvey, logoWalkthru, logoPlot, logoPdf, logoCsv, logoOneDrive, logoGoogleDrive,
  logoGoogleSheets, logoExcel, logoPowerPoint, logoMicrosoft, logoGoogle,
} from './utils/brandLogos.js';

/*
 * HOUSE ICON GEOMETRY — owner ruling 2026-09-16.
 *
 * One icon set is rendered by desktop, web mobile and iOS. Every glyph in this
 * module, and every asset in src/assets/icons, is drawn on a 24-unit grid and
 * must read as part of the same set:
 *
 *   - ONE stroke weight. A glyph drawn on another grid, or inside a scaled
 *     group, must carry a stroke width that RESOLVES to ICON_STROKE_WIDTH once
 *     the grid and the group scales are applied (the 192-unit house glyph uses
 *     12 = 1.5 x 192/24; the 1.2-scaled Text glyph uses 1.25 = 1.5 / 1.2).
 *   - ONE vertex/handle circle. Every "shape with handles" glyph draws its
 *     nodes through nodeCircle(), so polygon, polyline and the text-box asset
 *     all show the same size handle. The radius is the one on the owner's
 *     text-box-selection.svg corner handles.
 *   - ONE corner radius ratio. A rounded box is rounded by
 *     ICON_CORNER_RADIUS_RATIO of its shorter side, so a big box and a small
 *     box look equally rounded (the Rectangle tool: 18-unit box, rx 2).
 *   - ONE optical size. Ink, including half the stroke on each side, spans
 *     about ICON_INK_ENVELOPE of the 24-unit grid, centred on the grid.
 *
 * tests/iconSetConsistency.test.mjs enforces the stroke weight and the node
 * radius across this module and the asset folder.
 */
export const ICON_GRID = 24;
export const ICON_STROKE_WIDTH = 1.5;
export const ICON_NODE_RADIUS = 2;
export const ICON_INK_ENVELOPE = 20;
export const ICON_CORNER_RADIUS_RATIO = 1 / 9;
// The chevron-down geometry, shared so the morphing grip (DragRearrangeHandle)
// draws the SAME arrow the icon set does rather than a copy of it.
export const CHEVRON_DOWN_PATH = 'M6 9L12 15L18 9';

/** Rounded-box corner radius for a box whose shorter side is `shorterSide`. */
export const iconCornerRadius = (shorterSide) => (
  Math.round(shorterSide * ICON_CORNER_RADIUS_RATIO * 100) / 100
);

/**
 * The one vertex/handle node in the set, used by every glyph that draws a shape
 * with handles so the handles can never drift apart in size again.
 */
const nodeCircle = (key, cx, cy, color) => (
  <circle
    key={key}
    cx={cx}
    cy={cy}
    r={ICON_NODE_RADIUS}
    fill="none"
    stroke={color}
    strokeWidth={ICON_STROKE_WIDTH}
  />
);

/*
 * Vertex tables for the Polygon and Polyline glyphs, on the 24 grid. Kept beside
 * the geometry tokens so one place describes the whole "shape with handles"
 * family. Both are the owner-approved artworks' own vertices, rescaled onto the
 * grid — see the renderers for the history.
 */
const POLYGON_ICON_NODES = [
  [14.71, 4.92],
  [5.91, 7.13],
  [4.77, 16.73],
  [13.59, 19.08],
  [19.23, 12.83],
];

const POLYLINE_ICON_NODES = [
  [4.75, 18.34],
  [9.1, 7.83],
  [14.18, 11.82],
  [19.25, 5.66],
];

const renderAreaToolGlyph = (name, size, color, style, className) => {
  const glyph = AREA_TOOL_GLYPHS[name];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
      <g transform={glyph.transform} stroke={color} strokeWidth={AREA_TOOL_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
        {glyph.paths.map((path) => (
          <path key={path.d} d={path.d} strokeDasharray={path.dasharray} />
        ))}
      </g>
    </svg>
  );
};

const renderMaskIcon = (url, size, color, style, className, width = size) => (
  <span
    aria-hidden="true"
    data-mask-icon=""
    className={className}
    style={{
      ...style,
      display: 'inline-block',
      flex: '0 0 auto',
      width,
      height: size,
      backgroundColor: color,
      maskImage: `url("${url}")`,
      maskPosition: 'center',
      maskSize: 'contain',
      maskRepeat: 'no-repeat',
      WebkitMaskImage: `url("${url}")`,
      WebkitMaskPosition: 'center',
      WebkitMaskSize: 'contain',
      WebkitMaskRepeat: 'no-repeat',
    }}
  />
);

/** A plain stroked glyph in the house style: 24 grid, 1.5 stroke, round
 * caps and joins. Paths are d strings, or { d, fill } for a filled dot. */
const strokeGlyph = (size, color, style, className, paths) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
    <g stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
      {paths.map((path) => (typeof path === 'string'
        ? <path key={path} d={path} />
        : <path key={path.d} d={path.d} fill={path.fill ? color : 'none'} strokeDasharray={path.dash} />))}
    </g>
  </svg>
);

const HATCH_BOX = 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z';
// Spaced by the code that hatches a shape, so an icon is as even as the fill.
const HATCH_LINES = Object.fromEntries(Object.keys(HATCH_ANGLES).map((id) => [id, hatchIconLines(id)]));

// Lucide's page with a folded corner, the start of every file row's glyph.
const SHARE_FILE = 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z';
const SHARE_FILE_FOLD = 'M14 2v4a2 2 0 0 0 2 2h4';

/** A logo keeps its own colours. Only the page of a file icon takes `color`. */
const renderLogo = (logo, size, color, style, className) => (logo.src
  ? <img data-logo="" src={logo.src} alt="" aria-hidden="true" draggable={false} width={size} height={size} style={style} className={className} />
  : (
    <svg
      data-logo=""
      aria-hidden="true"
      width={size}
      height={size}
      viewBox={logo.box}
      xmlns="http://www.w3.org/2000/svg"
      style={color && color !== 'currentColor' ? { color, ...style } : style}
      className={className}
      dangerouslySetInnerHTML={{ __html: logo.body }}
    />
  ));

const ICON_RENDERERS = {
    // Logos (KAL-1072): the suite's own apps, other makers, and one icon for each
    // kind of file. All from utils/brandLogos.js, which Walkthru and Plot copy.
    ...Object.fromEntries(Object.entries({
      kalvoe: logoKalVoe,
      surveyApp: logoSurvey,
      walkthruApp: logoWalkthru,
      plotApp: logoPlot,
      oneDrive: logoOneDrive,
      googleDrive: logoGoogleDrive,
      googleSheets: logoGoogleSheets,
      excel: logoExcel,
      powerPoint: logoPowerPoint,
      filePdf: logoPdf,
      fileCsv: logoCsv,
      google: logoGoogle,
      microsoft: logoMicrosoft,
    }).map(([name, logo]) => [name, (size, color, style, className) => renderLogo(logo, size, color, style, className)])),
    // Document/File icons
    document: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M14 2v5h5" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Upload icon
    upload: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M21 15V19C21 19.5304 20.7893 20.0391 20.4142 20.4142C20.0391 20.7893 19.5304 21 19 21H5C4.46957 21 3.96086 20.7893 3.58579 20.4142C3.21071 20.0391 3 19.5304 3 19V15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M7 10L12 5L17 10" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12 5V15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Download icon
    download: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M21 15V19C21 19.5304 20.7893 20.0391 20.4142 20.4142C20.0391 20.7893 19.5304 21 19 21H5C4.46957 21 3.96086 20.7893 3.58579 20.4142C3.21071 20.0391 3 19.5304 3 19V15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M7 10L12 15L17 10" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12 15V3" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Kept on this device (Make available offline). Lucide "circle-arrow-down":
    // Download saves a file outside Survey, so the two never share a glyph.
    availableOffline: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M12 8v8', 'M8.5 12.5 12 16l3.5-3.5',
    ]),

    // Folder/Project icon
    folder: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.5L10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Stacked layers icon used for Spaces.
    layers: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M12.83 2.18C12.3 1.94 11.7 1.94 11.17 2.18L2.6 6.08C1.8 6.44 1.8 7.56 2.6 7.92L11.17 11.82C11.7 12.06 12.3 12.06 12.83 11.82L21.4 7.92C22.2 7.56 22.2 6.44 21.4 6.08L12.83 2.18Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M22 12.65L12.83 16.81C12.3 17.05 11.7 17.05 11.17 16.81L2 12.65" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M22 17.65L12.83 21.81C12.3 22.05 11.7 22.05 11.17 21.81L2 17.65" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Template icon - simplified with just outlines and page lines
    template: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        {/* Main clipboard outline */}
        <rect x="5" y="4" width="14" height="16" rx="1.56" stroke={color} strokeWidth="1.5" fill="none" />
        {/* Top clip */}
        <path d="M9 4C9 3.44772 9.44772 3 10 3H14C14.5523 3 15 3.44772 15 4V6H9V4Z" stroke={color} strokeWidth="1.5" fill="none" />
        {/* Page lines - horizontal lines representing text */}
        <path d="M7 10H17" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M7 13H17" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M7 16H15" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M7 19H16" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    // Search icon (Lucide search): the handle starts on the glass's edge. It
    // started inside the glass, which read as a Q (KAL-1023).
    search: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <circle cx="11" cy="11" r="8" stroke={color} strokeWidth="1.5" fill="none" />
        <path d="M21 21L16.66 16.66" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    history: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3.0156 10H7M3.0156 10V6M3.0156 10L6.34315 6.34315C9.46734 3.21895 14.5327 3.21895 17.6569 6.34315C20.781 9.46734 20.781 14.5327 17.6569 17.6569C14.5327 20.781 9.46734 20.781 6.34315 17.6569C5.55928 16.873 4.97209 15.9669 4.58158 15M12 9V13L15 14.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    comment: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.2 3.4a.5.5 0 0 1-.8-.4V16h0a1 1 0 0 1-1-1V5.5Z" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M8 8.5h8M8 11.5h5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    retry: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M20 11a8 8 0 1 0-2.34 5.66" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M20 5v6h-6" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Close/Delete icon
    close: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M18 6L6 18" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M6 6L18 18" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Select/Check icon
    check: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M20 6L9 17L4 12" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Select mode for a list (owner 2026-10-02: section header actions are
    // icons, the pair is Select = list-checks and Add = plus). Lucide
    // list-checks on the house grid and stroke.
    // Owner 2026-10-02 (debate pick, E5 redrawn): "edit this list" — rows
    // with a pencil writing on the last one. Used wherever a list header
    // toggles an edit mode (Bookmarks today). Not the Draw group's pencil.
    editList: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 6h18M3 12h9M3 18h5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M12 21l.75-3 6.1-6.1a1.6 1.6 0 0 1 2.25 2.25L15 20.25z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    // "Done" for a list's Select / Edit mode (owner 2026-10-27, replacing
    // 2026-10-26's check-check): the edit-list icon with its pen turned into
    // a check, like Solar's list-check-minimalistic. The rows are editList's
    // own, so Edit -> Done morphs only the pen.
    editListDone: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 6h18M3 12h9M3 18h5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M13 17l3 3 5-6" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    // Spaces Areas tools (owner 2026-10-02, provisional): Rectangle area and
    // Freehand area. The glyphs live in ONE place, utils/areaToolGlyphs.js
    // (also read by the tool-group morph), so a pick swaps them there.
    areaRect: (size, color, style, className) => renderAreaToolGlyph('areaRect', size, color, style, className),
    areaFreehand: (size, color, style, className) => renderAreaToolGlyph('areaFreehand', size, color, style, className),
    areaPolygon: (size, color, style, className) => renderAreaToolGlyph('areaPolygon', size, color, style, className),
    // Owner 2026-11-09: the Spaces tab, dock button and space chip. Hugeicons
    // Select 02 (MIT): a plus, a box drawn as edges, and three square corner
    // handles (it was the region card's "edit areas" button from 2026-10-02;
    // the old Spaces glyph, three stacked sheets, went to Layers). The handles
    // keep Hugeicons' rx 1 (the owner asked for the exact glyph), so they carry
    // data-icon-source="hugeicons" and the house 1/9 corner ratio skips them.
    spaces: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M5 2V8M2 5H8" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M20 18L20 7M7 20H18M18 5H12M5 12V18" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="18" y="3" width="4" height="4" rx="1" stroke={color} strokeWidth="1.5" data-icon-source="hugeicons" />
        <rect x="18" y="18" width="4" height="4" rx="1" stroke={color} strokeWidth="1.5" data-icon-source="hugeicons" />
        <rect x="3" y="18" width="4" height="4" rx="1" stroke={color} strokeWidth="1.5" data-icon-source="hugeicons" />
      </svg>
    ),
    // Owner 2026-11-09: a Spaces region card's "edit areas" button is an
    // "edit" glyph (a pen over an open box), at the house 1.5 stroke.
    regionEdit: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M11 4H6.5C5.12 4 4 5.12 4 6.5V17.5C4 18.88 5.12 20 6.5 20H17.5C18.88 20 20 18.88 20 17.5V13" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M18.38 3.62C19.21 2.79 20.55 2.79 21.38 3.62C22.21 4.45 22.21 5.79 21.38 6.62L12.5 15.5L9 16.5L10 13L18.38 3.62Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    // Owner 2026-10-13: the Survey Marker group's Smart fill (shown only while
    // a provider is registered, src/survey/markerShapeProviders.js). Lucide
    // paint-bucket (ISC) at the house 1.5 stroke.
    paintBucket: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M19 11L11 3L2.4 11.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M5 2L10 7M2 13H17" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    // Owner 2026-10-14: the Survey Marker group's Freehand mode (a
    // highlighter-like stroke) shows Lucide "brush" (lucide-static v1.57.0,
    // ISC) on the desktop tool bar and the phone rail chip and menu. Lucide's
    // geometry verbatim, at the house 1.5 stroke instead of Lucide's 2.
    brush: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="m11 10 3 3" />
          <path d="M6.5 21A3.5 3.5 0 1 0 3 17.5a2.62 2.62 0 0 1-.708 1.792A1 1 0 0 0 3 21z" />
          <path d="M9.969 17.031 21.378 5.624a1 1 0 0 0-3.002-3.002L6.967 14.031" />
        </g>
      </svg>
    ),
    // Rectangle Survey marker (owner 2026-10-14): a dashed selection box with
    // a plus at the corner. The owner's own SVG (Phosphor "selection-plus"
    // regular), geometry verbatim; filled, its 16/256 line weight matches the
    // house 1.5 stroke at 24.
    selectionPlus: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 256 256" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path fill={color} d="M152,40a8,8,0,0,1-8,8H112a8,8,0,0,1,0-16h32A8,8,0,0,1,152,40Zm-8,168H112a8,8,0,0,0,0,16h32a8,8,0,0,0,0-16ZM208,48V72a8,8,0,0,0,16,0V48a16,16,0,0,0-16-16H184a8,8,0,0,0,0,16Zm8,56a8,8,0,0,0-8,8v32a8,8,0,0,0,16,0V112A8,8,0,0,0,216,104ZM40,152a8,8,0,0,0,8-8V112a8,8,0,0,0-16,0v32A8,8,0,0,0,40,152Zm32,56H48V184a8,8,0,0,0-16,0v24a16,16,0,0,0,16,16H72a8,8,0,0,0,0-16ZM72,32H48A16,16,0,0,0,32,48V72a8,8,0,0,0,16,0V48H72a8,8,0,0,0,0-16ZM240,208H224V192a8,8,0,0,0-16,0v16H192a8,8,0,0,0,0,16h16v16a8,8,0,0,0,16,0V224h16a8,8,0,0,0,0-16Z" />
      </svg>
    ),
    // Smart fill Survey marker (owner 2026-10-14): a drop over a dashed
    // ring. The owner's own traced SVG; only its glyph path is kept (the
    // file's dark backing square is dropped), cropped to the glyph, and a
    // matching stroke thickens its ~20-unit lines to the house 1.5 at 24.
    smartFillDrop: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="237.5 201 620 620" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path fill={color} fillRule="evenodd" stroke={color} strokeWidth="18" strokeLinejoin="round" d="M543.76 239.31C554.88 235.84 563.71 252.65 569.32 260.22C588.16 285.67 606.11 311.63 623.2 338.3C639.8 364.22 654.6 391.25 667.15 419.35C676.4 440.06 684.58 462.83 686.84 485.5C694.68 563.95 633.49 638.1 553.5 640.05C536.22 640.47 519.04 638.45 502.7 632.74C442.34 611.65 401.86 550.56 408.13 486.5C410.38 463.46 418.44 440.37 427.85 419.33C442.12 387.43 459.15 357.02 478.37 327.83C493.14 305.4 508.44 283.46 524.4 261.87C528.22 256.7 538.18 241.04 543.76 239.31ZM547.5 265.56C541.92 271.81 537.32 279.08 532.39 285.86C520.84 301.77 509.72 317.94 498.88 334.34C468.33 380.57 434.89 435.79 428.31 491.55C427.25 500.48 428.37 509.75 429.88 518.52C439.79 576.32 488.28 619.14 547.5 619.15C619.86 619.15 675.26 555.11 665.86 483.52C662.21 455.71 649.8 429.05 637.31 404.22C622.55 374.87 604.81 347.17 586.57 319.91C574.26 301.51 561.74 282.51 547.5 265.56ZM379.81 549.44C389.45 548.28 394.72 560.79 387.79 567.28C385.1 569.8 380.9 570.73 377.57 572.09C371.51 574.55 365.58 577.29 359.76 580.26C334.66 593.1 298 616.42 294.96 647.5C292.86 669 304.73 686.64 320.38 700.09C349.99 725.53 389.32 739.69 426.79 748.62C486.2 762.78 547.78 765.32 608.5 759.07C645.41 755.27 683.16 747.39 717.61 733.14C750.01 719.74 797.22 696.16 800.63 656.42C803.79 619.58 761.02 592.85 732.74 578.73C728.01 576.37 723.2 574.18 718.32 572.18C715.16 570.88 711.38 569.98 708.59 567.97C704.03 564.66 703.06 558.31 706.2 553.7C710.35 547.64 717.04 549.64 722.67 551.83C734.33 556.37 745.67 561.8 756.54 568C793.17 588.91 832.7 625.46 818.72 672.31C813.33 690.36 800.79 705.17 786.62 717.1C759.4 740 724.77 754.9 690.71 764.28C603.12 788.39 508.7 789.54 420.42 768.2C381.11 758.7 340.5 743.82 309.1 717.43C300.4 710.12 292.36 701.85 286.11 692.35C281.86 685.9 278.44 678.75 276.28 671.33C262.6 624.26 304.38 587.06 341.28 566.77C349.68 562.15 371.07 550.49 379.81 549.44ZM408.58 590.5C416.23 590.34 420.75 598.62 417.62 605.19C415.6 609.42 410.67 611.02 407.03 613.52C403.72 615.78 400.61 618.43 397.83 621.32C392.56 626.79 386.94 636.44 378.06 629.46C372.59 625.15 373.7 618.78 377.35 613.81C382.82 606.35 390.19 600.4 397.89 595.4C401.15 593.29 404.5 590.58 408.58 590.5ZM686.75 590.42C690.79 590.04 694.45 592.82 697.64 594.9C705.07 599.75 713.21 605.88 717.99 613.51C720.68 617.8 720.85 623.72 716.85 627.35C706.99 636.3 696.4 618.99 688.91 613.57C685.3 610.96 680.43 609.42 678.26 605.24C674.88 598.72 679.64 591.09 686.75 590.42ZM712.57 648.49C719.8 648.36 724.61 655.98 722 662.48C717.53 673.57 706.36 682.77 696.67 689.15C691.9 692.29 686.22 694.52 681.25 690.25C677.91 687.38 676.87 682.26 678.73 678.27C680.5 674.48 684.83 672.79 688.08 670.56C692.9 667.26 697.43 663.09 700.96 658.41C704.25 654.05 706.15 648.61 712.57 648.49ZM382.57 649.48C389.42 649.4 391.64 655.65 395.5 659.99C398.81 663.71 402.54 667.05 406.57 669.97C409.4 672.03 413.1 673.41 415.25 676.26C418.44 680.46 417.87 686.9 413.76 690.27C408.73 694.4 403.24 692.06 398.5 688.98C390.81 684 376.22 672.09 373.19 663.31C370.9 656.68 375.34 649.57 382.57 649.48ZM444.57 690.2C449.01 689.36 453.46 691.63 457.67 692.76C464.61 694.64 471.67 696.29 478.67 697.76C482.38 698.54 486.43 698.67 489.7 700.82C493.86 703.54 495.37 709.21 493.24 713.71C491.2 718.02 486.94 719.3 482.5 719.08C473.28 718.61 460.35 714.77 451.36 712.19C447.74 711.15 443.38 710.58 440.41 708.08C434.3 702.95 436.3 691.77 444.57 690.2ZM645.78 690.36C655.47 688.38 662.5 699.66 655.71 707.24C652.93 710.36 648.44 711.02 644.63 712.18C636.4 714.69 619.68 719.55 611.48 719.78C607.7 719.89 603.92 717.67 602.14 714.34C599.57 709.53 601.56 703.35 606.27 700.75C610.94 698.16 617.3 698.02 622.45 696.83C630.27 695.03 637.94 691.96 645.78 690.36ZM526.8 704.42C530.28 703.87 533.99 704.65 537.5 704.79C543.82 705.03 550.18 705 556.5 704.85C561.21 704.74 566.78 703.29 571.27 705.24C575.95 707.28 577.94 712.66 576.84 717.42C575.47 723.33 569.72 724.85 564.5 725.03C554.79 725.36 545.21 725.58 535.5 725.18C531.46 725.01 526.69 725.64 523.09 723.43C514.92 718.41 517.36 705.92 526.8 704.42Z" />
      </svg>
    ),
    listChecks: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 7L5 9L9 5M3 17L5 19L9 15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M13 6H21M13 12H21M13 18H21" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    // Annotations panel (owner 2026-11-23: it must not share the checklist
    // with another panel): a list led by a circle, a square and a triangle.
    // The suite's one Annotations glyph (SUITE-RULES, "One icon for one
    // thing"); Walkthru and Plot draw the same paths.
    annotations: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="5.5" cy="5.75" r="2.25" />
          <rect x="3.25" y="9.75" width="4.5" height="4.5" rx="0.5" />
          <path d="M5.5 16.5 7.9 20.75H3.1Z" />
          <path d="M11 6h9.5M11 12h9.5M11 18.5h9.5" />
        </g>
      </svg>
    ),
    // View options (rail, Nightly 'view-strip'): two sliders, the button
    // that slides out Paper, Thin PDF lines, Page grid, Snapping, Dark pages,
    // Hide marks and the comments-on-the-page filter.
    viewOptions: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 8h9M17 8h3M4 16h3M11 16h9" />
          <circle cx="15" cy="8" r="2" />
          <circle cx="9" cy="16" r="2" />
        </g>
      </svg>
    ),

    // Arrow icons
    chevronLeft: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M15 18L9 12L15 6" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    chevronRight: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M9 18L15 12L9 6" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    chevronDown: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d={CHEVRON_DOWN_PATH} stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    chevronUp: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M18 15L12 9L6 15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    /* PASS 7 (owner ruling, boards 8-15): the text tool's glyph is Lucide
       scan-text — lines of text inside a frame. It replaces the Lucide
       Case Sensitive "Aa", which read as a FONT control rather than as the
       group that draws a text box and a callout. Drawn at the house 1.5
       weight on the house 24 grid, like every other glyph in the set. */
    scanText: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 7V5a2 2 0 0 1 2-2h2" />
          <path d="M17 3h2a2 2 0 0 1 2 2v2" />
          <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
          <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
          <path d="M7 8h8" />
          <path d="M7 12h10" />
          <path d="M7 16h6" />
        </g>
      </svg>
    ),

    /* PASS 7 (boards 10, 15, 16): the three ARROW ENDS, Lucide move-right /
       move-horizontal / minus. They are one control's three values, so they are
       drawn to the same visual length (the shaft runs 2 -> 22 in all three) and
       at the house weight. `arrowEndsNone` below is the third of the set. */
    moveRight: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M18 8L22 12L18 16M2 12H22" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    moveHorizontal: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M18 8L22 12L18 16M6 8L2 12L6 16M2 12H22" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    /* The third of the set: an arrow with no head on either end. It is `minus`,
       drawn at the SET's length rather than at the general icon's - board 16
       draws all three ends at 2 -> 22, and the owner's ruling is "all the same
       length", so a 5 -> 19 rule beside two 2 -> 22 ones would read as a shorter
       line rather than as the same line with its heads taken off. `minus` itself
       is the app's decrement / zoom-out glyph and keeps its own length. */
    arrowEndsNone: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M2 12H22" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    /* PASS 7 (board 12): the six ALIGNMENTS on the text-formatting bar. Three
       rules of text, and which rule is short says which way the text is pushed
       (horizontal) or where the block sits in its box (vertical). Drawn exactly
       as board 12 draws them, at the house weight. */
    alignLeft: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M4 6H20M4 12H14M4 18H18" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    alignCenter: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M4 6H20M7 12H17M5 18H19" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    alignRight: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M4 6H20M10 12H20M6 18H20" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    alignTop: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M4 5H20M7 10H17M7 15H17" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    alignMiddle: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M4 12H20M7 7H17M7 17H17" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    alignBottom: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M4 19H20M7 14H17M7 9H17" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Owner 2026-10-22: the Cloud TOOL button (desktop Shape row, phone shape
    // rail, history rows) draws Hugeicons "Cloud" (MIT,
    // hugeicons.com/icon/cloud). The line-style menu keeps the scallop sample
    // below, since there it names a line style, not the tool. Like the
    // selection cursor, the Hugeicons ink runs 21.5 units wide, so it is
    // scaled 0.93 about the centre and stroked 1.61 (resolves to the house 1.5).
    shapeCloud: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g transform="translate(12 12) scale(0.93) translate(-12 -12)">
          <path d="M17.4776 10.0001C17.485 10 17.4925 10 17.5 10C19.9853 10 22 12.0147 22 14.5C22 16.9853 19.9853 19 17.5 19H7C4.23858 19 2 16.7614 2 14C2 11.4003 3.98398 9.26407 6.52042 9.0227M17.4776 10.0001C17.4924 9.83536 17.5 9.66856 17.5 9.5C17.5 6.46243 15.0376 4 12 4C9.12324 4 6.76233 6.20862 6.52042 9.0227M17.4776 10.0001C17.3753 11.1345 16.9286 12.1696 16.2428 13M6.52042 9.0227C6.67826 9.00768 6.83823 9 7 9C8.12582 9 9.16474 9.37209 10.0005 10" stroke={color} strokeWidth="1.61" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
    ),

    /* PASS 7 (board 15): the LINE-STYLE samples. Each one is the line it names,
       drawn across a 24x12 field so the menu row and the pill preview show the
       same drawing at two sizes. Cloud is the Drawboard-style scallop with three
       bumps, exactly as board 15 draws it. */
    lineSampleSolid: (size, color, style, className) => (
      <svg width={size} height={size / 2} viewBox="0 0 24 12" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M1 6H23" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    lineSampleDashed: (size, color, style, className) => (
      <svg width={size} height={size / 2} viewBox="0 0 24 12" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M1 6H6M9.5 6H14.5M18 6H23" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    lineSampleLongDash: (size, color, style, className) => (
      <svg width={size} height={size / 2} viewBox="0 0 24 12" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M1 6H9.5M14.5 6H23" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    // Nightly 'properties-panel': Expand menu (a card with a panel at its
    // right) and Collapse menu (the same card, panel shut).
    expandMenu: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <rect x="3.5" y="4.5" width="17" height="15" rx="1.67" stroke={color} strokeWidth="1.5" />
        <path d="M14 4.5V19.5" stroke={color} strokeWidth="1.5" />
        <path d="M16.5 9H18M16.5 12H18M16.5 15H18" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    // A drawer at the foot of the box, with an arrow up: a pinned tool's own
    // settings (KAL-1066).
    openDrawer: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <rect x="3.5" y="4" width="17" height="16" rx="1.78" stroke={color} strokeWidth="1.5" />
        <path d="M3.5 14.75H20.5" stroke={color} strokeWidth="1.5" />
        <path d="M9 10.75L12 7.75L15 10.75" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Nightly 'stamp-tool': a rubber stamp (handle, base, the mark under it).
    stamp: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M10 11V8.5a2 2 0 1 1 4 0V11" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <rect x="4.75" y="11" width="14.5" height="4.5" rx="0.5" stroke={color} strokeWidth="1.5" />
        <path d="M5.5 19H18.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    panelRight: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <rect x="3.5" y="4.5" width="17" height="15" rx="1.67" stroke={color} strokeWidth="1.5" />
        <path d="M14 4.5V19.5" stroke={color} strokeWidth="1.5" />
      </svg>
    ),

    // Nightly 'eraser-look': Drawboard's two eraser mode buttons, a whole
    // stroke (Full) and the same stroke broken up (Partial).
    eraserModeFull: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 15C6 8 9 7 12 12C15 17 18 16 21 9" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    eraserModePartial: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 15C6 8 9 7 12 12C15 17 18 16 21 9" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeDasharray="2 3" />
      </svg>
    ),

    lineSampleDashDot: (size, color, style, className) => (
      <svg width={size} height={size / 2} viewBox="0 0 24 12" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M1 6H7.5M11 6H11.5M15 6H21.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    lineSampleDotted: (size, color, style, className) => (
      <svg width={size} height={size / 2} viewBox="0 0 24 12" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M1 6H23" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeDasharray="1 4" />
      </svg>
    ),

    lineSampleCloud: (size, color, style, className) => (
      <svg width={size} height={size / 2} viewBox="0 0 24 12" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M1 10a2.75 2.75 0 0 1 5.5 0 2.75 2.75 0 0 1 5.5 0 2.75 2.75 0 0 1 5.5 0 2.75 2.75 0 0 1 5.5 0" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    /* PASS 7 (board 15): the ARROWHEAD samples — the head itself on the end of a
       shaft, so the menu says what it will draw instead of naming it. The filled
       heads are fill-drawn (Solid, Circle, Square); the rest are the house
       stroke. */
    arrowheadNone: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 12H21" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    arrowheadSolid: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 12H16" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M13 8L19 12L13 16Z" fill={color} stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    arrowheadOpen: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 12H21M15 7L21 12L15 17" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    arrowheadCircle: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 12H15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="18" cy="12" r="3" stroke={color} strokeWidth="1.5" />
      </svg>
    ),

    arrowheadSquare: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 12H15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="15" y="9" width="6" height="6" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    ),

    arrowheadBar: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 12H19M19 7.5V16.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    // Zoom icons
    minus: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M5 12H19" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    plus: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M12 5V19" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M5 12H19" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    // A page's menu (KAL-1076): each kind of new page has its own picture, where all four wore the plus. The page
    // with the plus over or under it, the page's size, a lined page, a file added, a drawing's older versions.
    pageAbove: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12a1.5 1.5 0 011.5-1.5h11A1.5 1.5 0 0119 12v8a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 015 20z" />
          <path d="M12 2v5.5" />
          <path d="M9.25 4.75h5.5" />
        </g>
      </svg>
    ),

    pageBelow: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 4a1.5 1.5 0 011.5-1.5h11A1.5 1.5 0 0119 4v8a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 015 12z" />
          <path d="M12 16.5V22" />
          <path d="M9.25 19.25h5.5" />
        </g>
      </svg>
    ),

    pageSize: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" />
          <path d="M14 15H9v-5" />
          <path d="M16 3h5v5" />
          <path d="M21 3L9 15" />
        </g>
      </svg>
    ),

    pageTemplate: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 4A1.5 1.5 0 016 2.5h12A1.5 1.5 0 0119.5 4v16a1.5 1.5 0 01-1.5 1.5H6A1.5 1.5 0 014.5 20z" />
          <path d="M8.5 8h7" />
          <path d="M8.5 12h7" />
          <path d="M8.5 16h7" />
        </g>
      </svg>
    ),

    filePlus: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14.5 2H6.5A1.5 1.5 0 005 3.5v17A1.5 1.5 0 006.5 22h11a1.5 1.5 0 001.5-1.5v-14z" />
          <path d="M14.5 2v4.5H19" />
          <path d="M12 11.5v6" />
          <path d="M9 14.5h6" />
        </g>
      </svg>
    ),

    fileVersions: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 22h1.5a1.5 1.5 0 001.5-1.5v-14L14.5 2h-8A1.5 1.5 0 005 3.5V7" />
          <path d="M14.5 2v4.5H19" />
          <path d="M13 16a5 5 0 11-10 0 5 5 0 0110 0z" />
          <path d="M8 13.5V16l1.75 1" />
        </g>
      </svg>
    ),

    // Page view icons
    pages: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 19" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <rect x="3" y="3" width="9" height="13" rx="1" stroke={color} strokeWidth="1.5" data-icon-source="hugeicons" />
        <rect x="12" y="3" width="9" height="13" rx="1" stroke={color} strokeWidth="1.5" data-icon-source="hugeicons" />
      </svg>
    ),

    // Annotation tool icons
    cursor: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M13 13l6 6" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Pen sub-tool. UX 2026-09-16: redrawn as stroke work on the 24 grid. The
    // old glyph was a filled outline of a nib, which meant the Draw sub-row held
    // one solid glyph (Pen) beside two stroked ones (Highlighter, Eraser) — the
    // same filled-vs-stroked break the owner called out on the Shapes row. Same
    // subject, same 1.5 weight, same round caps as the rest of the set.
    // The group scale keeps the ink inside the house optical margin (the nib runs
    // corner to corner, so at 1:1 it would touch all four edges of its box).
    pen: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g
          transform="translate(12 12) scale(0.93) translate(-11.9 -12.2)"
          fill="none"
          stroke={color}
          strokeWidth="1.61"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
          <path d="m15 5 4 4" />
        </g>
      </svg>
    ),

    // UX 2026-09-08: the Draw GROUP button (desktop top toolbar + phone tool bar)
    // shows Lucide's "square-pen" (lucide-static v1.43.0, ISC) — a pen writing on
    // a page, which reads as "markup tools" rather than as any one sub-tool. Its
    // sub-tools (Pen / Highlighter / Eraser) keep their own glyphs.
    // UX 2026-09-16: stroke width is the house 1.5, NOT Lucide's own 2. The old
    // comment defended 2 because the rest of the top-toolbar row was filled
    // artwork at mixed sizes; that row is now one stroked set at one size, so
    // Lucide's heavier weight made Draw the odd one out (measured 1.50px painted
    // against Pan's 1.25px in the same row).
    // UX 2026-09-07 rule still holds: no translateY nudge — this glyph is centred
    // on its own ink, like every other top-toolbar icon.
    drawGroup: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Tape (beta 'tape-tool'), owner 2026-11-13 ("your tape icon looks like
    // shit"): a roll of tape with a strip pulled off and a torn end, drawn in
    // the house style (24 grid, 1.5 stroke, round caps). The old diagonal
    // strip read as a bandage or a ruler.
    tape: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M9.5 19A7 7 0 1 1 16.5 12',
      'M9.5 14.75a2.75 2.75 0 1 0 0-5.5 2.75 2.75 0 0 0 0 5.5Z',
      'M9.5 19H21.5l-1.2-1.5 1.2-1.5-1.2-1.5 1.2-1.5H16.5V12',
    ]),

    eraser: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ ...style, transform: 'rotate(270deg)' }} className={className}>
        <g transform="rotate(-45 12 12)">
          <rect x="7" y="4" width="10" height="16" rx="1.11" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="7" y1="10" x2="17" y2="10" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
    ),

    // UX 2026-09-07: no optical nudge. The serif-T artwork is already symmetric
    // about the viewBox centre (ink spans y 3.25..20.75 of 24), so the old
    // translateY(2px) simply hung the T below the top-toolbar baseline. Removed
    // so this glyph shares the row's common centre line wherever it is reused.
    // UX 2026-09-16: the strokes are 1.25, not the house 1.5, because the whole
    // glyph sits in a scale(1.2) group — 1.25 x 1.2 resolves to exactly 1.5 on
    // the 24 grid. Before this, 1.5 x 1.2 painted 1.8 and the Text glyph read
    // heavier than everything beside it.
    text: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g transform="translate(12 12) scale(1.2) translate(-12 -12)">
          <polyline points="4 7 4 4 20 4 20 7" stroke={color} strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="9" y1="20" x2="15" y2="20" stroke={color} strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="12" y1="4" x2="12" y2="20" stroke={color} strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
    ),

    textBox: (size, color, style, className) => renderMaskIcon(textBoxIconUrl, size, color, style, className),


    callout: (size, color, style, className) => renderMaskIcon(calloutIconUrl, size, color, style, className),

    shapes: (size, color, style, className) => renderMaskIcon(shapesIconUrl, size, color, style, className),

    // 2026-09-16 (desktop sweep): the photo and video glyphs the Survey Marker
    // notes sheet used to hand-write as inline <svg>. Both drew at stroke 2 on a
    // 24 grid, so they painted a third heavier than every icon in the set, and
    // the video frame's rx was a flat 2 on a 12-unit side (a sixth) against the
    // set's ninth. Same shapes as before, on the house rules: ICON_STROKE_WIDTH,
    // iconCornerRadius(), and the video glyph inset to the 19.5-unit ink envelope
    // the Rectangle glyph sets (it used to span 21.5, so it read oversized).
    image: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="18" height="18" rx={iconCornerRadius(18)} />
          <circle cx="9" cy="9" r="2" />
          <path d="M21 15 17.5 11.5 6 21" />
        </g>
      </svg>
    ),

    // Nightly 'link-tool': the Hyperlink tool (two chain links).
    // The Page comment tool: the same speech bubble as in the computer's tool row (PinGlyphs.jsx) and in Walkthru.
    pagePin: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17h-8.5L6 20.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5Z" stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinejoin="round" />
      </svg>
    ),

    // Nightly 'properties-panel': Pin to side panel (a push pin).
    // Pinned tools (Lucide pin), in all three apps.
    pin: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style={style} className={className}>
        <path d="M12 17v5" />
        <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
      </svg>
    ),
    pushPin: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 4h6l-1 6 3 3H7l3-3-1-6Z" />
          <path d="M12 13v7" />
        </g>
      </svg>
    ),

    hyperlink: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
          <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
        </g>
      </svg>
    ),

    video: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="6.6" width="12.6" height="10.8" rx={iconCornerRadius(10.8)} />
          <path d="M21 8.4 15.6 12 21 15.6Z" />
        </g>
      </svg>
    ),

    // Survey media (owner 2026-10-01): Take photo, Record audio, and the
    // play mark on a video thumbnail.
    camera: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 8.5A1.5 1.5 0 0 1 4.5 7H7.5L9 4.5H15L16.5 7H19.5A1.5 1.5 0 0 1 21 8.5V18A1.5 1.5 0 0 1 19.5 19.5H4.5A1.5 1.5 0 0 1 3 18Z" />
          <circle cx="12" cy="13" r="3.5" />
        </g>
      </svg>
    ),

    mic: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 6A3 3 0 0 1 15 6V11A3 3 0 0 1 9 11Z" />
          <path d="M5.5 11A6.5 6.5 0 0 0 18.5 11M12 17.5V21" />
        </g>
      </svg>
    ),

    play: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M8 5.5V18.5L18.5 12Z" fill={color} stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinejoin="round" />
      </svg>
    ),

    // Pause a recording. The sides stand as wide as Play's triangle.
    pause: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M7 6.5A1 1 0 0 1 8 5.5H9.5A1 1 0 0 1 10.5 6.5V17.5A1 1 0 0 1 9.5 18.5H8A1 1 0 0 1 7 17.5ZM13.5 6.5A1 1 0 0 1 14.5 5.5H16A1 1 0 0 1 17 6.5V17.5A1 1 0 0 1 16 18.5H14.5A1 1 0 0 1 13.5 17.5Z" fill={color} />
      </svg>
    ),

    stop: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <rect x="7.5" y="7.5" width="9" height="9" rx="1" fill={color} stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinejoin="round" />
      </svg>
    ),

    // Survey note: add a photo, video or audio clip.
    paperclip: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M20 11.5L12 19.5A5 5 0 0 1 4.9 12.4L13.4 3.9A3.3 3.3 0 0 1 18.1 8.6L9.7 17A1.7 1.7 0 0 1 7.3 14.6L15 6.9" stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Shape icons.
    // Rectangle is the size reference for this row: an 18-unit box, so ink
    // including the stroke spans 19.5 of the 24 grid. It is also the corner
    // radius reference — rx 2 on an 18-unit box is ICON_CORNER_RADIUS_RATIO.
    rect: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </svg>
    ),

    // UX 2026-09-16: r 9.3, not 10. A circle has to overshoot a square of the
    // same optical size, but only by 2-4% (the rule shapes.svg already applies
    // to its own circle-and-square pair). At r 10 the ink ran 11% wider than
    // Rectangle's and the Ellipse plainly read as the bigger glyph in the row.
    // 9.3 puts outer ink at 20.1 against Rectangle's 19.5 — a 3.1% overshoot.
    ellipse: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <circle cx="12" cy="12" r="9.3" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </svg>
    ),

    // Shape tool: Polygon. UX 2026-09-16 — the owner-approved artwork (a closed
    // five-corner run with hollow vertex nodes) redrawn natively on the 24 grid.
    // Its vertices are the five node centres of the original 1156x1038 tracing,
    // scaled 0.89 about their own bounding box and centred on the grid, so the
    // shape is the owner's; only the drawing technique changed.
    //
    // Why it was redrawn: the tracing was a single FILLED path in a row of
    // stroked outlines. Its limbs measured 1.15 grid units against the row's
    // 1.5, its five node holes came out at five different sizes (1.75 to 1.85),
    // and being filled it could not share a stroke weight with anything. Now:
    // one 1.5 stroke, and nodes from the shared nodeCircle() so they match the
    // text-box glyph's handles exactly.
    //
    // Segments stop 2.0 units short of each node centre — the same trim the
    // owner's text-box asset uses, which lands the round cap on the ring's inner
    // edge so the run reads as continuous through the node.
    polygon: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g fill="none" stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12.77 5.41 7.85 6.64" />
          <path d="M5.67 9.12 5.01 14.74" />
          <path d="M6.7 17.25 11.66 18.57" />
          <path d="M14.93 17.6 17.89 14.32" />
          <path d="M18.24 11.09 15.7 6.66" />
        </g>
        {POLYGON_ICON_NODES.map(([cx, cy], i) => nodeCircle(`polygon-node-${i}`, cx, cy, color))}
      </svg>
    ),

    // Shape tool: Polyline. UX 2026-09-16 — the owner-approved 64-unit artwork
    // (an open four-point run with hollow circular vertices) redrawn natively on
    // the 24 grid: its four vertices scaled and centred, nothing re-posed.
    //
    // Why it was redrawn: it carried TWO stroke weights inside one glyph (3.5
    // segments and 2.2 rings inside a scale(0.4049) group, i.e. 1.42 and 0.89 on
    // the 24 grid), and its vertex rings came out 31% smaller than the text-box
    // glyph's handles, so the two never read as the same family. Now: one 1.5
    // stroke and the shared node circle.
    polyline: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g fill="none" stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round">
          <path d="M5.52 16.49 8.34 9.68" />
          <path d="M10.67 9.07 12.61 10.59" />
          <path d="M15.45 10.28 17.98 7.2" />
        </g>
        {POLYLINE_ICON_NODES.map(([cx, cy], i) => nodeCircle(`polyline-node-${i}`, cx, cy, color))}
      </svg>
    ),

    // Polyline "Curve" switch (Nightly, 2026-10-26): one smooth bend between
    // two corner rings, the Polyline glyph's own stroke and node circle.
    polylineCurve: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M6.2 15.4C9 6.5 15 17.5 17.8 8.6" fill="none" stroke={color} strokeWidth={ICON_STROKE_WIDTH} strokeLinecap="round" />
        {nodeCircle('polyline-curve-node-0', 5, 17.5, color)}
        {nodeCircle('polyline-curve-node-1', 19, 6.5, color)}
      </svg>
    ),

    // UX 2026-09-16: the diagonal now runs 3..21, the same span as the Rectangle
    // glyph's box, so Line and Arrow fill their buttons like their neighbours. On
    // the old 5..19 diagonal they measured 22% smaller than Rectangle and 30%
    // smaller than Ellipse in a row of identical buttons — the widest size break
    // in the app. The arrowhead legs keep their old half-the-span proportion.
    // Measure tools (Drawboard Measure group): Length = a dimension line with
    // end ticks, Area = a dashed square with a corner tick, Scale = a ruler.
    // Length (owner 2026-11-13 icon pass): Lucide "ruler-dimension-line"
    // (lucide-static 1.72.0, ISC) at the house 1.5 stroke.
    measureLength: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M2 8V4', 'M22 6H2', 'M22 8V4', 'M6 15v-3', 'M10 15v-3', 'M14 15v-3', 'M18 15v-3',
      'M4 12h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Z',
    ]),
    measureArea: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M4 4H20V20H4Z" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M8 16L16 8M8 12L12 8M12 16L16 12" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    // Perimeter: the outline itself, with a dot on each corner it runs through.
    measurePerimeter: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M12 3.5L20 9V18.5H4V9Z" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
        <circle cx="12" cy="3.5" r="1.5" fill={color} />
        <circle cx="20" cy="18.5" r="1.5" fill={color} />
        <circle cx="4" cy="18.5" r="1.5" fill={color} />
      </svg>
    ),
    // Wall area: a wall of bricks standing on the floor line, so it no longer
    // shares the Perimeter outline in the Measure menu.
    measureWallArea: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M5 5.5H19V19.5H5Z" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M5 10.2H19M5 14.8H19M12 5.5V10.2M8.5 10.2V14.8M15.5 10.2V14.8M12 14.8V19.5M2.5 19.5H21.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    // Volume: a box, so it no longer shares the Area square.
    measureVolume: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M4 9H15V20H4Z" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M4 9L9 4H20V15L15 20M15 9L20 4" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    // The Share menu's rows that have no logo (KAL-1001): Lucide printer,
    // file-down, file-archive, cloud-upload and package (ISC), the same picture
    // for the same row in all three apps.
    printer: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2', 'M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6',
      'M7 14h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1Z',
    ]),
    fileDown: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      SHARE_FILE, SHARE_FILE_FOLD, 'M12 18v-6', 'm9 15 3 3 3-3',
    ]),
    fileArchive: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      SHARE_FILE, SHARE_FILE_FOLD, 'M10 7h.01', 'M10 11h.01', 'M10 15h.01', 'M10 19h.01',
    ]),
    cloudUpload: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M12 13v8', 'M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242', 'm8 17 4-4 4 4',
    ]),
    package: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z',
      'M12 22V12', 'm3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7', 'm7.5 4.27 9 5.15',
    ]),
    // Page scale / calibrate: Lucide "drafting-compass" (ISC), Drawboard's
    // Calibrate. Owner 2026-11-26 (icons "inconsistent"): it was the Lucide
    // ruler, the same glyph as the Draw row's Ruler, so two tools shared one
    // icon.
    measureScale: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'm12.99 6.74 1.93 3.44', 'M19.136 12a10 10 0 0 1-14.271 0', 'm21 21-2.16-3.84', 'm3 21 8.02-14.26',
      'M12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
    ]),
    // Polylength: a stepped run with the Length glyph's end ticks. It borrowed
    // the Polyline tool's glyph (owner 2026-11-26: one icon per thing).
    measurePolylength: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M4 19V11h8v4h8V5', 'M2 19h4', 'M18 5h4',
    ]),
    // The Insert group button (Nightly 'tool-groups-five'): Lucide
    // "circle-plus" (ISC), as Drawboard's Insert.
    insertGroup: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M8 12h8', 'M12 8v8',
    ]),
    // The Measure group button (owner 2026-11-13: "use hugeicons ... tape"):
    // Hugeicons "tape-measure" (@hugeicons/core-free-icons 4.4.0, MIT), drawn
    // at its own 1.5 stroke on the 24 grid.
    tapeMeasure: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M5 9.97873C5 11.095 6.79086 12 9 12V9.97873C9 8.98454 9 8.48745 8.60252 8.18419C8.20504 7.88092 7.811 7.99435 7.02292 8.22121C5.81469 8.56902 5 9.2258 5 9.97873Z',
      'M16 8.5C16 10.433 12.866 12 9 12C5.13401 12 2 10.433 2 8.5C2 6.567 5.13401 5 9 5C12.866 5 16 6.567 16 8.5Z',
      'M2 9V15.6667C2 17.5076 5.13401 19 9 19H20C20.9428 19 21.4142 19 21.7071 18.7071C22 18.4142 22 17.9428 22 17V14C22 13.0572 22 12.5858 21.7071 12.2929C21.4142 12 20.9428 12 20 12H9',
      'M18 19V17M14 19V17M10 19V17M6 18.5V16.5',
    ]),
    // Signature tool: Lucide "signature" (ISC). It used to borrow the Pen glyph,
    // so Pen and Signature looked like the same tool.
    signature: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'm21 17-2.156-1.868A.5.5 0 0 0 18 15.5v.5a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1c0-2.545-3.991-3.97-8.5-4a1 1 0 0 0 0 5c4.153 0 4.745-11.295 5.708-13.5a2.5 2.5 0 1 1 3.31 3.284',
      'M3 21h18',
    ]),
    // Snapshot tool: Tabler "capture" (MIT): a lens inside crop corners. It
    // used to borrow the Take photo camera.
    snapshot: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M4 8v-2a2 2 0 0 1 2 -2h2', 'M4 16v2a2 2 0 0 0 2 2h2', 'M16 4h2a2 2 0 0 1 2 2v2', 'M16 20h2a2 2 0 0 0 2 -2v-2',
      'M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
    ]),
    // Text group drag tools (Drawboard Review: Text highlight, Underline,
    // Squiggle, Strikethrough). Stroked, so they sit in the tool row with the
    // rest; the selection bar keeps its filled letterforms.
    // Owner 2026-12-08: Highlight and Redact went back to the drawings they
    // had (Highlight a T cut out of a slanted marker block, Redact a letter
    // under a bar), in the same 4-20 band as the U and S letters beside them,
    // so the five read as one set. The block is solid (the T an even-odd
    // hole, no mask id to clash) so it never reads as the Text box's T.
    textHighlightTool: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path
          fill={color}
          fillRule="evenodd"
          d="M7.1 3.25h13.1a1.75 1.75 0 0 1 1.7 2.13l-3.1 14a1.75 1.75 0 0 1-1.7 1.37H4a1.75 1.75 0 0 1-1.7-2.13l3.1-14A1.75 1.75 0 0 1 7.1 3.25Z M8.15 7.75h8.1v1.5h-3.3v7.5h-1.5v-7.5h-3.3Z"
        />
      </svg>
    ),
    textUnderlineTool: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M6 4v6a6 6 0 0 0 12 0V4', 'M4 20h16',
    ]),
    textSquiggleTool: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M7 3.5v6a5 5 0 0 0 10 0v-6',
      'M3.5 19.5c1.5-1.5 2.75-1.5 4.25 0s2.75 1.5 4.25 0 2.75-1.5 4.25 0 2.75 1.5 4.25 0',
    ]),
    textStrikeTool: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M16 4H9a3 3 0 0 0-2.83 4', 'M14 12a4 4 0 0 1 0 8H6', 'M4 12h16',
    ]),
    textRedactTool: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M5.5 20 12 4l6.5 16',
      'M4 13h16',
    ]),
    // Redact area (Drawboard Review > Redaction): Lucide "scan" corners (ISC) round a solid box.
    areaRedactTool: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M3 7V5a2 2 0 0 1 2-2h2', 'M17 3h2a2 2 0 0 1 2 2v2', 'M21 17v2a2 2 0 0 1-2 2h-2', 'M7 21H5a2 2 0 0 1-2-2v-2',
      { d: 'M7.5 9h9v6h-9z', fill: true },
    ]),
    // Ruler (Drawboard Draw > Ruler): Lucide "ruler" (ISC).
    ruler: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z',
      'm14.5 12.5 2-2', 'm11.5 9.5 2-2', 'm8.5 6.5 2-2', 'm17.5 15.5 2-2',
    ]),
    // Remove text marks (Drawboard Review > Remove): Lucide "remove-formatting" (ISC).
    textRemoveTool: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M4 7V4h16v3', 'M5 20h6', 'M13 4 8 20', 'm15 15 5 5', 'm20 15-5 5',
    ]),
    // Laser pointer (Drawboard Free-form > Laser pointer): a lit dot at the
    // end of a fading dotted trail.
    laser: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      { d: 'M3.5 20c3-1 4.5-4 6.5-7s4-4.5 6-4.5', dash: '0.1 3' },
      { d: 'M17.5 9.25a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5Z', fill: true },
      'M17.5 1.75v.5', 'M22.25 7h-.5', 'M20.85 3.65l-.35.35', 'M20.85 10.35l-.35-.35', 'M14.15 3.65l.35.35',
    ]),
    // Note (Drawboard Insert > Note): Lucide "sticky-note" (ISC).
    stickyNote: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z',
      'M15 3v5a1 1 0 0 0 1 1h5',
    ]),
    // Angle (Drawboard's protractor): Lucide "angle" (ISC).
    measureAngle: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M3 3v16a2 2 0 0 0 2 2h16', 'M3 11a10 10 0 0 1 10 10',
    ]),
    // Equation (Drawboard Insert > Equation): Lucide "radical" (ISC).
    equation: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M3 12h3.28a1 1 0 0 1 .948.684l2.298 7.934a.5.5 0 0 0 .96-.044L13.82 4.771A1 1 0 0 1 14.792 4H21',
    ]),
    // Hatch fill (Drawboard hatch patterns): Tabler "texture" (MIT).
    // Nightly 'audio-note': Lucide audio-lines (ISC).
    audioNote: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M2 10v3', 'M6 6v11', 'M10 3v18', 'M14 8v7', 'M18 5v13', 'M22 10v3',
    ]),
    // Nightly 'hatch-fill': the pattern choices in the properties panel.
    hatchDiagonal: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      HATCH_BOX, ...HATCH_LINES['diagonal'],
    ]),
    hatchBackDiagonal: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      HATCH_BOX, ...HATCH_LINES['back-diagonal'],
    ]),
    hatchCross: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      HATCH_BOX, ...HATCH_LINES['crosshatch'],
    ]),
    hatchHorizontal: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      HATCH_BOX, ...HATCH_LINES['horizontal'],
    ]),
    hatchVertical: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      HATCH_BOX, ...HATCH_LINES['vertical'],
    ]),
    hatchGrid: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      HATCH_BOX, ...HATCH_LINES['grid'],
    ]),
    hatch: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M6 3l-3 3', 'M21 18l-3 3', 'M11 3l-8 8', 'M16 3l-13 13', 'M21 3l-18 18', 'M21 8l-13 13', 'M21 13l-8 8',
    ]),
    line: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <line x1="3" y1="21" x2="21" y2="3" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    arrow: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <line x1="3" y1="21" x2="21" y2="3" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12 3h9v9" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    counter: (size, color, style, className) => renderMaskIcon(counterIconUrl, size, color, style, className),

    note: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M14 2H6C5.46957 2 4.96086 2.21071 4.58579 2.58579C4.21071 2.96086 4 3.46957 4 4V20C4 20.5304 4.21071 21.0391 4.58579 21.4142C4.96086 21.7893 5.46957 22 6 22H18C18.5304 22 19.0391 21.7893 19.4142 21.4142C19.7893 21.0391 20 20.5304 20 20V8L14 2Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <path d="M14 2V8H20" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M8 13H16" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M8 17H12" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    // Settings icon
    settings: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill={color} xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path fillRule="evenodd" clipRule="evenodd" d="M12 8.25C9.92894 8.25 8.25 9.92893 8.25 12C8.25 14.0711 9.92894 15.75 12 15.75C14.0711 15.75 15.75 14.0711 15.75 12C15.75 9.92893 14.0711 8.25 12 8.25ZM9.75 12C9.75 10.7574 10.7574 9.75 12 9.75C13.2426 9.75 14.25 10.7574 14.25 12C14.25 13.2426 13.2426 14.25 12 14.25C10.7574 14.25 9.75 13.2426 9.75 12Z" />
        <path fillRule="evenodd" clipRule="evenodd" d="M11.9747 1.25C11.5303 1.24999 11.1592 1.24999 10.8546 1.27077C10.5375 1.29241 10.238 1.33905 9.94761 1.45933C9.27379 1.73844 8.73843 2.27379 8.45932 2.94762C8.31402 3.29842 8.27467 3.66812 8.25964 4.06996C8.24756 4.39299 8.08454 4.66251 7.84395 4.80141C7.60337 4.94031 7.28845 4.94673 7.00266 4.79568C6.64714 4.60777 6.30729 4.45699 5.93083 4.40743C5.20773 4.31223 4.47642 4.50819 3.89779 4.95219C3.64843 5.14353 3.45827 5.3796 3.28099 5.6434C3.11068 5.89681 2.92517 6.21815 2.70294 6.60307L2.67769 6.64681C2.45545 7.03172 2.26993 7.35304 2.13562 7.62723C1.99581 7.91267 1.88644 8.19539 1.84541 8.50701C1.75021 9.23012 1.94617 9.96142 2.39016 10.5401C2.62128 10.8412 2.92173 11.0602 3.26217 11.2741C3.53595 11.4461 3.68788 11.7221 3.68786 12C3.68785 12.2778 3.53592 12.5538 3.26217 12.7258C2.92169 12.9397 2.62121 13.1587 2.39007 13.4599C1.94607 14.0385 1.75012 14.7698 1.84531 15.4929C1.88634 15.8045 1.99571 16.0873 2.13552 16.3727C2.26983 16.6469 2.45535 16.9682 2.67758 17.3531L2.70284 17.3969C2.92507 17.7818 3.11058 18.1031 3.28089 18.3565C3.45817 18.6203 3.64833 18.8564 3.89769 19.0477C4.47632 19.4917 5.20763 19.6877 5.93073 19.5925C6.30717 19.5429 6.647 19.3922 7.0025 19.2043C7.28833 19.0532 7.60329 19.0596 7.8439 19.1986C8.08452 19.3375 8.24756 19.607 8.25964 19.9301C8.27467 20.3319 8.31403 20.7016 8.45932 21.0524C8.73843 21.7262 9.27379 22.2616 9.94761 22.5407C10.238 22.661 10.5375 22.7076 10.8546 22.7292C11.1592 22.75 11.5303 22.75 11.9747 22.75H12.0252C12.4697 22.75 12.8407 22.75 13.1454 22.7292C13.4625 22.7076 13.762 22.661 14.0524 22.5407C14.7262 22.2616 15.2616 21.7262 15.5407 21.0524C15.686 20.7016 15.7253 20.3319 15.7403 19.93C15.7524 19.607 15.9154 19.3375 16.156 19.1985C16.3966 19.0596 16.7116 19.0532 16.9974 19.2042C17.3529 19.3921 17.6927 19.5429 18.0692 19.5924C18.7923 19.6876 19.5236 19.4917 20.1022 19.0477C20.3516 18.8563 20.5417 18.6203 20.719 18.3565C20.8893 18.1031 21.0748 17.7818 21.297 17.3969L21.3223 17.3531C21.5445 16.9682 21.7301 16.6468 21.8644 16.3726C22.0042 16.0872 22.1135 15.8045 22.1546 15.4929C22.2498 14.7697 22.0538 14.0384 21.6098 13.4598C21.3787 13.1586 21.0782 12.9397 20.7378 12.7258C20.464 12.5538 20.3121 12.2778 20.3121 11.9999C20.3121 11.7221 20.464 11.4462 20.7377 11.2742C21.0783 11.0603 21.3788 10.8414 21.6099 10.5401C22.0539 9.96149 22.2499 9.23019 22.1547 8.50708C22.1136 8.19546 22.0043 7.91274 21.8645 7.6273C21.7302 7.35313 21.5447 7.03183 21.3224 6.64695L21.2972 6.60318C21.0749 6.21825 20.8894 5.89688 20.7191 5.64347C20.5418 5.37967 20.3517 5.1436 20.1023 4.95225C19.5237 4.50826 18.7924 4.3123 18.0692 4.4075C17.6928 4.45706 17.353 4.60782 16.9975 4.79572C16.7117 4.94679 16.3967 4.94036 16.1561 4.80144C15.9155 4.66253 15.7524 4.39297 15.7403 4.06991C15.7253 3.66808 15.686 3.2984 15.5407 2.94762C15.2616 2.27379 14.7262 1.73844 14.0524 1.45933C13.762 1.33905 13.4625 1.29241 13.1454 1.27077C12.8407 1.24999 12.4697 1.24999 12.0252 1.25H11.9747ZM10.5216 2.84515C10.5988 2.81319 10.716 2.78372 10.9567 2.76729C11.2042 2.75041 11.5238 2.75 12 2.75C12.4762 2.75 12.7958 2.75041 13.0432 2.76729C13.284 2.78372 13.4012 2.81319 13.4783 2.84515C13.7846 2.97202 14.028 3.21536 14.1548 3.52165C14.1949 3.61826 14.228 3.76887 14.2414 4.12597C14.271 4.91835 14.68 5.68129 15.4061 6.10048C16.1321 6.51968 16.9974 6.4924 17.6984 6.12188C18.0143 5.9549 18.1614 5.90832 18.265 5.89467C18.5937 5.8514 18.9261 5.94047 19.1891 6.14228C19.2554 6.19312 19.3395 6.27989 19.4741 6.48016C19.6125 6.68603 19.7726 6.9626 20.0107 7.375C20.2488 7.78741 20.4083 8.06438 20.5174 8.28713C20.6235 8.50382 20.6566 8.62007 20.6675 8.70287C20.7108 9.03155 20.6217 9.36397 20.4199 9.62698C20.3562 9.70995 20.2424 9.81399 19.9397 10.0041C19.2684 10.426 18.8122 11.1616 18.8121 11.9999C18.8121 12.8383 19.2683 13.574 19.9397 13.9959C20.2423 14.186 20.3561 14.29 20.4198 14.373C20.6216 14.636 20.7107 14.9684 20.6674 15.2971C20.6565 15.3799 20.6234 15.4961 20.5173 15.7128C20.4082 15.9355 20.2487 16.2125 20.0106 16.6249C19.7725 17.0373 19.6124 17.3139 19.474 17.5198C19.3394 17.72 19.2553 17.8068 19.189 17.8576C18.926 18.0595 18.5936 18.1485 18.2649 18.1053C18.1613 18.0916 18.0142 18.045 17.6983 17.8781C16.9973 17.5075 16.132 17.4803 15.4059 17.8995C14.68 18.3187 14.271 19.0816 14.2414 19.874C14.228 20.2311 14.1949 20.3817 14.1548 20.4784C14.028 20.7846 13.7846 21.028 13.4783 21.1549C13.4012 21.1868 13.284 21.2163 13.0432 21.2327C12.7958 21.2496 12.4762 21.25 12 21.25C11.5238 21.25 11.2042 21.2496 10.9567 21.2327C10.716 21.2163 10.5988 21.1868 10.5216 21.1549C10.2154 21.028 9.97201 20.7846 9.84514 20.4784C9.80512 20.3817 9.77195 20.2311 9.75859 19.874C9.72896 19.0817 9.31997 18.3187 8.5939 17.8995C7.86784 17.4803 7.00262 17.5076 6.30158 17.8781C5.98565 18.0451 5.83863 18.0917 5.73495 18.1053C5.40626 18.1486 5.07385 18.0595 4.81084 17.8577C4.74458 17.8069 4.66045 17.7201 4.52586 17.5198C4.38751 17.314 4.22736 17.0374 3.98926 16.625C3.75115 16.2126 3.59171 15.9356 3.4826 15.7129C3.37646 15.4962 3.34338 15.3799 3.33248 15.2971C3.28921 14.9684 3.37828 14.636 3.5801 14.373C3.64376 14.2901 3.75761 14.186 4.0602 13.9959C4.73158 13.5741 5.18782 12.8384 5.18786 12.0001C5.18791 11.1616 4.73165 10.4259 4.06021 10.004C3.75769 9.81389 3.64385 9.70987 3.58019 9.62691C3.37838 9.3639 3.28931 9.03149 3.33258 8.7028C3.34348 8.62001 3.37656 8.50375 3.4827 8.28707C3.59181 8.06431 3.75125 7.78734 3.98935 7.37493C4.22746 6.96253 4.3876 6.68596 4.52596 6.48009C4.66055 6.27983 4.74468 6.19305 4.81093 6.14222C5.07395 5.9404 5.40636 5.85133 5.73504 5.8946C5.83873 5.90825 5.98576 5.95483 6.30173 6.12184C7.00273 6.49235 7.86791 6.51962 8.59394 6.10045C9.31998 5.68128 9.72896 4.91837 9.75859 4.12602C9.77195 3.76889 9.80512 3.61827 9.84514 3.52165C9.97201 3.21536 10.2154 2.97202 10.5216 2.84515Z" />
      </svg>
    ),

    // Survey icon — the 2026-08-30 mark re-derived onto the 24 grid at the
    // icon set's own 1.5 stroke (two bars; four ticks inside the ring). Not the
    // brand 48-weight proportions — this must sit beside its rail siblings.
    //
    // UX 2026-09-17 (owner: "make Survey and Spaces match — same box, same ink
    // extent within 1px, house stroke"). Survey and Spaces (`layers`) sit at
    // opposite ends of the phone's bottom dock as two identical 30px circles,
    // so any size difference between the marks is unmissable. This one was
    // drawn to a smaller box than the rest of the set: r 9 put its ink at 19.5
    // of the 24 grid where layers, Text and the shapes glyphs are 20.5-21.5, so
    // at the shared 17px dock glyph it read ~9% small and ~14% light (rasterised
    // ink coverage 20.58% against Spaces' 23.83%) — and a circle needs a few
    // percent MORE than an edge-filling diamond to read the same size, so it
    // looked worse than it measured. r 10 puts the ink box at exactly 21.5,
    // matching layers; the two bars widen with it so the mark scales rather
    // than just its ring. The ticks stay: their round caps still land inside
    // the ring's stroke band (the band is 1.25..2.75 at the top, the cap reaches
    // 2.65), so they read as touching the ring exactly as before.
    // Pinned by tests/dockGlyphParity.test.mjs.
    survey: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.5" fill="none" />
        <path d="M12 3.4V5.4" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M12 18.6V20.6" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M3.4 12H5.4" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M18.6 12H20.6" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M7.7 9.8H15.8" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
        <path d="M7.7 14.2H13.2" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),

    // Bookmark icon
    bookmark: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M19 21L12 16L5 21V5C5 4.46957 5.21071 3.96086 5.58579 3.58579C5.96086 3.21071 6.46957 3 7 3H17C17.5304 3 18.0391 3.21071 18.4142 3.58579C18.7893 3.96086 19 4.46957 19 5V21Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </svg>
    ),

    // Duplicate — Lucide "copy-plus" (lucide-static v1.49.0, ISC). Owner
    // 2026-10-01: the page actions (Cut / Copy / Paste / Duplicate / Rotate /
    // Mirror / Reset) show the Lucide glyphs everywhere; see the note above
    // `scissors` for the two house adjustments (stroke 1.5, rect rx ratio).
    duplicate: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <line x1="15" x2="15" y1="12" y2="18" />
          <line x1="12" x2="18" y1="15" y2="15" />
          <rect width="14" height="14" x="8" y="8" rx="1.56" ry="1.56" />
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
        </g>
      </svg>
    ),

    // Rename/Edit icon
    edit: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M11 4H4C3.46957 4 2.96086 4.21071 2.58579 4.58579C2.21071 4.96086 2 5.46957 2 6V20C2 20.5304 2.21071 21.0391 2.58579 21.4142C2.96086 21.7893 3.46957 22 4 22H18C18.5304 22 19.0391 21.7893 19.4142 21.4142C19.7893 21.0391 20 20.5304 20 20V13" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M18.5 2.5C18.8978 2.10217 19.4374 1.87868 20 1.87868C20.5626 1.87868 21.1022 2.10217 21.5 2.5C21.8978 2.89782 22.1213 3.43739 22.1213 4C22.1213 4.56261 21.8978 5.10217 21.5 5.5L12 15L8 16L9 12L18.5 2.5Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // Trash/Delete icon
    trash: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 6H5H21" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M8 6V4C8 3.46957 8.21071 2.96086 8.58579 2.58579C8.96086 2.21071 9.46957 2 10 2H14C14.5304 2 15.0391 2.21071 15.4142 2.58579C15.7893 2.96086 16 3.46957 16 4V6M19 6V20C19 20.5304 18.7893 21.0391 18.4142 21.4142C18.0391 21.7893 17.5304 22 17 22H7C6.46957 22 5.96086 21.7893 5.58579 21.4142C5.21071 21.0391 5 20.5304 5 20V6H19Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <path d="M10 11V17" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M14 11V17" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),

    // More options menu icon
    more: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <circle cx="12" cy="5" r="1.5" fill={color} />
        <circle cx="12" cy="12" r="1.5" fill={color} />
        <circle cx="12" cy="19" r="1.5" fill={color} />
      </svg>
    ),

    // w42 (2026-09-26): the desktop tool bar's More (⋯) button — the same
    // three level dots the phone strip's "..." draws, as a shared icon.
    moreHorizontal: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <circle cx="5" cy="12" r="1.6" fill={color} />
        <circle cx="12" cy="12" r="1.6" fill={color} />
        <circle cx="19" cy="12" r="1.6" fill={color} />
      </svg>
    ),

    // Grip/Drag handle icon
    grip: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <circle cx="9" cy="5" r="1.5" fill={color} />
        <circle cx="15" cy="5" r="1.5" fill={color} />
        <circle cx="9" cy="12" r="1.5" fill={color} />
        <circle cx="15" cy="12" r="1.5" fill={color} />
        <circle cx="9" cy="19" r="1.5" fill={color} />
        <circle cx="15" cy="19" r="1.5" fill={color} />
      </svg>
    ),

    // Home icon
    home: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M3 12L5 10M5 10L12 3L19 10M5 10V20C5 20.5304 5.21071 21.0391 5.58579 21.4142C5.96086 21.7893 6.46957 22 7 22H9M19 10L21 12M19 10V20C19 20.5304 18.7893 21.0391 18.4142 21.4142C18.0391 21.7893 17.5304 22 17 22H15M9 22C9.53043 22 10.0391 21.7893 10.4142 21.4142C10.7893 21.0391 11 20.5304 11 20V16C11 15.4696 11.2107 14.9609 11.5858 14.5858C11.9609 14.2107 12.4696 14 13 14H15C15.5304 14 16.0391 14.2107 16.4142 14.5858C16.7893 14.9609 17 15.4696 17 16V20C17 20.5304 17.2107 21.0391 17.5858 21.4142C17.9609 21.7893 18.4696 22 19 22H9Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </svg>
    ),

    // Home tab icon — CC0 source: https://www.svgrepo.com/svg/504469/house
    homeTab: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 192 192" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M41.733 160.134v-59.2H21.999L96 31.865l74 69.067h-19.733v59.201H110.8v-44.4H81.2v44.4z" stroke={color} strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" strokeMiterlimit="5" fill="none" />
      </svg>
    ),

    // Cut / Copy / Paste / Rotate / Mirror / Reset — owner 2026-10-01: the
    // Lucide glyphs (lucide-static v1.49.0, ISC) everywhere these actions are
    // offered, phone and desktop. Geometry is Lucide's own, verbatim, on its
    // 24 grid with round caps and joins; the stroke is the house 1.5 rather
    // than Lucide's 2 (the 2026-09-16 one-weight ruling at the top of this
    // file, enforced by tests/iconSetConsistency.test.mjs), and a <rect>'s rx
    // is the house ninth of its shorter side (copy 2 -> 1.56, the clipboard
    // clip 1 -> 0.44; same test). Paths are untouched.

    // Cut — Lucide "scissors".
    scissors: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="6" cy="6" r="3" />
          <path d="M8.12 8.12 12 12" />
          <path d="M20 4 8.12 15.88" />
          <circle cx="6" cy="18" r="3" />
          <path d="M14.8 14.8 20 20" />
        </g>
      </svg>
    ),

    // Copy — Lucide "copy".
    copy: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect width="14" height="14" x="8" y="8" rx="1.56" ry="1.56" />
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
        </g>
      </svg>
    ),

    // Move to — PROVISIONAL (owner 2026-10-02 is still choosing the final
    // glyph). Copy's two sheets with the back sheet dashed (it leaves) and an
    // arrow into the front one. Every Move button reads this one renderer, so
    // swapping the artwork is an edit to these three paths only.
    moveTo: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" strokeDasharray="1.5 3" />
          <rect width="14" height="14" x="8" y="8" rx="1.56" ry="1.56" />
          <path d="M11.5 15h6.5M15.5 12l3 3-3 3" />
        </g>
      </svg>
    ),

    // Copy to — Move to with the back sheet solid: the one you copy stays.
    copyTo: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
          <rect width="14" height="14" x="8" y="8" rx="1.56" ry="1.56" />
          <path d="M11.5 15h6.5M15.5 12l3 3-3 3" />
        </g>
      </svg>
    ),

    // Paste — Lucide "clipboard".
    paste: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <rect width="8" height="4" x="8" y="2" rx="0.44" ry="0.44" />
          <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
        </g>
      </svg>
    ),

    // Rotate — Lucide "refresh-cw".
    rotate: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
          <path d="M21 3v5h-5" />
          <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
          <path d="M8 16H3v5" />
        </g>
      </svg>
    ),

    // Mirror horizontally — Lucide "triangles-centerline-dashed-vertical"
    // (two triangles facing each other across a dashed vertical axis).
    // Lucide group / ungroup: marks tied together, and let go.
    group: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M3 7V5c0-1.1.9-2 2-2h2', 'M17 3h2c1.1 0 2 .9 2 2v2', 'M21 17v2c0 1.1-.9 2-2 2h-2', 'M7 21H5c-1.1 0-2-.9-2-2v-2',
      'M8 7h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z',
      'M11 12v4a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-3a1 1 0 0 0-1-1h-2',
    ]),
    // Arrange, the stacking order (Lucide bring-to-front). It wore the Layers
    // stack, so Arrange and Move to layer read the same on one menu (KAL-1018).
    arrange: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M10 8h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z',
      'M4 10a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2',
      'M14 20a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2',
    ]),
    ungroup: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M6 4h6a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z',
      'M12 14h6a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z',
    ]),
    flipHorizontal: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 14v2" />
          <path d="M12 20v2" />
          <path d="M12 2v2" />
          <path d="M12 8v2" />
          <path d="M20.288 16.703A1 1 0 0022 16V8a1 1 0 00-1.712-.703l-3.99 3.991a1 1 0 00-.001 1.424z" />
          <path d="M3.712 16.703A1 1 0 012 16V8a1 1 0 011.712-.703l3.99 3.991a1 1 0 01.001 1.424z" />
        </g>
      </svg>
    ),

    // Mirror vertically — Lucide "triangles-centerline-dashed-horizontal".
    flipVertical: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 12H8" />
          <path d="M16 12h-2" />
          <path d="M22 12h-2" />
          <path d="M4 12H2" />
          <path d="M7.298 20.288A1 1 0 008 22h8a1 1 0 00.703-1.712l-3.991-3.99a1 1 0 00-1.424-.001z" />
          <path d="M7.298 3.712A1 1 0 018 2h8a1 1 0 01.703 1.712l-3.991 3.99a1 1 0 01-1.424.001z" />
        </g>
      </svg>
    ),

    // Reset — Lucide "rotate-cw-fading-clock" turned to run COUNTER-clockwise
    // (owner 2026-10-01: reset winds the page back). Every path except the
    // clock hands is mirrored about the vertical centre line x = 12 (x -> 24-x,
    // relative dx negated, arc sweep flags flipped), so the arrowhead now
    // points back from 12 o'clock towards 10 o'clock and the fading dashes run
    // down the left. The hands "M12 7v5l4 2" are Lucide's, untouched.
    reset: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3a9.75 9.75 0 0 0-6.74 2.74" />
          <path d="M5.26 5.74 3 8" />
          <path d="M3 8V3" />
          <path d="M16.5 19.794c6-3.464 6-12.124 0-15.588" />
          <path d="M16.5 4.206A9 9 0 0 0 12 3" />
          <path d="M12 7v5l4 2" />
          <path d="M10 20.775A9 9 0 0 0 12 21" />
          <path d="M5 17.656a9 9 0 0 0 1.5 1.456" />
          <path d="M3 12a9 9 0 0 0 .228 2" />
          <path d="M3 8h5" />
        </g>
      </svg>
    ),
    // Undo icon
    //
    // UX 2026-09-17 (desktop sweep): the arrow is drawn off-centre on the 24
    // grid and then mirrored by the CSS transform below, which put its ink LOW
    // in the button - the two leftmost controls in the viewer's top row read as
    // sitting under the tool group beside them. Measured at 1440x900 in a 34px
    // button with an 18px glyph: ink centre 1.13px below the button's centre,
    // against Draw at -0.37 and Export at 0.00 in the same row - a 1.5px
    // disagreement between neighbours.
    // The paths' own ink (including half the stroke) spans x 2.25..20.75 and
    // y 1.25..19.75, so its centre is 11.5, 10.5 where the grid's is 12, 12.
    // The <g> translate is exactly that difference. It is applied in the glyph's
    // own coordinates, BEFORE the mirror, and a mark centred on the grid stays
    // centred under any flip about that centre - so both arrows now sit on the
    // row's centre line whichever way they point.
    undo: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ ...style, transform: 'rotate(180deg) scaleX(-1)' }} className={className}>
        <g transform="translate(0.5 1.5)">
          <path d="M9 14H14C17.3137 14 20 11.3137 20 8C20 4.68629 17.3137 2 14 2H9" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M9 14V19L3 14L9 9V14Z" fill={color} stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
    ),

    // UX: history arrows must mirror, not rotate; keep the flip here for every
    // surface. The translate is the mirror image of undo's, for the same reason
    // (this mark's ink centre is 12.5, 10.5 on the grid).
    redo: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ ...style, transform: 'rotate(180deg) scaleX(-1)' }} className={className}>
        <g transform="translate(-0.5 1.5)">
          <path d="M15 14H10C6.68629 14 4 11.3137 4 8C4 4.68629 6.68629 2 10 2H15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M15 14V19L21 14L15 9V14Z" fill={color} stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
    ),

    // Mobile viewer history icons match lucide Undo2 / Redo2 from the
    // preserved native viewer without changing the desktop history glyphs.
    undo2: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M9 14L5 10L9 6" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M5 10H16C18.2091 10 20 11.7909 20 14C20 16.2091 18.2091 18 16 18H15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    redo2: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className}>
        <path d="M15 14L19 10L15 6" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M19 10H8C5.79086 10 4 11.7909 4 14C4 16.2091 5.79086 18 8 18H9" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    // UX 2026-09-17 (owner, phone build: "Bold, italics, underline and
    // strikethrough don't look centred in their buttons"). These four used to
    // pass a per-icon width - 0.8, 0.66, 0.89, 1.04 of the requested size - to
    // stop `mask-size: contain` letterboxing a non-square asset. That gave the
    // row four different glyph boxes AND four different optical sizes: measured
    // at STRIP_GLYPH 14 the ink came out 12.05, 9.89, 11.35 and 10.95 px tall,
    // a 22% spread, and italic's ink sat 0.42px right of its own box because the
    // slanted stroke is not centred in a letterform's bounds.
    // The four assets are now normalised onto the house 24 grid - square
    // viewBox, ink centred on (12, 12), ink exactly 20 units tall - so a square
    // box is the correct box and one `size` serves all four: one glyph box, one
    // optical height, ink dead centre. Do not reintroduce a width factor here;
    // fix the asset's viewBox instead.
    formatBold: (size, color, style, className) => renderMaskIcon(textBoldUrl, size, color, style, className),
    formatItalic: (size, color, style, className) => renderMaskIcon(textItalicUrl, size, color, style, className),
    formatUnderline: (size, color, style, className) => renderMaskIcon(textUnderlineUrl, size, color, style, className),
    formatStrikethrough: (size, color, style, className) => renderMaskIcon(textStrikethroughUrl, size, color, style, className),
    formatHighlight: (size, color, style, className) => renderMaskIcon(textHighlightUrl, size, color, style, className),
    highlighterTool: (size, color, style, className) => renderMaskIcon(highlighterToolUrl, size, color, style, className),
    selectCursor: (size, color, style, className) => renderMaskIcon(selectionCursorUrl, size, color, style, className),
    // The Select tool GROUP button (desktop cluster, phone rail): the plain
    // rounded cursor. Box / Lasso / Text keep their own glyphs.
    selectGroup: (size, color, style, className) => renderMaskIcon(selectGroupUrl, size, color, style, className),
    // 2026-10-02 optical balance: Box / Lasso / Text Select are sized by their
    // assets, not here. Text Select used to carry a fixed translateY(2px) — 3
    // grid units at 16px and 4 at the 12px phone strip — which sat it low and
    // made it read smaller. Its asset is now drawn centred on the grid instead,
    // so the placement scales with the glyph. Do not add a nudge back here.
    // The three ways a lasso picks (KAL-1064), drawn as CAD programs do: Window
    // is a solid loop round a mark, Crossing a dashed loop over its edge, Fence
    // an open dashed line through it.
    lassoInside: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M2.75 13.2C2.75 8.6 5.6 6.9 9 5.2C12.6 3.4 15.6 2.3 18.4 4.2C21.6 6.4 21.9 11.4 20.2 15.2C18.4 19.2 14.2 21.25 9.8 21.25C5.4 21.25 2.75 17.6 2.75 13.2Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /><rect x="8.75" y="9.25" width="7" height="7" rx="0.78" fill={color} />
      </svg>
    ),
    lassoTouching: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M15.35 17.92C14.91 18.46 14.43 18.93 13.9 19.34M11.3 20.74C10.68 20.95 10.04 21.09 9.38 21.18M6.47 20.96C5.84 20.75 5.28 20.41 4.79 19.97M3.08 17.53C2.83 16.95 2.64 16.33 2.5 15.67M2.26 12.73C2.29 12 2.38 11.35 2.52 10.76M3.8 8.11C4.21 7.59 4.69 7.14 5.22 6.72M7.68 5.09C8.28 4.74 8.86 4.41 9.43 4.14M12.2 3.23C12.88 3.16 13.54 3.23 14.18 3.48M16.41 5.32C16.78 5.86 17.07 6.48 17.29 7.15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /><rect x="14.5" y="9" width="7" height="7" rx="0.78" fill={color} />
      </svg>
    ),
    lassoLine: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M2.5 19C3.44 19.51 4.24 19.81 4.92 19.94M7.67 19.26C8.25 18.73 8.71 17.98 9.15 17.11M14.88 6.83C15.31 5.99 15.76 5.25 16.33 4.74M19.15 4.07C19.82 4.21 20.59 4.51 21.5 5" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /><rect x="8.75" y="8.75" width="6.5" height="6.5" rx="0.72" fill={color} />
      </svg>
    ),
    lassoSelect: (size, color, style, className) => renderMaskIcon(lassoSelectUrl, size, color, style, className),
    textSelect: (size, color, style, className) => renderMaskIcon(textSelectUrl, size, color, style, className),
    formatSquiggle: (size, color, style, className) => renderMaskIcon(textSquiggleUrl, size, color, style, className),
    // The same chain as text-hyperlink.svg, drawn in place: a menu sizes and
    // spaces its svg icons only, so the masked one sat 4px off in "Get link".
    formatHyperlink: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} className={className} aria-hidden="true">
        <g stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 12H16" />
          <path d="M9 8H6a4 4 0 0 0 0 8H9" />
          <path d="M15 8H18a4 4 0 0 1 0 8H15" />
        </g>
      </svg>
    ),
    formatRedact: (size, color, style, className) => renderMaskIcon(textRedactUrl, size, color, style, className),
    formatPan: (size, color, style, className) => renderMaskIcon(panHandUrl, size, color, style, className),
    filter: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M3 5H21M6 12H18M10 19H14" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    menu: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M4 7H20M4 12H20M4 17H20" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    // KAL-907 round 5 (audit S7): the Home List view button's own glyph, a
    // list of rows, so it no longer wears Select's listChecks beside Select.
    listRows: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M4 6H4.01M4 12H4.01M4 18H4.01M9 6H20M9 12H20M9 18H20" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    // KAL-907 round 5 (audits S3 / S10, decision 4): Connected Storage's one
    // neutral cloud in every suite account menu (the dialog offers OneDrive
    // and Google Drive, so no one brand's mark). House 1.5 on the 24 grid.
    cloud: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M7 18.5H17.5C19.9853 18.5 22 16.4853 22 14C22 11.5147 19.9853 9.5 17.5 9.5C17.3605 9.5 17.2225 9.50634 17.0862 9.51876C16.3412 6.63168 13.7193 4.5 10.6 4.5C6.90589 4.5 3.9 7.50589 3.9 11.2C3.9 11.4067 3.90936 11.611 3.92767 11.8129C2.76549 12.6278 2 13.9774 2 15.5C2 17.1569 3.34315 18.5 5 18.5H7Z" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    ),
    clock: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="1.5" />
        <path d="M12 7V12L15 14" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    users: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <circle cx="9" cy="8" r="3.5" stroke={color} strokeWidth="1.5" />
        <path d="M2 20A7 7 0 0 1 16 20M17 11A3 3 0 1 0 15 6M22 19A5 5 0 0 0 17 14" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    // Line with an arrowhead at each end — the "Both ends" arrow toggle.
    arrowBothEnds: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M4 12H20M9 7L4 12L9 17M15 7L20 12L15 17" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    arrowRight: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M5 12H19M13 6L19 12L13 18" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    share: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <circle cx="18" cy="5" r="3" stroke={color} strokeWidth="1.5" /><circle cx="6" cy="12" r="3" stroke={color} strokeWidth="1.5" /><circle cx="18" cy="19" r="3" stroke={color} strokeWidth="1.5" />
        <path d="M8.6 13.5L15.4 17.5M15.4 6.5L8.6 10.5" stroke={color} strokeWidth="1.5" />
      </svg>
    ),
    // Tag — Lucide "tag" (ISC), house stroke 1.5. Home tags (Nightly).
    tag: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="7.5" cy="7.5" r="1" fill={color} />
      </svg>
    ),
    lock: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="4" y="11" width="16" height="10" rx="1.11" stroke={color} strokeWidth="1.5" /><path d="M8 11V7A4 4 0 0 1 16 7V11" stroke={color} strokeWidth="1.5" />
      </svg>
    ),
    // A passkey (KAL-1086): Lucide `key-round`.
    passkey: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="16.5" cy="7.5" r="0.75" fill={color} />
      </svg>
    ),
    // Settings > Sign-in and security (KAL-1088): Lucide `shield-check`.
    shieldCheck: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z', 'm9 12 2 2 4-4',
    ]),
    // Settings' sections (KAL-1088), our own plain shapes: one person, a bell,
    // a plug for Connected services (never a chain link: that is a web
    // address), an office building, a question mark.
    account: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', 'M4.5 20.5a7.5 7.5 0 0 1 15 0',
    ]),
    bell: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M6 10a6 6 0 0 1 12 0c0 4 1.2 5.6 2.5 7h-17C4.8 15.6 6 14 6 10Z', 'M9.75 20.5h4.5',
    ]),
    plug: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M8.5 2.5V7M15.5 2.5V7', 'M5.5 7h13v3.5a6.5 6.5 0 0 1-13 0Z', 'M12 17v4.5',
    ]),
    company: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M5 21V4.5A1.5 1.5 0 0 1 6.5 3h7A1.5 1.5 0 0 1 15 4.5V21', 'M15 10h3.5a1.5 1.5 0 0 1 1.5 1.5V21M3 21h18', 'M8.75 7.5h2.5M8.75 11.5h2.5M8.75 15.5h2.5',
    ]),
    help: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M9.4 9.4a2.65 2.65 0 0 1 5.15.9c0 1.75-2.55 2.2-2.55 3.7', 'M12 16.9v.1',
    ]),
    // Settings > Sync (KAL-1088): Lucide `refresh-cw`. Two arrows, so it never
    // reads as Retry's one.
    sync: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8', 'M21 3v5h-5', 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16', 'M8 16H3v5',
    ]),
    // Settings > Subscription (KAL-1088): Lucide `credit-card`.
    creditCard: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z', 'M2 10h20',
    ]),
    // Keep-proportions lock turned off (KAL-675): the shackle swung open.
    lockOpen: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="4" y="11" width="16" height="10" rx="1.11" stroke={color} strokeWidth="1.5" /><path d="M8 11V7A4 4 0 0 1 15.75 5.6" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    // Lucide log-in, as Plot's: the account menu's "Sign in" with no account.
    login: (size, color, style, className) => strokeGlyph(size, color, style, className, [
      'm10 17 5-5-5-5',
      'M15 12H3',
      'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4',
    ]),
    signout: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M9 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3H9M16 17L21 12L16 7M21 12H9" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    rotateCcw: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M4 12A8 8 0 1 0 6.4 6.3" stroke={color} strokeWidth="1.5" strokeLinecap="round" /><path d="M3 3V8H8" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    rotateCw: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M20 12A8 8 0 1 1 17.6 6.3" stroke={color} strokeWidth="1.5" strokeLinecap="round" /><path d="M21 3V8H16" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    arrowLeft: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M19 12H5M12 19L5 12L12 5" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    library: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20V22H6.5A2.5 2.5 0 0 1 4 19.5V4.5A2.5 2.5 0 0 1 6.5 2Z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    warningCircle: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="1.5" /><path d="M12 8V13M12 17H12.01" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    /*
     * UX: the destructive-alert triangle. warningCircle is the quiet caution
     * ("heads up"); this one is "something failed and it needs you", which is why
     * the collab storage-failure banner leads with it. Reference behaviour
     * matched: that banner's own hand-drawn glyph, traced here vertex for vertex
     * so the shape is unchanged — only the weight moved, from 2 to the house
     * 1.5, so it no longer out-weighs the dismiss cross 8px to its right. Added
     * 2026-09-16 (r5-icons) when that glyph moved into the shared set.
     *
     * aria-hidden: the banner this leads always spells the failure out in text
     * right beside it, so the glyph is decoration. Carried over from the
     * hand-drawn original rather than dropped in the move.
     */
    warningTriangle: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" style={style} className={className}>
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /><path d="M12 9V13M12 17H12.01" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    infoCircle: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="1.5" /><circle cx="12" cy="8" r="1" fill={color} /><path d="M12 11V16" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    // Lucide monitor-down: get the desktop app.
    monitorDown: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={style} className={className}>
        <path d="M12 13V7M15 10L12 13L9 10M12 17V21M8 21H16" />
        <rect x="2" y="3" width="20" height="14" rx="1.56" />
      </svg>
    ),
    /* KAL-444: the keyboard shortcuts sheet's button (viewer left rail). Same
       1.5 stroke and rounded corners as the rest of the chrome set. */
    keyboard: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="2.75" y="5.75" width="18.5" height="12.5" rx="1.39" stroke={color} strokeWidth="1.5" /><path d="M6.5 9.5H7M10 9.5H10.5M13.5 9.5H14M17 9.5H17.5M6.5 12.25H7M10 12.25H10.5M13.5 12.25H14M17 12.25H17.5M8.5 15H15.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    lightbulbOn: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M14.5 19.5H9.5M14.5 19.5C14.5 18.7865 14.5 18.4297 14.5381 18.193C14.6609 17.4296 14.6824 17.3815 15.1692 16.7807C15.3201 16.5945 15.8805 16.0927 17.0012 15.0892C18.5349 13.7159 19.5 11.7206 19.5 9.5C19.5 5.35786 16.1421 2 12 2C7.85786 2 4.5 5.35786 4.5 9.5C4.5 11.7206 5.4651 13.7159 6.99876 15.0892C8.11945 16.0927 8.67987 16.5945 8.83082 16.7807C9.31762 17.3815 9.3391 17.4296 9.46192 18.193C9.5 18.4297 9.5 18.7865 9.5 19.5M14.5 19.5C14.5 20.4346 14.5 20.9019 14.299 21.25C14.1674 21.478 13.978 21.6674 13.75 21.799C13.4019 22 12.9346 22 12 22C11.0654 22 10.5981 22 10.25 21.799C10.022 21.6674 9.83261 21.478 9.70096 21.25C9.5 20.9019 9.5 20.4346 9.5 19.5" stroke={color} strokeWidth="1.5" />
        <path d="M12.7857 8.5L10.6429 11.5H13.6429L11.5 14.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    lightbulbOff: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M14.5 19.5H9.5M14.5 19.5C14.5 18.7865 14.5 18.4297 14.5381 18.193C14.6609 17.4296 14.6824 17.3815 15.1692 16.7807C15.3201 16.5945 15.8805 16.0927 17.0012 15.0892C18.5349 13.7159 19.5 11.7206 19.5 9.5C19.5 5.35786 16.1421 2 12 2C7.85786 2 4.5 5.35786 4.5 9.5C4.5 11.7206 5.4651 13.7159 6.99876 15.0892C8.11945 16.0927 8.67987 16.5945 8.83082 16.7807C9.31762 17.3815 9.3391 17.4296 9.46192 18.193C9.5 18.4297 9.5 18.7865 9.5 19.5M14.5 19.5C14.5 20.4346 14.5 20.9019 14.299 21.25C14.1674 21.478 13.978 21.6674 13.75 21.799C13.4019 22 12.9346 22 12 22C11.0654 22 10.5981 22 10.25 21.799C10.022 21.6674 9.83261 21.478 9.70096 21.25C9.5 20.9019 9.5 20.4346 9.5 19.5" stroke={color} strokeWidth="1.5" />
      </svg>
    ),
    fitWidth: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="4" y="5" width="16" height="14" rx="1.56" stroke={color} strokeWidth="1.5" /><path d="M7 12H17M7 12L10 9M7 12L10 15M17 12L14 9M17 12L14 15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    fitHeight: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="5" y="4" width="14" height="16" rx="1.56" stroke={color} strokeWidth="1.5" /><path d="M12 7V17M12 7L9 10M12 7L15 10M12 17L9 14M12 17L15 14" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    fitPage: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="6" y="3" width="12" height="18" rx="1.33" stroke={color} strokeWidth="1.5" /><path d="M9 7H15M9 11H15M9 15H13" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    // The View drawer's page views and scroll ways (Nightly 'view-strip',
    // owner 2026-11-26: pictures as Drawboard's View settings has them).
    // Pages drawn the size and corner of fitPage, so the three rows read as
    // one set.
    pagesSingle: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="7" y="4" width="10" height="16" rx="1.11" stroke={color} strokeWidth="1.5" />
      </svg>
    ),
    pagesDouble: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="3.5" y="5" width="7.75" height="14" rx="0.86" stroke={color} strokeWidth="1.5" /><rect x="12.75" y="5" width="7.75" height="14" rx="0.86" stroke={color} strokeWidth="1.5" />
      </svg>
    ),
    // Cover: the first page stands alone on the right, so its left partner
    // is an empty dashed slot.
    pagesCover: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="3.5" y="5" width="7.75" height="14" rx="0.86" stroke={color} strokeWidth="1.5" strokeDasharray="2 2" opacity="0.5" /><rect x="12.75" y="5" width="7.75" height="14" rx="0.86" stroke={color} strokeWidth="1.5" />
      </svg>
    ),
    pagesGrid: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="4" y="4" width="6.75" height="6.75" rx="0.75" stroke={color} strokeWidth="1.5" /><rect x="13.25" y="4" width="6.75" height="6.75" rx="0.75" stroke={color} strokeWidth="1.5" /><rect x="4" y="13.25" width="6.75" height="6.75" rx="0.75" stroke={color} strokeWidth="1.5" /><rect x="13.25" y="13.25" width="6.75" height="6.75" rx="0.75" stroke={color} strokeWidth="1.5" />
      </svg>
    ),
    scrollDown: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="4" y="3" width="10" height="8" rx="0.89" stroke={color} strokeWidth="1.5" /><rect x="4" y="13" width="10" height="8" rx="0.89" stroke={color} strokeWidth="1.5" /><path d="M19 6V18M19 18L16.75 15.75M19 18L21.25 15.75" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    scrollAcross: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="3" y="3" width="8" height="10" rx="0.89" stroke={color} strokeWidth="1.5" /><rect x="13" y="3" width="8" height="10" rx="0.89" stroke={color} strokeWidth="1.5" /><path d="M6 19H18M18 19L15.75 16.75M18 19L15.75 21.25" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    // Page by page: one page, turned like a book's.
    scrollPageByPage: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="8" y="4" width="8" height="16" rx="0.89" stroke={color} strokeWidth="1.5" /><path d="M5 9.5L2.5 12L5 14.5M19 9.5L21.5 12L19 14.5" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    // Full screen: four corners pulled out to the screen's edges.
    focusMode: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    // Leave full screen: the same four corners turned inward.
    focusModeExit: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M9 4V9H4M20 9H15V4M15 20V15H20M4 15H9V20" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    mail: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <rect x="3" y="5" width="18" height="14" rx="1.56" stroke={color} strokeWidth="1.5" /><path d="M3 7L12 13L21 7" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    ),
    userRole: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <circle cx="9" cy="8" r="3.5" stroke={color} strokeWidth="1.5" /><path d="M2 20A7 7 0 0 1 16 20M17 12H22M22 8L17 16" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    // Lucide user-plus: Add member, beside `users` for Manage team.
    userPlus: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <circle cx="9" cy="8" r="3.5" stroke={color} strokeWidth="1.5" /><path d="M2 20A7 7 0 0 1 16 20M19 8V14M16 11H22" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
    // Pencil-only setting (drawboardAudit C2, Drawboard's "Annotate with
    // Pencil or Touch / Pencil only"): a pointing finger = touch draws too;
    // a plain pencil = only a pen draws. Lucide pointer / pencil at the house
    // 1.5 stroke - neither is the Draw group's pen nor the Pan hand.
    touchDraw: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M22 14a8 8 0 0 1-8 8M18 11v-1a2 2 0 0 0-4 0M14 10V9a2 2 0 0 0-4 0v1M10 9.5V4a2 2 0 0 0-4 0v10M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
    pencilOnly: (size, color, style, className) => (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={style} className={className}>
        <path d="M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5zM15 5l4 4" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
};

const ICON_ALIASES = {
  // PASS 7 (owner ruling): the Text group renders Lucide scan-text everywhere —
  // the desktop tool bar, the phone rail and every menu that names the group.
  textGroup: 'scanText',
  highlighter: 'highlighterTool',
  pan: 'formatPan',
  // A text mark has one icon everywhere (owner 2026-11-25): the Text row's
  // stroked tool glyph, in the row, the text-selection bar, the quick menu
  // and every list that names the mark. formatUnderline / formatStrikethrough
  // stay the filled letterforms of a text box's own B I U S styling.
  underline: 'textUnderlineTool',
  strikeout: 'textStrikeTool',
  squiggly: 'textSquiggleTool',
  hyperlink: 'formatHyperlink',
  redact: 'textRedactTool',
};

/* Owner 2026-10-02 (phone/desktop consistency): an icon given no colour draws
   in currentColor - ALWAYS, whatever its name. The document and template
   glyphs used to fall back to their content-type colours (#7ab7e6 / #c293e6)
   on their own, so a document glyph on the gold "Go to documents" button drew
   blue. A row that wants the content-type colour asks for it with
   `contentType` (Archive rows, project file rows, the hub empty states). */
const Icon = ({ name, size = 16, color, contentType, style, className }) => {
  const rendererName = ICON_ALIASES[name] || name;
  const resolvedColor = rendererName === 'trash' ? 'currentColor' : (color || getContentTypeIconColor(contentType, 'currentColor'));
  if (rendererName === 'trash') className = `${className || ''} app-trash-icon`.trim();
  return ICON_RENDERERS[rendererName]?.(size, resolvedColor, style, className) ?? null;
};

export default Icon;
