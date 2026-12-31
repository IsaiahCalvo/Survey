import { OPEN_TOOL_SETTINGS_EVENT } from '../pinnedTools/toolSettingsEvent.js';
import { activateOrExplain } from '../utils/disabledReasonToast.js';
import CloudBumpInput from '../components/CloudBumpInput.jsx';
import { CounterSeriesPicker } from '../components/CounterSeriesMenu.jsx';
import Expander from '../components/Expander.jsx';
import { LASSO_KINDS } from '../utils/lassoSelection.js';
import { SheetCountButton, SheetCounts } from './SheetCounts.jsx';
import { EQUATION_OPEN_EVENT } from '../utils/equation.js';
import { AUDIO_NOTE_OPEN_EVENT } from '../utils/audioNote.js';
import { useBackLayer } from '../utils/backNavigation.js';
import { slideScreens } from './screenSlide.js';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMenuFocus } from '../hooks/useMenuFocus.js';
import { lastInputWasKeyboard } from '../utils/keyboardModality.js';
import { createPortal } from 'react-dom';
import useBrowserOnline from '../hooks/useBrowserOnline.js';
import Icon from '../Icons';
import EyeGlyph from '../components/EyeGlyph.jsx';
import { setMarksHidden, useMarksHidden } from '../utils/marksHidden.js';
import { ANNOTATION_SIZE_PRESETS } from '../components/AnnotationSizeControl';
import { COUNTER_SIZE_MAX, COUNTER_SIZE_MIN, ANNOTATION_WIDTH_DECIMALS } from '../utils/annotationSize';
import CompactColorPicker, { PRESET_COLORS } from '../components/CompactColorPicker';
import PageGridToggle from '../components/PageGridToggle';
import DarkPagesToggle from '../components/DarkPagesToggle';
import { PageGridSettingsPanel } from '../components/PageGridSettings';
import { isFeatureOn } from '../featureFlags.js';
import LineEndingsPicker, { LineEndingsPanel, useLineEndingsControl } from '../components/LineEndingsPicker.jsx';
import { usePenType } from '../utils/penTypes.js';
import { setToolHatch, useToolHatch } from '../utils/toolHatch.js';
import { setStampPickerOpen, useStampPickerOpen } from '../components/insertCardStore.js';
import { setSignatureCardOpen, useSignatureCardOpen } from '../components/insertCardStore.js';
import { pickImageToInsert } from '../components/InsertImage.jsx';
import { useImageInsertMenu } from '../components/ImageInsertMenu.jsx';
import { toggleRuler, useRulerOn } from '../utils/ruler.js';
import { arrangeToolGroups } from '../utils/suiteToolGroups.js';
import { phoneActiveGroup, phoneFiveGroups, toolToGroup } from './mobileFiveGroups.js';
import { phoneGroupForHeldRow } from '../utils/toolSetupStep.js';
import { quickColoursForTool } from '../utils/quickStylePresets.js';
import SnappingToggle, { SnapContentToggle } from '../components/SnappingToggle.jsx';
import { composeTextColor, splitTextColor } from '../utils/textColorOpacity';
import { resolveFontSizeDraft } from '../utils/fontSizeDraft.js';
import { QuickColourDots, QuickPaintSwatch } from '../components/QuickStyleControls';
import { isPaintSelectionMixed } from '../utils/paintSelectionMixed.js';
import {
  PenTypeSegments, SheetHatchRow, SheetOpacitySlider, SheetPreview, SheetRow, SheetScaleSlider,
  SheetSection, SheetSegmented, SheetSizeField, SheetSwatchRow,
} from './MobileToolSheetControls';
import MeasureToolMenu from '../components/MeasureToolMenu';
import DismissBarrier from '../components/DismissBarrier';
import { watchLightPopover } from '../components/dismissRules';
import { usePencilMode } from '../components/PencilModeControl.jsx';
import { DRAW_MODE_OPTIONS, setDrawMode } from '../utils/pencilMode.js';
import { isHoldToShapeEnabled, setHoldToShapeEnabled } from '../utils/holdToShapeSetting.js';
import Spinner from '../components/Spinner';
import ActiveSpaceChip from '../sidebar/ActiveSpaceChip';
import { ARROWHEAD_MENU_ORDER, ARROWHEAD_SHORT_LABELS } from '../components/Callout/types';
import { ZOOM_MODE_OPTIONS, ensureRgbaOpacity, getCategoryGlyphLabel } from '../viewerShared';
import { getMobileSyncPresentation, getMobileTextMarkupPresentation, normalizeMobilePresence } from './mobilePdfViewerModel.js';
import SpotlightMeButton from '../spotlight/SpotlightMeButton.jsx';
import { withDevFakePresence } from '../components/presenceIdentity.js';
import { getSelectFamilyLabel, getSelectFamilyTransition, getSelectModeIconName, SELECT_MODE_OPTIONS } from '../utils/selectModes.js';
import { useMobileSheetMotion } from './useMobileSheetMotion';
import { useSheetFocus } from './useSheetFocus';
import { commitPanelTyping } from './keyboardViewport.js';
import useRailGroupMotion from './useRailGroupMotion.js';
import MobileStripPresence from './MobileStripPresence.jsx';
import MotionPresence from '../components/MotionPresence.jsx';
import useRailSurveyMotion from './useRailSurveyMotion.js';
import { useViewerTopOverlayRef } from '../utils/viewerTopOverlay.js';
import { isAreaEditing, REGION_TOOLBAR_OPENING_STATE } from '../utils/toolbarRows.js';
import { SURVEY_LIST_SEARCH_FROM, planPhoneSurveyRail } from '../utils/surveyPickLists.js';
import {
  MobileMarkerShapeChip,
  MobileSurveyAllSheet,
  MobileSurveyCategoryColumn,
  MobileSurveyEntityColumn,
  useMobileSurveyRailSlots,
} from './MobileSurveyRail.jsx';
import { railButtonPressed } from '../utils/toolbarToolPressed.js';
import { formatPageTotal } from '../utils/pageTotalLabel.js';
import { applyMobileMeasurePick, applyMobileShapePick, isMobileShapeToolActive, mobileMeasureItems } from './mobileShapeRail.js';
import './mobilePdfViewer.css';
import { useTooltip } from '../components/Tooltip';
import { SECTION_DONE_ICON } from '../components/SectionIconButton.jsx';
import { OPEN_EXPORT_PDF_EVENT } from '../utils/exportPdfModes.js';
import ViewSheet from './ViewSheet.jsx';
import { OPEN_VIEWER_SHARE_EVENT } from '../utils/viewerShare.js';
import { RENAME_OPEN_DOCUMENT_EVENT } from '../tabs/tabStrip.js';
import { usePolylineCurve } from '../hooks/usePolylineCurve.js';
import { useMoreBelow } from '../hooks/useMoreBelow.js';
import { POLYLINE_CURVE_SET_EVENT } from '../utils/polySpline.js';
import { driveIcon, drivePlace } from '../utils/driveLinks.js';
import { isDeviceDocumentId } from '../services/deviceFiles.js';
import { TextAlignGlyph } from '../components/TextAlignGrid.jsx';
import { textAlignRowIsLive } from '../utils/textAlignGrid.js';

// UX 2026-09-16 (phone sweep, owner ruling "everything reads a little big").
// ONE glyph:control ratio for every phone tier, and it is Drawboard's: its
// desktop glyph fills 0.53 of its button and its phone rail chip is about 28pt.
// Ours were drawn at two thirds of the chip, which is why the whole phone read
// heavy - rail 20-in-30 (0.67), sub-tool 16-in-24 (0.67), header 17-in-26
// (0.65), dock 18-in-30 (0.60). Every tier is 0.55-0.60 now: rail 17-in-30,
// sub-tool 14-in-24, header 15-in-26, dock 17-in-30. The CSS tokens still set
// the chips; these set what is drawn inside them, and the hit pads are
// untouched, so nothing got harder to tap.
// RULED CHANGE: tests/mobilePhoneSizing.test.mjs pinned the old three.
const RAIL_GLYPH = 17;
// The line-style dropdown and the width field are one control size (owner
// ruling 2026-09-16). Both read the same token, so neither can drift.
const STRIP_DROPDOWN_WIDTH = 'var(--mobile-strip-dropdown-w)';
// RULED CHANGE 2026-09-22 (owner, phone build: the sub-tools read a size smaller
// than the tools above them). A sub-tool chip is the SAME chip as the tool that
// opened it — 28px — so its glyph is the rail's 17, not 14. 17-in-28 is 0.607,
// the identical fill the rail, header and dock tiers carry, so this is one chip
// size on the phone rather than a second, smaller one.
const SUBTOOL_GLYPH = 17;
// RULED CHANGE 2026-09-21 (pass 7, board 1: "rail 36px wide, chips 28px / icon
// 17px" and the same 17px on every header action). 15-in-26 was the 2026-09-16
// ratio; the approved boards draw a 17px glyph in a 28px box, so both numbers
// move together and the ratio is unchanged at 0.61.
const HEADER_GLYPH = 17;
// RULED CHANGE 2026-09-22 (owner): undo/redo draw smaller than the other
// header glyphs. Their solid arrowheads carry more ink than the rail's open
// strokes, so at 17 they read as the heaviest thing in the bar; 14 sits them
// level with the rail optically. Chip and 44px hit box unchanged.
const HISTORY_GLYPH = 14;
// RULED CHANGE 2026-09-21 (pass 7): 12, not 14. The strip control is 20px on the
// approved boards where it was 24, so 14 would have been 0.70 of its box - by a
// wide margin the heaviest glyph on the phone. 12-in-20 is 0.60, the same fill
// every other tier carries, and 12 is also the glyph size the boards' own
// segmented toggles draw (boards 6 and 7).
const STRIP_GLYPH = 12;
// Owner 2026-10-01 (iPhone): "The icons for pages, search, and bookmarks, I
// would prefer them to be bigger. I don't want the actual row that they're in
// to grow." The Pages / Search / Bookmarks glyph in the dock pill draws at 20
// (it was 17); then "make the Spaces and Survey dock icons match too", so the
// circles either side draw at 20 as well. The 30px pill, its label and its
// chevron and the circles' size are unchanged. Same 1.5 stroke on the 24 grid
// - the glyphs simply draw larger.
const DOCK_HUB_GLYPH = 20;
const DOCK_GLYPH = 20;

/**
 * Keeps the live text editor focused while one of its formatting buttons is
 * pressed, without killing touch scrolling on the bar those buttons sit in.
 *
 * UX 2026-09-16 (r4 phone pass). With a mouse, preventDefault on pointerdown is
 * the standard trick: the caret and selection inside the contenteditable never
 * move, so Bold applies to exactly what was selected. On a touch screen it is a
 * trap - a prevented pointerdown tells the engine the page is handling this
 * gesture, so the browser never starts its own pan. Measured in the iOS
 * Simulator: a drag that began on any of Bold / Italic / Underline / Strike (or
 * the colour swatch) did not scroll the formatting bar at all, which left the
 * Text-alignment dropdown at the far end unreachable on a 375pt screen, because
 * those five buttons are most of the bar's width.
 *
 * Coarse pointers therefore let the default run. Focus survives anyway: the bar
 * carries the data-rich-text-toolbar opt-out, so a touch on it does not commit
 * and close the editor, and every style call ends by re-focusing the editable
 * (TextEditOverlay's applyStyle -> focus({ preventScroll: true })).
 */
const keepTextEditFocus = (event) => {
  if (event.pointerType === 'touch' || event.pointerType === 'pen') return;
  event.preventDefault();
};

// The Image button closes an open Stamp or Signature card first.
const closeInsertCards = () => { setStampPickerOpen(false); setSignatureCardOpen(false); };

// Group icons stay shared with the desktop toolbar. Sub-tools keep their own
// glyphs, so the Text group can differ from its Text Box option.
const TOOL_GROUPS = {
  draw: {
    label: 'Draw',
    icon: 'drawGroup',
    fallback: 'pen',
    tools: [
      { id: 'pen', label: 'Pen', icon: 'pen' },
      { id: 'highlighter', label: 'Highlighter', icon: 'highlighter' },
      { id: 'tape', label: 'Tape', icon: 'tape', flag: 'tape-tool' },
      { id: 'laser', label: 'Laser pointer', icon: 'laser', flag: 'laser-pointer' },
      /* UX 2026-09-22 (owner, with the desktop rail): the tool is "Eraser". It
         was "Partial erase", which collided with the Partial half of the
         Partial / Whole toggle its own strip carries — two different things
         wearing one name. The toggle keeps its own names, and they are the ones
         that mean partial and whole. */
      { id: 'eraser', label: 'Eraser', icon: 'eraser' },
      // Nightly 'ruler-tool': a straight edge on the screen (a switch, not a tool).
      { id: 'ruler', label: 'Ruler', icon: 'ruler', flag: 'ruler-tool', toggle: true },
    ],
  },
  shape: {
    label: 'Shapes',
    icon: 'shapes',
    fallback: 'rect',
    tools: [
      { id: 'rect', label: 'Rectangle', icon: 'rect' },
      { id: 'ellipse', label: 'Ellipse', icon: 'ellipse' },
      // UX: same Shapes ordering as desktop. NOTE — Polygon/Polyline are
      // click-to-place (tap each corner, then tap a checkmark to finish);
      // the flow is pointer-driven and has not been tuned for touch yet.
      { id: 'polygon', label: 'Polygon', icon: 'polygon' },
      // Cloud and Measure as on the desktop Shape row (see mobileShapeRail.js).
      { id: 'cloud', label: 'Cloud', icon: 'shapeCloud' },
      { id: 'polyline', label: 'Polyline', icon: 'polyline' },
      { id: 'line', label: 'Line', icon: 'line' },
      { id: 'arrow', label: 'Arrow', icon: 'arrow' },
      { id: 'counter', label: 'Counter', icon: 'counter' },
      { id: 'measure', label: 'Measure', icon: 'tapeMeasure', measure: true },
    ],
  },
  review: {
    label: 'Text',
    icon: 'textGroup',
    fallback: 'text',
    tools: [
      { id: 'text', label: 'Text', icon: 'textBox' },
      { id: 'callout', label: 'Callout', icon: 'callout' },
      // Nightly 'stamp-tool': opens Drawboard's Stamp card; a tap on a stamp
      // drops it in the middle of the page in view (a finger only pans).
      { id: 'stamp', label: 'Stamp', icon: 'stamp', flag: 'stamp-tool', picker: true },
      // 'insert-image': Upload image, or Take photo with 'image-camera' on
      // (owner 2026-12-08: one button, not Image and Camera). The photo or
      // picture lands mid-page.
      { id: 'image', label: 'Image', icon: 'image', flag: 'insert-image', action: 'image' },
      // Nightly 'link-tool': drag a box, then say where it links.
      { id: 'hyperlink', label: 'Hyperlink', icon: 'hyperlink', flag: 'link-tool' },
      // Nightly 'area-redact': drag a box to mark part of the page for redaction.
      { id: 'area-redact', label: 'Redact area', icon: 'areaRedactTool', flag: 'area-redact' },
      // Pins save on a cloud document: hidden on a device file or signed out.
      { id: 'pin', label: 'Page comment', icon: 'pagePin', flag: 'comment-pins', cloudOnly: true },
      // Nightly 'snapshot-tool': drag an area, it is copied as a picture.
      { id: 'snapshot', label: 'Copy area as image', icon: 'snapshot', flag: 'snapshot-tool' },
      // Nightly 'signature-tool': the saved signatures; a tap drops one mid-page.
      { id: 'signature', label: 'Signature', icon: 'signature', flag: 'signature-tool', picker: 'signature' },
      // Nightly 'note-tool': tap the page to leave a sticky note.
      // Owner 2026-12-08 (one way to comment): only where Page comment can't go.
      { id: 'sticky-note', label: 'Note', icon: 'stickyNote', flag: 'note-tool', notWithPins: true },
      // Nightly 'equation-tool': type LaTeX, it lands mid-page.
      { id: 'equation', label: 'Equation', icon: 'equation', flag: 'equation-tool', action: 'equation' },
      // Nightly 'audio-note': record or pick a clip, pinned mid-page.
      { id: 'audio-note', label: 'Audio note', icon: 'audioNote', flag: 'audio-note', action: 'audio-note' },
    ],
  },
};

const TOOL_TO_GROUP = Object.entries(TOOL_GROUPS).reduce((result, [groupId, group]) => {
  group.tools.forEach((tool) => {
    result[tool.id] = groupId;
  });
  return result;
}, {});

const WIDTH_TOOLS = new Set(['pen', 'highlighter', 'tape', 'rect', 'ellipse', 'polygon', 'polyline', 'line', 'arrow', 'text', 'callout', 'counter']);
const FILL_TOOLS = new Set(['rect', 'ellipse', 'polygon', 'text', 'callout', 'counter']);
// UX 2026-09-09: polygon and polyline join the shape tools that get a border
// style picker on mobile, so their Cloud option has somewhere to live.
const BORDER_STYLE_TOOLS = new Set(['rect', 'ellipse', 'polygon', 'polyline', 'line', 'arrow', 'text', 'callout']);

// UX 2026-09-17 (owner): the settings sheet's palette opens with the same
// quick colours the strip's dots offer, then its own longer tail. Its old first
// three were a red that matched, a blue that did not (#4A90E2 against the dot's
// #0000FF) and a green that did not (#27C07D against #00FF00) — near-misses a
// single tap apart from the dots above them. Those are gone; the tail keeps the
// colours the dots do not carry.
// RESTORED 2026-09-23 (owner: "We had panels for every single annotation ...
// The only thing that we had fixed regarding this lower panel ... was the color
// picker"). The 2026-09-22 row-list rebuild deleted this palette with the
// panel's row of colour circles; both are back. The panel's big swatch opens the
// NEW shared picker sheet, which is the one change the owner asked for.
// Owner 2026-10-02 (Test 19): the row is EIGHT equal cells across the sheet's
// 16px gutter - seven colours and the custom colour - so it always fits the
// width exactly with every circle a 44px target. To make room for the custom
// cell the slate #1e293b left the row: it sat beside black and read as black
// on the dark sheet. It is still the text box's default colour; when it (or
// any colour not in the row) is in force, the custom cell shows it, ringed.
// Owner 2026-10-02 (phone/desktop consistency): ONE preset row everywhere -
// the desktop picker's eight (CompactColorPicker PRESET_COLORS, which opens
// with the three quick colours), then the custom cell. The phone's own tail
// (#F4D35E #ffffff #C7A7FF #FF8A3D) is gone; any of those is still one tap away
// in the custom cell's picker.
const MOBILE_ANNOTATION_COLORS = PRESET_COLORS;

// Mirrors zoomController's clampScale bounds (MIN_SCALE 0.01, MAX_SCALE 40) so
// the phone steppers grey out at exactly the limits the desktop toolbar hits.
const MOBILE_ZOOM_MIN_PERCENT = 1;
const MOBILE_ZOOM_MAX_PERCENT = 4000;

const MOBILE_FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

// Human labels for the edit-sheet header, per tool. (demo AnnotationEditPanel
// titles the sheet with the annotation kind — App.tsx tool set.)
const TOOL_LABELS = {
  pen: 'Pen',
  highlighter: 'Highlighter',
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  polygon: 'Polygon',
  polyline: 'Polyline',
  line: 'Line',
  arrow: 'Arrow',
  counter: 'Counter',
  text: 'Text',
  callout: 'Callout',
  // 2026-09-23: the eraser has a "..." and a settings panel like every tool.
  eraser: 'Eraser',
  tape: 'Tape',
};

/* A measuring tool's drawer says what it measures, not the shape it draws with
   (a Length is a line inside, an Area a polygon). KAL-1064. */
const MEASURE_LABELS = {
  length: 'Length',
  polylength: 'Polylength',
  perimeter: 'Perimeter',
  area: 'Area',
  wallArea: 'Wall area',
  volume: 'Volume',
  angle: 'Angle',
};
const MEASURE_SAMPLES = { wallArea: 'wall' };

/**
 * The color picker as a drawer's own content (KAL-1064, owner 2026-12-30: "it
 * should take over that drawer. It shouldn't be a drawer on top of a drawer ...
 * hit Done, and then they go back to that drawer", at the same height). The
 * title, Fill / Border and Done share one line; the shared picker fills what is
 * left, its grid and its gradient taking up the slack.
 */
function SheetColorPicker({ config, insideSelector, onDone }) {
  const { title = 'Color', tabs = null, ...picker } = config;
  return (
    <div className="mobile-sheet-picker" data-sheet-picker="true">
      <header className="mobile-sheet-picker__header">
        <strong>{title}</strong>
        {tabs && (
          <SheetSegmented
            kind="tab"
            className="is-compact"
            ariaLabel="Which color"
            value={tabs.active}
            options={tabs.items.map((item) => ({ value: item.id, label: item.label }))}
            onChange={tabs.onSelect}
          />
        )}
        <button type="button" aria-label="Done" onClick={onDone}>Done</button>
      </header>
      {/* The project's one CompactColorPicker: `fill` gives it the drawer's
          height. dismissInsideSelector keeps a tap on the drawer's own title or
          Done from counting as outside, and "blocking" keeps a tap past the
          drawer from reaching the page (owner 2026-09-23 dismiss rules). */}
      <CompactColorPicker
        platform="phone"
        chrome={false}
        fill
        dismissInsideSelector={insideSelector}
        dismissMode="blocking"
        onClose={onDone}
        {...picker}
      />
    </div>
  );
}

/**
 * MobileColorPickerSurface — mobile takeover host for the app's ONE shared
 * CompactColorPicker (project rule: every colour control reuses it, never the
 * OS <input type=color>). Mirrors the demo's in-panel gradient/HSV picker
 * (AnnotationEditPanel/styles.ts:1631-1783): SB square + hue + opacity + hex.
 * Rendered as a near-invisible-backdrop popover above the edit sheet, matching
 * the demo's never-dim overlay convention.
 */
function MobileColorPickerSurface({ color, opacity, showOpacity = true, firstPreset, minOpacity, onChange, onClose, title, tabs = null, trapFocus = true }) {
  // Owner 2026-09-30: the colour sheet moves like every other phone sheet -
  // it slides up, follows a swipe down from anywhere on it (the gradient and
  // sliders keep their own drags), and slides off on a tap outside or Done.
  const {
    motionStyle,
    backdropStyle,
    sheetProps,
    requestClose,
  } = useMobileSheetMotion(onClose);
  // KAL-460: the sheet is modal, so focus goes in, Tab stays in, Escape closes
  // and focus goes back to the colour button. Not over live text editing
  // (`trapFocus={false}`): moving focus off the text being typed would end the
  // edit and drop the keyboard.
  const sheetFocusRef = useSheetFocus(trapFocus, requestClose, sheetProps.ref);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <>
      {/* data-rich-text-toolbar (2026-09-23, owner: tapping the rainbow in the
          Font color sheet closed the whole sheet): this sheet portals to
          document.body, outside the text strip that opened it, so without
          TextEditOverlay's opt-out the FIRST touch anywhere in it - the rainbow,
          a swatch, the hex field, even the title - landed on the editor's
          document-level pointerdown listener, which commits and closes the text
          box. Closing the editor takes its strip and this sheet down with it,
          so the tap never reached the picker. The backdrop carries it too: a
          tap there closes only the sheet and leaves the text box open, the
          same as the text settings panel's backdrop. In every other colour
          sheet no text box is open, so the attribute changes nothing there. */}
      <button
        type="button"
        className="mobile-pdf-colorpicker-backdrop"
        data-rich-text-toolbar
        aria-label={`Close ${title || 'color'} picker`}
        onClick={() => requestClose()}
        style={backdropStyle}
      />
      {/* PASS 7 (boards 17 & 18): the picker is a bottom sheet in the shared
          sheet frame, not a floating panel in the middle of the screen. It
          opened at the Standard panel height until 2026-09-22; it is a SETTINGS
          sheet, so its CSS sizes it to its content now. Same handle row, same title, same gold Done as every
          other phone panel, so it arrives from the same edge and closes the same
          way. The panel inside it is the app's ONE shared CompactColorPicker
          (project rule) — its presets, grid, gradient and opacity row belong to
          the picker pass, and this only gives them the sheet to sit in. */}
      <div
        className="mobile-pdf-colorpicker-surface"
        data-rich-text-toolbar
        role="dialog"
        aria-modal={trapFocus ? 'true' : undefined}
        aria-label={`${title || 'Color'} picker`}
        {...sheetProps}
        ref={sheetFocusRef}
        tabIndex={-1}
        style={motionStyle}
      >
        <div className="mobile-pdf-sheet__handle" />
        <SheetColorPicker
          insideSelector=".mobile-pdf-colorpicker-surface"
          config={{ title: title || 'Color', color, opacity, showOpacity, firstPreset, minOpacity, tabs, onChange }}
          onDone={() => requestClose()}
        />
      </div>
    </>,
    document.body,
  );
}

/**
 * MobileStyledSelect — one reusable app-styled dropdown that replaces the OS
 * native `<select>` rollers on mobile (OWNER DECISION 3, 2026-07-12; matrix §6
 * dropdown rows). Trigger sits inline in the formatting strip like its sibling
 * controls; the open menu is the demo's dark context-menu chrome (#181B20 /
 * #3C424D / radius 8 / 34px rows / gold active — same chrome Phase D used).
 * Portals to <body> as a fixed-position layer measured off the trigger rect so
 * it works both in the top strip (opens down) and inside the bottom edit sheet
 * (opens up). Keyboard: Enter/Space or ArrowDown opens; arrows move; Enter
 * selects; Escape closes. Tap: outside pointerdown closes.
 */
function MobileStyledSelect({ value, options, onChange, ariaLabel, disabled = false, minWidth, width, placeholder, fitOptions = false, className = '', leading = null }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const optionRefs = useRef([]);
  const dismissInsideRefs = useMemo(() => [triggerRef, menuRef], []);
  const selected = options.find((option) => option.value === value);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const currentLabel = selected?.label || placeholder || 'No selection';

  const measure = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const openUp = rect.bottom > (window.innerHeight * 0.6);
    setPos({
      left: rect.left,
      // Board 15: "Menus: exactly as wide as their field" - as a FLOOR. The
      // owner found "10 pt" / "12 pt" cut to "1..." in the 72px width menu
      // (2026-09-22), so the menu now grows to its widest row (desktop does the
      // same) and is nudged left when that would run off the screen.
      width: rect.width,
      openUp,
      top: openUp ? undefined : rect.bottom + 4,
      bottom: openUp ? (window.innerHeight - rect.top + 4) : undefined,
    });
  };

  // After the menu renders at its natural width, keep it on screen: if its
  // right edge passes the viewport, slide it left (never past the left gutter).
  useEffect(() => {
    if (!open || !pos) return;
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    const overflow = rect.right - (window.innerWidth - 8);
    if (overflow > 0) {
      setPos((prev) => (prev ? { ...prev, left: Math.max(8, prev.left - overflow) } : prev));
    }
  }, [open, pos?.width]);

  const openMenu = (index = selectedIndex) => {
    if (disabled) return;
    measure();
    setActiveIndex(Math.max(0, Math.min(options.length - 1, index)));
    setOpen(true);
  };

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.querySelector('button')?.focus({ preventScroll: true }));
  };

  const selectOption = (index) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    closeMenu(true);
  };

  const moveActiveOption = (event, nextIndex) => {
    event.preventDefault();
    event.stopPropagation();
    setActiveIndex(Math.max(0, Math.min(options.length - 1, nextIndex)));
  };

  const closeAndMoveFocus = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const trigger = triggerRef.current?.querySelector('button');
    const candidates = Array.from(document.querySelectorAll(MOBILE_FOCUSABLE_SELECTOR))
      .filter((element) => !menuRef.current?.contains(element) && element.getClientRects().length > 0);
    const triggerIndex = candidates.indexOf(trigger);
    const nextIndex = triggerIndex + (event.shiftKey ? -1 : 1);
    const next = candidates[nextIndex] || trigger;
    setOpen(false);
    requestAnimationFrame(() => next?.focus?.({ preventScroll: true }));
  };

  useEffect(() => {
    if (!open) return undefined;
    const frame = requestAnimationFrame(() => optionRefs.current[activeIndex]?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [activeIndex, open]);

  const onMenuKeyDown = (event) => {
    if (event.key === 'ArrowDown') moveActiveOption(event, (activeIndex + 1) % options.length);
    else if (event.key === 'ArrowUp') moveActiveOption(event, (activeIndex - 1 + options.length) % options.length);
    else if (event.key === 'Home') moveActiveOption(event, 0);
    else if (event.key === 'End') moveActiveOption(event, options.length - 1);
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      selectOption(activeIndex);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    } else if (event.key === 'Tab') {
      closeAndMoveFocus(event);
    }
  };

  return (
    <div className={`mobile-styled-select${className ? ` ${className}` : ''}`} ref={triggerRef}>
      <DismissBarrier
        active={open}
        insideRefs={dismissInsideRefs}
        dismissOnEscape={false}
        onDismiss={() => closeMenu(true)}
      />
      <button
        type="button"
        className={`mobile-styled-select__trigger${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${ariaLabel}: ${currentLabel}`}
        disabled={disabled}
        style={width ? { width, minWidth: width } : (minWidth ? { minWidth } : undefined)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openMenu();
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            openMenu();
          } else if (event.key === 'Home') {
            event.preventDefault();
            openMenu(0);
          } else if (event.key === 'End') {
            event.preventDefault();
            openMenu(options.length - 1);
          }
        }}
        onClick={() => (open ? closeMenu(false) : openMenu())}
      >
        {/* Board pills read preview | label | chevron, left to right. The
            preview is the control's own sample - a stroke at its real weight, a
            dashed rule, an arrowhead - so it belongs to the option, not to this
            component. */}
        {/* `leading` (owner 2026-10-07): a fixed mark before the label - the
            survey bar's gold Survey glyph in front of the template name. */}
        {leading ? <span className="mobile-styled-select__preview" aria-hidden="true">{leading}</span> : null}
        {selected?.preview ? <span className="mobile-styled-select__preview" aria-hidden="true">{selected.preview}</span> : null}
        {fitOptions ? (
          /* `fitOptions` (owner 2026-09-30, the survey module pill): the pill is
             exactly as wide as its LONGEST option - every label sits invisibly
             in one grid cell under the live one - so it neither hugs whichever
             name is picked (and jumps when you switch) nor pads a short name
             out to a fixed width. A cap on the trigger still ellipsises a
             very long name. */
          <span className="mobile-styled-select__fit">
            <span>{currentLabel}</span>
            {options.map((option) => (
              <span key={option.value} className="mobile-styled-select__fit-ghost" aria-hidden="true">{option.label}</span>
            ))}
          </span>
        ) : <span>{currentLabel}</span>}
        <Icon name="chevronDown" size={9} color="currentColor" />
      </button>
      {/* The list fades out on the menu clock as it closes, like the More and
          zoom menus (it used to vanish in one frame). */}
      {typeof document !== 'undefined' && createPortal(
        <MotionPresence open={Boolean(open && pos)} kind="menu">
        {open && pos ? <div
          ref={menuRef}
          className="mobile-styled-select__menu"
          role="listbox"
          aria-label={ariaLabel}
          data-modal-focus-layer="true"
          /* This menu portals to document.body, so it sits OUTSIDE the strip
             that carries TextEditOverlay's opt-out. Without the attribute here,
             picking a font or a size while a text box was being edited landed a
             pointerdown on plain document, which committed and closed the editor
             before the style could be applied — and no chrome menu should ever
             commit a text box. */
          data-rich-text-toolbar
          onKeyDown={onMenuKeyDown}
          style={{
            position: 'fixed',
            left: pos.left,
            top: pos.top,
            bottom: pos.bottom,
            minWidth: pos.width,
            width: 'max-content',
            maxWidth: 'calc(100vw - 16px)',
          }}
        >
          {options.map((option, index) => {
            const active = option.value === value;
            return (
              <button
                key={option.value}
                ref={(node) => { optionRefs.current[index] = node; }}
                type="button"
                role="option"
                aria-selected={active}
                tabIndex={index === activeIndex ? 0 : -1}
                className={active ? 'is-active' : ''}
                onFocus={() => setActiveIndex(index)}
                onClick={() => selectOption(index)}
              >
                {/* Board 15: a row's sample is longer horizontally than the
                    trigger's (24px against 12-18), and the word sits right of
                    it. The current row is gold; there are NO check marks - the
                    gold IS the selected state, the same rule the rest of the
                    chrome follows. */}
                {(option.menuPreview || option.preview) ? (
                  <span className="mobile-styled-select__row-preview" aria-hidden="true">
                    {option.menuPreview || option.preview}
                  </span>
                ) : null}
                <span>{option.label}</span>
              </button>
            );
          })}
        </div> : null}
        </MotionPresence>,
        document.body,
      )}
    </div>
  );
}

// Owner 2026-10-01: the rail's category discs read exactly like the desktop
// survey row's chips - the initial of each word ("Cameras" -> C, "Access
// Control" -> AC) - from the one shared helper, not the first two letters.
const categoryGlyph = getCategoryGlyphLabel;

const toHexColor = (value, fallback = '#d8a84e') => {
  const source = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(source)) return source;
  if (/^#[0-9a-f]{3}$/i.test(source)) {
    return `#${source.slice(1).split('').map((char) => `${char}${char}`).join('')}`;
  }
  const rgb = source.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!rgb) return fallback;
  return `#${rgb.slice(1, 4).map((part) => Math.max(0, Math.min(255, Number(part))).toString(16).padStart(2, '0')).join('')}`;
};

/**
 * The paint the combined swatch is shown, colour AND opacity together.
 *
 * MEASURED 2026-09-22 (phone): a rectangle with NO fill painted a solid WHITE
 * centre. The phone was sending the swatch `toHexColor(fillColor)`, and a hex
 * cannot carry "none" — a fill of #ffffff at 0% opacity came out #ffffff. The
 * desktop bar composes the two before it hands them over (AppShell:
 * `ensureRgbaOpacity(fillColor, fillOpacity / 100)`), which is why the same
 * rectangle reads empty there. This is that line, so the two bars now show the
 * one mark the same way, and nothing in the phone stylesheet paints this centre.
 */
const toSwatchPaint = (color, opacityPercent, fallback) => ensureRgbaOpacity(
  color || fallback,
  Math.max(0, Math.min(1, (opacityPercent ?? 100) / 100)),
);

/* ---------------------------------------------------------------------------
 * PASS 7 PHONE STRIP PRIMITIVES (owner-approved boards 1-7 / 15 / 16).
 *
 * The strip is a CENTRED row of 20px controls, 4px apart, on a painted 36px
 * band, and it must never scroll and never clip. Everything below exists so the
 * strip can be assembled per tool out of exactly the controls its board shows:
 * a hairline divider, a segmented toggle, and the samples the pills draw.
 *
 * INTENDED UX: the strip carries only what the boards call the essentials for
 * that tool. Anything the desktop bar shows and the strip does not lives one tap
 * away behind the "..." button, in the tool's own bottom sheet. Reference: the
 * approved artboards; the desktop bar shows everything because it has the room.
 * ------------------------------------------------------------------------- */

/** The board's 1px x 16px hairline, with its 5px of air on each side. */
const MobileStripDivider = () => (
  <span aria-hidden="true" className="mobile-pdf-properties__divider" />
);

/**
 * MobileStripSegmented — the Partial/Whole and Box/Lasso/Text toggles (boards 6
 * and 7). One quiet well, and the chosen segment turns its word and its glyph
 * gold. Deliberately NOT a raised thumb: the owner's selected-state ruling is
 * "the glyph turns gold, no fill and no border", and a sliding thumb is a fill.
 */
// `large` (owner 2026-12-21, KAL-962: "so small on my phone ... the pill is
// hugging the edges of the text"): the Select strip's toggle stands alone in its
// band, so it takes the band's room - a 28px well, 13px words, a 14px glyph and
// 10px of air each side of every segment - and sizes to its words. The band
// itself (and so the top bar) keeps its height.
function MobileStripSegmented({ ariaLabel, value, options, onChange, width, large = false }) {
  return (
    <div
      className={`mobile-pdf-properties__segmented${large ? ' mobile-pdf-properties__segmented--large' : ''}`}
      role="group"
      aria-label={ariaLabel}
      style={width ? { width } : undefined}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            aria-label={option.ariaLabel || option.label}
            className={active ? 'is-active' : ''}
            onClick={() => onChange?.(option.value)}
            data-press-label=""
          >
            <span>
              {option.icon ? <Icon name={option.icon} size={large ? 14 : 12} color="currentColor" /> : null}
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * The lasso's touch choices behind the Select strip's "...", as every other
 * tool strip keeps its extras (owner 2026-12-21, KAL-962: copy Drawboard's
 * phone select). Touch has no Shift, Alt or Space, so these give a finger the
 * same choices before it draws: add to the pick or take from it, and the three
 * ways a lasso picks, each with its own picture and an i that says what it does. They used to float over the foot of the page, on top of
 * the pinned bar and the picked-mark bar.
 */
function MobileLassoMore({ api }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    return watchLightPopover({
      contains: (target) => Boolean(wrapRef.current?.contains(target)),
      close: () => setOpen(false),
    });
  }, [open]);
  const [told, setTold] = useState(null);
  const operation = api?.lassoTouchOperation;
  const mode = api?.lassoTouchMode || 'window';
  return (
    <span className="mobile-pdf-lasso-more" ref={wrapRef}>
      <MobileStripDivider />
      <button
        type="button"
        className={`mobile-pdf-properties__more${open || operation === 'add' || operation === 'subtract' ? ' is-active' : ''}`}
        aria-label="More Lasso Select settings"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="5" cy="12" r="1.6" fill="currentColor" />
          <circle cx="12" cy="12" r="1.6" fill="currentColor" />
          <circle cx="19" cy="12" r="1.6" fill="currentColor" />
        </svg>
      </button>
      <MotionPresence open={open} kind="menu">
        {open ? (
          <div className="mobile-pdf-lasso-controls" role="group" aria-label="Lasso options" data-mobile-lasso-controls="true">
            {[['add', 'plus', 'Add to what is picked'], ['subtract', 'minus', 'Take from what is picked']].map(([id, icon, label]) => (
              <button
                key={id}
                type="button"
                className="mobile-pdf-lasso-controls__row"
                aria-pressed={operation === id}
                onClick={() => api?.setLassoTouchOperation?.(operation === id ? 'replace' : id)}
              >
                <Icon name={icon} size={20} color="currentColor" />
                <span>{label}</span>
              </button>
            ))}
            <div role="radiogroup" aria-label="What the lasso picks" className="mobile-pdf-lasso-controls__kinds">
              {LASSO_KINDS.map((kind) => (
                <Fragment key={kind.id}>
                  <div className="mobile-pdf-lasso-controls__kind">
                    <button
                      type="button"
                      role="radio"
                      className="mobile-pdf-lasso-controls__row"
                      aria-checked={mode === kind.id}
                      onClick={() => api?.setLassoTouchMode?.(kind.id)}
                    >
                      <Icon name={kind.icon} size={20} color="currentColor" />
                      <span>{kind.label}</span>
                      <span className="mobile-pdf-lasso-controls__tick" aria-hidden="true">
                        <Icon name="check" size={16} color="currentColor" />
                      </span>
                    </button>
                    <button
                      type="button"
                      className="mobile-pdf-lasso-controls__info"
                      aria-label={`What ${kind.label} does`}
                      aria-expanded={told === kind.id}
                      onClick={() => setTold((was) => (was === kind.id ? null : kind.id))}
                    >
                      <Icon name="infoCircle" size={18} color="currentColor" />
                    </button>
                  </div>
                  <Expander open={told === kind.id}><p>{kind.says}</p></Expander>
                </Fragment>
              ))}
            </div>
          </div>
        ) : null}
      </MotionPresence>
    </span>
  );
}

/** A line at its real weight — 12px in a pill, 24px in a menu row (board 15). */
const strokeSample = (width, length) => (
  <span
    style={{
      display: 'block',
      width: length,
      height: 0,
      borderTop: `${Math.max(1, Math.min(6, Number(width) || 1))}px solid currentColor`,
      borderRadius: 1,
    }}
  />
);

/* Board 15's four line-style samples, at the two lengths the board uses. Cloud
   is the Drawboard-style scallop: three bumps plus the two half-bumps that make
   the run read as a continuous edge. */
const LINE_STYLE_SAMPLE_ICONS = {
  solid: 'lineSampleSolid',
  dashed: 'lineSampleDashed',
  dotted: 'lineSampleDotted',
  longDash: 'lineSampleLongDash',
  dashDot: 'lineSampleDashDot',
  cloud: 'lineSampleCloud',
};
// Owner 2026-10-02 (phone/desktop consistency): the samples are the desktop's
// own Icons.jsx drawings (the phone's cloud used to be a redrawn scallop).
const lineStyleSample = (style, length) => (
  <Icon name={LINE_STYLE_SAMPLE_ICONS[style] || 'lineSampleSolid'} size={length} color="currentColor" />
);

/* Board 15's arrowhead drawings — the head itself, on a shaft, so the menu reads
   as "what the end of my arrow will look like" rather than as a list of words.
   Keys are the app's own arrowhead vocabulary (ARROWHEAD_STYLES). */
const arrowheadSample = (style, size) => {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true };
  const stroke = { stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round', strokeLinejoin: 'round' };
  if (style === 'none') {
    return <svg {...common}><path d="M3 12H21" {...stroke} /></svg>;
  }
  if (style === 'vShape' || style === 'openTriangle') {
    return (
      <svg {...common}>
        <path d="M3 12H21" {...stroke} />
        <path d="M15 7L21 12L15 17" {...stroke} />
      </svg>
    );
  }
  if (style === 'openCircle') {
    return (
      <svg {...common}>
        <path d="M3 12H15" {...stroke} />
        <circle cx="18" cy="12" r="3" {...stroke} />
      </svg>
    );
  }
  if (style === 'square') {
    return (
      <svg {...common}>
        <path d="M3 12H15" {...stroke} />
        <rect x="15" y="9" width="6" height="6" {...stroke} />
      </svg>
    );
  }
  if (style === 'diamond') {
    return (
      <svg {...common}>
        <path d="M3 12H15" {...stroke} />
        <path d="M18 9L21 12L18 15L15 12Z" {...stroke} />
      </svg>
    );
  }
  if (style === 'horizontalLine') {
    return (
      <svg {...common}>
        <path d="M3 12H18" {...stroke} />
        <path d="M18 7.5V16.5" {...stroke} />
      </svg>
    );
  }
  if (style === 'slash') {
    return (
      <svg {...common}>
        <path d="M3 12H18" {...stroke} />
        <path d="M15 16.5L21 7.5" {...stroke} />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M3 12H16" {...stroke} />
      <path d="M13 8L19 12L13 16Z" fill="currentColor" {...stroke} />
    </svg>
  );
};

/* Board 16's Arrow-ends drawings: lucide move-right / move-horizontal / minus,
   all the same length so the three read as one control changing its ends.
   These are the SHARED glyphs from src/Icons.jsx, which the desktop pass added
   for the identical dropdown in its own bar (board 10) - so the bar and the
   sheet draw the same three arrows. The phone pass had them inline because that
   set had not landed yet.
   The sizes are the sheet's own: 15px in the pill's preview, 18px in a menu row,
   where board 15 draws a row's sample longer than the trigger's. */
const ARROW_ENDS_OPTIONS = [
  { value: 'end', label: 'End', icon: 'moveRight' },
  { value: 'both', label: 'Both', icon: 'moveHorizontal' },
  { value: 'none', label: 'None', icon: 'arrowEndsNone' },
].map((option) => ({
  ...option,
  preview: <Icon name={option.icon} size={15} color="currentColor" />,
  menuPreview: <Icon name={option.icon} size={18} color="currentColor" />,
}));

/* ---------------------------------------------------------------------------
 * PASS 7 — THE LIVE TEXT-EDIT STRIP (2026-09-22).
 *
 * The strip that appears while a text box or a callout is being typed into is
 * the one phone strip no board covers, and until now it was the one strip that
 * scrolled: colour disc | "Arial" | "16" | B | I | U | S | "top left", which ran
 * off the right edge of a 402pt phone and worse at 375 and 390, so the alignment
 * control was unreachable with a thumb unless the row was dragged sideways.
 *
 * The boards' rule applies to it like every other strip — "essentials only; it
 * must NEVER scroll and NEVER clip; if a strip does not fit at 375px, move the
 * least essential control into the sheet" — so it is measured to fit now:
 *   colour disc | divider | font | size | divider | B I U S | alignment
 * and the two alignment AXES (desktop board 12 shows them as six buttons) live
 * in the sheet the alignment button opens. That button draws the horizontal
 * alignment in force, so the strip still says which way the text is set.
 *
 * The lists below are the DESKTOP bar's own lists (src/AppShell.jsx, the board-12
 * row), so the two platforms can never offer a different font or a different
 * size. Single-name fonts only — a CSS fallback stack drifts the Fabric text
 * cursor (gotcha 2026-04-08).
 * ------------------------------------------------------------------------- */
const MOBILE_FONT_FAMILY_OPTIONS = ['Arial', 'Helvetica', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana']
  .map((family) => ({ value: family, label: family }));

const MOBILE_FONT_SIZE_PRESETS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72];

/* The settings sheet shows all six fonts at once, each in its own face; the
   long two are shortened on the button (the accessible name stays the full
   one). */
const MOBILE_FONT_SHORT_NAMES = { 'Times New Roman': 'Times', 'Courier New': 'Courier' };

/* The numbers under each size slider, at even gaps (owner 2026-12-30). The ends
   are the tool's own limits; a cloud's Bump runs 1..20 (the desktop's clamp). */
const SHEET_SIZE_STOPS = {
  width: [1, 2, 5, 10, 20, 50],
  tape: [1, 2, 5, 10, 20, 50, 100],
  eraser: [1, 5, 10, 20, 50, 100],
  counter: [COUNTER_SIZE_MIN, 8, 16, 32, COUNTER_SIZE_MAX],
  bump: [1, 2, 5, 10, 20],
  text: [8, 12, 18, 36, 72],
};

/* Board 12 + the units ruling: a size field says "16 pt", never a bare "16". A
   size the presets do not hold — one typed on the desktop, one carried in by an
   imported mark — is prepended so the pill never lies about the text in force,
   exactly as the desktop dropdown does. */
const mobileFontSizeOptions = (current) => {
  const size = Number(current);
  const live = Number.isFinite(size) ? size : 16;
  const sizes = MOBILE_FONT_SIZE_PRESETS.includes(live)
    ? MOBILE_FONT_SIZE_PRESETS
    : [live, ...MOBILE_FONT_SIZE_PRESETS];
  return sizes.map((value) => ({ value: String(value), label: `${value} pt` }));
};

/* The app's own alignment glyphs (src/Icons.jsx, drawn for board 12), one per
   choice in the settings panel's two alignment rows (owner 2026-10-02). The
   live text strip's button draws the nine spots with the current one lit, as
   the desktop bar's does (KAL-1024). */
const ALIGNMENT_ICONS = {
  left: 'alignLeft', center: 'alignCenter', right: 'alignRight',
  top: 'alignTop', middle: 'alignMiddle', bottom: 'alignBottom',
};
/* UX 2026-09-16 (icon-set pass + sizing pass, merged): ONE glyph size per rail
   tier, and no per-glyph exceptions inside a tier. The rail used to run 19 with
   the Select cursor at 21, so Select was visibly the odd one out down a column
   where everything else lined up. The size now comes from RAIL_GLYPH for a rail
   tool and SUBTOOL_GLYPH for a sub-tool. 2026-09-22: those two constants are now
   the SAME 17, because the owner ruled the sub-tool chip up to the rail's 28px -
   one chip size on the phone. They stay two names so a future tier can move on
   its own, and because the region sub-strip passes no glyph at all and so already
   drew the rail's. Each glyph sits at the same fill inside its own chip -
   0.57 since the 2026-09-16 phone sweep, where it used to be two thirds.
   Do not pass a bare number here. */
const RailButton = ({ active, disabled = false, icon, label, glyph = RAIL_GLYPH, onClick, children, ...buttonProps }) => {
  const tip = useTooltip();
  return (
  <button
    type="button"
    className={`mobile-pdf-tools__button${active ? ' is-active' : ''}`}
    aria-label={label}
    // A tool (one passed `active`) tells a screen reader whether it is on; a
    // plain action such as History or More passes none and stays a button.
    aria-pressed={railButtonPressed(active)}
    // UX 2026-09-16: on a tablet or a narrow desktop window this shell gets a
    // real pointer, so the hover hint names the key that arms the tool
    // ("Rectangle  R") exactly as the desktop chip does. A finger never sees
    // it, and the aria-label stays the plain name so a screen reader never
    // reads the keycap as part of the control's name. The shared tooltip
    // adds the keycap itself (tooltipForLabel inside makeTooltipBinding).
    {...tip(label, 'left')}
    disabled={disabled}
    onClick={onClick}
    {...buttonProps}
  >
    {children || <Icon name={icon} size={glyph} color="currentColor" />}
  </button>
  );
};

/* The Text card's "Text size" field. Review 2026-09-23: it used to save on
   every keystroke, so typing 24 on a picked text box saved 2 and then 24 (two
   undo steps, and collaborators saw 2pt text in between). It now keeps a draft
   while typing (and may be cleared), and saves once on blur or Enter,
   clamped to the live editor's 6-200 range; an empty or invalid draft puts
   the current size back.
   Hardening 2026-09-23: the iOS number keypad has no Enter and closing the
   sheet can unmount the field without a blur, which lost the typed size. A
   pending valid draft is now also saved when the field unmounts - once (the
   draft is cleared by whichever save runs first), clamped, and not at all
   when it equals the current size (resolveFontSizeDraft). */
function MobileFontSizeField({ value, onCommit }) {
  const [draft, setDraftState] = useState(null);
  // The draft is read from a ref so Enter-then-blur (or Escape-then-blur)
  // settles exactly once, whatever render the blur handler came from.
  const draftRef = useRef(null);
  const setDraft = (next) => {
    draftRef.current = next;
    setDraftState(next);
  };
  // The latest size and save callback, for the unmount save below.
  const latestRef = useRef({ value, onCommit });
  latestRef.current = { value, onCommit };
  const shown = draft ?? String(value ?? 16);
  const commit = () => {
    const pending = draftRef.current;
    if (pending === null) return;
    setDraft(null);
    const fontSize = resolveFontSizeDraft(pending, value);
    if (fontSize !== null) onCommit?.(fontSize);
  };
  useEffect(() => () => {
    const pending = draftRef.current;
    draftRef.current = null;
    const fontSize = resolveFontSizeDraft(pending, latestRef.current.value);
    if (fontSize !== null) latestRef.current.onCommit?.(fontSize);
  }, []);
  return (
    <input
      inputMode="numeric"
      aria-label="Font size"
      value={shown}
      onChange={(event) => setDraft(event.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/* The Text card's alignment rows, shared by the settings panel (text defaults)
   and the live text-edit strip's alignment button (the editor's own state).
   `keepFocus` is the live editor's pointerdown guard; the defaults panel passes
   none. Labels are the panel's own ("Left horizontal alignment", US "Center"). */
function MobileTextAlignmentCard({ textAlign = 'left', verticalAlign = 'top', onTextAlign, onVerticalAlign, keepFocus, canMoveUpDown = true }) {
  // One row (KAL-1064): across, then up and down, three each.
  return (
    <SheetSection className="mobile-tool-sheet__alignment">
      <SheetRow label="Align" className="is-pair">
        <div className="mobile-tool-sheet__seg mobile-pdf-text-defaults__alignments" role="toolbar" aria-label="Text alignment">
          {['left', 'center', 'right'].map((alignment) => (
            <button
              key={alignment}
              type="button"
              aria-label={`${alignment[0].toUpperCase()}${alignment.slice(1)} horizontal alignment`}
              aria-pressed={textAlign === alignment}
              className={textAlign === alignment ? 'is-active' : ''}
              onPointerDown={keepFocus}
              onClick={() => onTextAlign?.(alignment)}
            >
              <Icon name={ALIGNMENT_ICONS[alignment]} size={18} color="currentColor" />
            </button>
          ))}
        </div>
        {/* KAL-1024: callouts too. A box that hugs its words has nowhere to
            move them, so its other two rows are dimmed. */}
        <div className="mobile-tool-sheet__seg mobile-pdf-text-defaults__alignments" role="toolbar" aria-label="Vertical text alignment">
          {['top', 'middle', 'bottom'].map((alignment) => (
            <button
              key={alignment}
              type="button"
              aria-label={`${alignment === 'middle' ? 'Center' : `${alignment[0].toUpperCase()}${alignment.slice(1)}`} vertical alignment`}
              aria-pressed={verticalAlign === alignment}
              className={verticalAlign === alignment ? 'is-active' : ''}
              disabled={!textAlignRowIsLive(alignment, { verticalAlign, canMoveUpDown })}
              onPointerDown={keepFocus}
              onClick={() => onVerticalAlign?.(alignment)}
            >
              <Icon name={ALIGNMENT_ICONS[alignment]} size={18} color="currentColor" />
            </button>
          ))}
        </div>
      </SheetRow>
    </SheetSection>
  );
}

/* The Text side's Size row: the font-size presets as a slider and the typed
   field beside it (MobileFontSizeField keeps its save-once contract). A drag
   shows its value as it goes and saves ONCE on release, so dragging over a
   picked text box is one undo step, not one per preset passed. */
function MobileTextSizeRow({ value, onCommit }) {
  const [sliding, setSliding] = useState(null);
  const shown = sliding ?? value;
  return (
    <SheetRow label="Size">
      <SheetScaleSlider
        ariaLabel="Text size"
        stops={SHEET_SIZE_STOPS.text}
        value={shown}
        unit="pt"
        onSlide={setSliding}
        onRelease={(fontSize) => {
          setSliding(null);
          if (fontSize !== Number(value)) onCommit?.(fontSize);
        }}
      />
      <label className="mobile-tool-sheet__field">
        <MobileFontSizeField value={shown} onCommit={onCommit} />
        <span aria-hidden="true">pt</span>
      </label>
    </SheetRow>
  );
}

// Demo zoom-fit dropdown lists ONLY the fit modes (demo constants.tsx:92-96:
// Fit Page / Fit Width / Fit Height). 'manual' is the pinch-zoom RESULT state,
// never a menu choice, so it's filtered out here — keeps parity with the demo's
// 3-item fit menu while surfacing Fit Height (now that it's wired end-to-end in
// the pdf.js viewer: zoomController FIT_HEIGHT + PDFViewer handleZoomModeSelect).
const ZOOM_FIT_OPTIONS = ZOOM_MODE_OPTIONS.filter((option) => option.id !== 'manual');

export function MobilePdfViewerHeader({ id, documentName, onBack, topToolbarApi, bottomToolbarApi, activeSpace = null, onOpenSpaces = null, onTurnOffSpace = null, driveSync = null, onOpenDriveSync = null, viewToggles = null, canShare = false }) {
  const tip = useTooltip();
  // OWNER DECISION 2 (2026-07-12): the page pill has two tap zones — the
  // fraction opens an inline page-jump input (type-to-jump), the chevron opens
  // the zoom/fit dropdown ONLY. The old combined page+zoom single surface is
  // gone. (demo App.tsx:462-475 inline input; :1215-1239 pill; :410-428 menu.)
  const [pageEditing, setPageEditing] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [shareExportOne] = useState(() => isFeatureOn('share-export-one'));
  const pagesRef = useRef(null);
  const dismissInsideRefs = useMemo(() => [pagesRef], []);
  // Drive, Share and page count all affect the width. If the controls wrap,
  // keep Undo/Redo beside Back and center page navigation on the next row.
  useLayoutEffect(() => {
    const pages = pagesRef.current;
    if (!pages || typeof ResizeObserver === 'undefined') return;
    const header = pages.parentElement;
    const groups = [pages.previousElementSibling, pages, pages.nextElementSibling];
    const measure = () => {
      const style = getComputedStyle(header);
      const available = header.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      // Equal gutters keep the page control on the screen axis even when
      // there is a single Back button opposite both history buttons.
      const [left, middle, right] = groups.map(group => group.getBoundingClientRect().width);
      const needed = middle + 2 * Math.max(left, right);
      header.toggleAttribute('data-wrap-pages', needed > available);
    };
    measure();
    const observer = new ResizeObserver(measure);
    [header, ...groups].forEach(group => observer.observe(group));
    return () => observer.disconnect();
  }, []);
  const title = documentName || 'Document';
  const pageDigits = formatPageTotal(bottomToolbarApi?.numPages).length;
  // Live scale, straight off the same state the desktop zoom field shows.
  const rawZoomPercent = Math.round(bottomToolbarApi?.zoomScale * 100);
  const zoomPercent = Number.isFinite(rawZoomPercent) && rawZoomPercent > 0 ? rawZoomPercent : 100;

  const openPageEdit = () => {
    setZoomOpen(false);
    setPageEditing(true);
  };

  const toggleZoom = () => {
    setPageEditing(false);
    setZoomOpen((open) => !open);
  };
  // Back closes the zoom menu or the page-jump field before it leaves the
  // document (R3-Y).
  useBackLayer(zoomOpen, () => setZoomOpen(false));
  useBackLayer(pageEditing, () => setPageEditing(false));

  return (
    /* UX 2026-09-21 (pass 7, board 1): the header does NOT show the PDF name.
       A phone header has room for three things and the name was pushing the
       page cluster and undo/redo into each other; the name is on the document
       list you came from, and it stays here as this bar's accessible name so a
       screen reader still announces which document is open. */
    <header id={id} className="mobile-pdf-header" data-mobile-pdf-header="true" aria-label={title}>
      <DismissBarrier
        active={pageEditing || zoomOpen}
        insideRefs={dismissInsideRefs}
        onDismiss={() => {
          setPageEditing(false);
          setZoomOpen(false);
        }}
      />
      <div className="mobile-pdf-header__document">
        {/* UX 2026-09-16: one glyph size for every action icon in this bar.
            Back, the two page chevrons and undo/redo all draw at HEADER_GLYPH,
            so the same chevron is never two different sizes side by side — back
            used to be a third bigger than the identical page chevron two
            controls to its right. The zoom disclosure caret stays smaller on
            purpose: it reads as a caret beside a label, not as an action
            icon. */}
        <button type="button" className="mobile-pdf-header__icon" aria-label="Back to documents" onClick={(event) => {
          // KAL-461: what you were typing in a panel is saved before you leave.
          commitPanelTyping();
          // KAL-963: the document slides out to the right, back to the list.
          slideScreens('pop', () => onBack?.(event));
        }}>
          <Icon name="chevronLeft" size={HEADER_GLYPH} color="currentColor" />
        </button>
        {!shareExportOne && (
        <>
        {/* First-run walk #7: export was only reachable through the rail's
            unlabeled kebab. Same action as its "Export annotated PDF" row;
            the kebab row stays. */}
        <button
          type="button"
          className="mobile-pdf-header__icon mobile-pdf-header__export"
          aria-label="Export"
          {...tip('Export annotated PDF', 'left')}
          data-mobile-header-export="true"
          disabled={!bottomToolbarApi?.exportAnnotatedPdf}
          onClick={() => {
            commitPanelTyping();
            if (bottomToolbarApi?.exportPdfWithOptions) {
              window.dispatchEvent(new CustomEvent(OPEN_EXPORT_PDF_EVENT));
              return;
            }
            bottomToolbarApi?.exportAnnotatedPdf?.();
          }}
        >
          {/* Design review 2026-10-27: the download glyph, as on the
              desktop top bar's Export (it was the share glyph here). */}
          <Icon name="download" size={HEADER_GLYPH} color="currentColor" />
        </button>
        </>
        )}
        {/* Nightly (flag 'drive-sync-back'): a document linked to a OneDrive
            or Google Drive file; AppShell owns the card (DriveSyncButton.jsx). */}
        {driveSync && (
          <button
            type="button"
            className="mobile-pdf-header__icon"
            aria-label={drivePlace(driveSync.link)}
            data-drive-sync-button="phone"
            onClick={() => { commitPanelTyping(); onOpenDriveSync?.(); }}
          >
            <Icon name={driveIcon(driveSync.link)} size={HEADER_GLYPH} color="currentColor" />
          </button>
        )}
        {/* Nightly (flag 'viewer-share'): share this document; AppShell owns
            the dialog, as for Export's choices. */}
        {!shareExportOne && isFeatureOn('viewer-share') && (canShare && (
          <button
            type="button"
            className="mobile-pdf-header__icon"
            aria-label="Share"
            data-viewer-share="true"
            onClick={() => {
              commitPanelTyping();
              window.dispatchEvent(new CustomEvent(OPEN_VIEWER_SHARE_EVENT));
            }}
          >
            <Icon name="share" size={HEADER_GLYPH} color="currentColor" />
          </button>
        ))}
      </div>

      <div className="mobile-pdf-header__pages" ref={pagesRef}>
        <button
          type="button"
          className="mobile-pdf-header__page-nav"
          aria-label="Previous page"
          disabled={(bottomToolbarApi?.pageNum || 1) <= 1}
          onClick={bottomToolbarApi?.goToPreviousPage}
        >
          {/* UX 2026-09-16: same HEADER_GLYPH as Back and undo/redo. */}
          <Icon name="chevronLeft" size={HEADER_GLYPH} color="currentColor" />
        </button>

        <div
          className={`mobile-pdf-header__page-pill${(pageEditing || zoomOpen) ? ' is-open' : ''}${zoomOpen ? ' is-zoom-open' : ''}${pageDigits > 3 ? ' is-long' : ''}`}
          style={{ '--mobile-page-digits': pageDigits }}
        >
          {pageEditing ? (
            <span className="mobile-pdf-header__page-frac">
              <input
                className="mobile-pdf-header__page-input"
                aria-label="Page number"
                inputMode="numeric"
                autoFocus
                /* Uncontrolled while open (2026-09-23 rail audit): the value
                   returns from PDFViewer a render late, so a controlled field
                   snapped back between fast keystrokes and dropped digits.
                   Enter / blur commit this DOM value. */
                defaultValue={bottomToolbarApi?.pageInputValue ?? ''}
                onFocus={(event) => event.target.select()}
                onChange={(event) => {
                  const clean = event.target.value.replace(/\D/g, '');
                  if (clean !== event.target.value) event.target.value = clean;
                  bottomToolbarApi?.handlePageInputChange?.(event);
                }}
                onKeyDown={(event) => {
                  bottomToolbarApi?.handlePageInputKeyDown?.(event);
                  if (event.key === 'Enter') setPageEditing(false);
                }}
                onBlur={(event) => {
                  bottomToolbarApi?.handlePageInputBlur?.(event);
                  setPageEditing(false);
                }}
              />
              <span className="mobile-pdf-header__page-total">/ {formatPageTotal(bottomToolbarApi?.numPages, bottomToolbarApi?.activeSpaceHasNoPages)}</span>
            </span>
          ) : (
            /* UX: the WHOLE "n / N" fraction is the page-jump tap zone (owner
               decision 2) — flex-grows to fill the pill left of the chevron so
               it's a comfortable target, not just the ordinal digit. */
            <button
              type="button"
              className="mobile-pdf-header__page-frac"
              aria-label="Jump to page"
              onClick={openPageEdit}
            >
              {bottomToolbarApi?.activeSpaceHasNoPages ? 0 : (bottomToolbarApi?.pageNum || 1)}
              <span className="mobile-pdf-header__page-total">/ {formatPageTotal(bottomToolbarApi?.numPages, bottomToolbarApi?.activeSpaceHasNoPages)}</span>
            </button>
          )}
          {/* Owner 2026-10-02 (second verdict: "Put the chevron back"): the
              pill's second tap zone is the bare chevron again, as it was
              before the zoom % was folded into the pill. The live zoom number
              lives in the menu, between minus and plus. */}
          {/* #1985, KAL-1064: the chevron opens the View drawer: the desktop
              View card's switches, Fit, and the zoom as a slider with a
              field, lowest and nearest the thumb. */}
          {viewToggles ? (
            <button
              type="button"
              className="mobile-pdf-header__page-chevron"
              aria-label="View"
              aria-haspopup="dialog"
              aria-expanded={viewOpen}
              data-view-strip-toggle="true"
              onClick={() => { setPageEditing(false); setViewOpen(true); }}
            >
              <Icon name="chevronDown" size={11} color="currentColor" />
            </button>
          ) : (
          <button
            type="button"
            className="mobile-pdf-header__page-chevron"
            aria-label="Zoom and fit options"
            aria-haspopup="true"
            aria-expanded={zoomOpen}
            onClick={toggleZoom}
          >
            <Icon name="chevronDown" size={11} color="currentColor" />
          </button>
          )}

          {/* The zoom menu hangs off the pill itself (it is the pill's child):
              it shares the pill's surface, border and radius and opens
              downward from the pill's bottom edge, its width growing out of
              the pill's own. It stays mounted so it can animate BOTH in and
              out via CSS, the close being the open played backwards;
              visibility flips off only once the close has finished, so it
              leaves the tab order when closed. prefers-reduced-motion drops
              the motion. */}
          {bottomToolbarApi && !viewToggles && (
            <div
              className={`mobile-pdf-header__zoom-menu${zoomOpen ? ' is-open' : ''}`}
              aria-hidden={!zoomOpen}
            >
              {/* UX 2026-09-16 (phone reach pass): minus and plus step by exactly
                  the desktop's 1.25x per tap and honour the same 1%-4000% limits
                  (they call the very same zoomOut/zoomIn the desktop toolbar
                  uses). Owner 2026-10-02: "put the numbers between the minus
                  and plus" - the live reading sits centred between them, in
                  the rows' quiet face with tabular digits so it never jiggles
                  as it changes. The menu stays open so you can tap
                  repeatedly. */}
              <div className="mobile-pdf-header__zoom-steppers" role="group" aria-label="Zoom level">
                <button
                  type="button"
                  aria-label="Zoom out"
                  disabled={zoomPercent <= MOBILE_ZOOM_MIN_PERCENT}
                  onClick={() => bottomToolbarApi.zoomOut?.()}
                >
                  <Icon name="minus" size={HEADER_GLYPH} color="currentColor" />
                </button>
                <span className="mobile-pdf-header__zoom-percent" aria-live="polite">{`${zoomPercent}%`}</span>
                <button
                  type="button"
                  aria-label="Zoom in"
                  disabled={zoomPercent >= MOBILE_ZOOM_MAX_PERCENT}
                  onClick={() => bottomToolbarApi.zoomIn?.()}
                >
                  <Icon name="plus" size={HEADER_GLYPH} color="currentColor" />
                </button>
              </div>
              <div className="mobile-pdf-header__zoom-fits" role="listbox" aria-label="Zoom and fit mode">
                {ZOOM_FIT_OPTIONS.map((option) => (
                  <button
                    type="button"
                    key={option.id}
                    role="option"
                    aria-selected={bottomToolbarApi.zoomMode === option.id}
                    className={bottomToolbarApi.zoomMode === option.id ? 'is-active' : ''}
                    onClick={() => {
                      bottomToolbarApi.handleZoomModeSelect(option.id);
                      setZoomOpen(false);
                    }}
                  >
                    <span>{option.label}</span>
                    {bottomToolbarApi.zoomMode === option.id && <Icon name="check" size={14} color="currentColor" />}
                  </button>
                ))}
              </div>
              {/* Drawboard gap #10: View > page grid overlay. */}
              <PageGridToggle render={({ on, toggle }) => (
                <div className="mobile-pdf-header__zoom-fits">
                  <button
                    type="button"
                    aria-pressed={on}
                    data-page-grid-toggle="true"
                    className={on ? 'is-active' : ''}
                    onClick={toggle}
                  >
                    <span>Page grid</span>
                    {on && <Icon name="check" size={14} color="currentColor" />}
                  </button>
                  {/* Nightly (flag 'grid-settings'): the spacing, under the row. */}
                  {on && isFeatureOn('grid-settings') && <PageGridSettingsPanel on={on} toggle={toggle} phone showSwitch={false} />}
                </div>
              )} />
              <SnappingToggle render={({ on, toggle }) => (
                <div className="mobile-pdf-header__zoom-fits">
                  <button
                    type="button"
                    aria-pressed={on}
                    data-snapping-toggle="true"
                    className={on ? 'is-active' : ''}
                    onClick={toggle}
                  >
                    <span>{isFeatureOn('snap-content') ? 'Snap to marks' : 'Snapping'}</span>
                    {on && <Icon name="check" size={14} color="currentColor" />}
                  </button>
                </div>
              )} />
              {/* Nightly (flag 'dark-pages'): light-on-dark pages. */}
              <DarkPagesToggle render={({ on, toggle }) => (
                <div className="mobile-pdf-header__zoom-fits">
                  <button
                    type="button"
                    aria-pressed={on}
                    data-dark-pages-toggle="true"
                    className={on ? 'is-active' : ''}
                    onClick={toggle}
                  >
                    <span>Dark pages</span>
                    {on && <Icon name="check" size={14} color="currentColor" />}
                  </button>
                </div>
              )} />
              {/* Nightly (flag 'snap-content'): snap to the PDF's own drawing. */}
              {isFeatureOn('snap-content') && (
                <SnapContentToggle render={({ on, toggle }) => (
                  <div className="mobile-pdf-header__zoom-fits">
                    <button
                      type="button"
                      aria-pressed={on}
                      data-snapping-drawing="true"
                      className={on ? 'is-active' : ''}
                      onClick={toggle}
                    >
                      <span>Snap to drawing</span>
                      {on && <Icon name="check" size={14} color="currentColor" />}
                    </button>
                  </div>
                )} />
              )}
            </div>
          )}
          {/* Keeps dark pages applied while the menu above is closed. */}
          <DarkPagesToggle render={() => null} />
        </div>

        <button
          type="button"
          className="mobile-pdf-header__page-nav"
          aria-label="Next page"
          disabled={(bottomToolbarApi?.pageNum || 1) >= (bottomToolbarApi?.numPages || 1)}
          onClick={bottomToolbarApi?.goToNextPage}
        >
          {/* UX 2026-09-16: same HEADER_GLYPH as Back and undo/redo. */}
          <Icon name="chevronRight" size={HEADER_GLYPH} color="currentColor" />
        </button>

      </div>

      {/* View-only (ReadOnlyGate.css): dimmed and inert for a viewer, like the
          desktop undo/redo cluster. */}
      <div className="mobile-pdf-header__history" data-readonly-disabled="true">
        <button
          type="button"
          className="mobile-pdf-header__icon"
          aria-label="Undo"
          // Keep focus where it was (a keyboard Enter then finishes a polygon,
          // not presses Undo again), as the desktop buttons do.
          onMouseDown={(event) => event.preventDefault()}
          disabled={!topToolbarApi?.canUndo}
          onClick={topToolbarApi?.onUndo || undefined}
        >
          {/* UX: share the desktop undo arrow without changing the phone touch target. */}
          <Icon name="undo" size={HISTORY_GLYPH} color="currentColor" />
        </button>
        <button
          type="button"
          className="mobile-pdf-header__icon"
          aria-label="Redo"
          // Keep focus where it was (a keyboard Enter then finishes a polygon,
          // not presses Redo again), as the desktop buttons do.
          onMouseDown={(event) => event.preventDefault()}
          disabled={!topToolbarApi?.canRedo}
          onClick={topToolbarApi?.onRedo || undefined}
        >
          {/* UX: share the desktop redo arrow without changing the phone touch target. */}
          <Icon name="redo" size={HISTORY_GLYPH} color="currentColor" />
        </button>
      </div>
      {/* Owner 2026-12-08: with 'share-export-one' the Share button (every
          export inside it) lives at the foot of the tool rail, where the
          drawing-preferences hand was (MobilePdfViewerToolRail). */}
      {/* Spaces chunk B: the active space, floating just under the top bar
          (and under a tool strip when one is open - see the CSS). The words
          open the Spaces sheet; x turns the space off. Hidden while drawing
          a space's areas: it sat over the top of the page and blocked
          starting an area there (owner 2026-10-01). */}
      {/* (Owner 2026-10-07, survey bar round: the Survey chip that sat here
          is gone - the survey strip names Survey and ends with "Done".) */}
      {activeSpace && !bottomToolbarApi?.regionEditing && (
        <div className="mobile-pdf-header__space">
          <ActiveSpaceChip
            name={activeSpace.name}
            pageCount={activeSpace.pageCount}
            onOpen={onOpenSpaces}
            onTurnOff={onTurnOffSpace}
          />
        </div>
      )}
      {viewToggles && (
        <ViewSheet
          open={viewOpen}
          onClose={() => setViewOpen(false)}
          api={bottomToolbarApi}
          percent={zoomPercent}
          toggles={viewOpen ? viewToggles() : null}
        />
      )}
    </header>
  );
}

export function MobileToolProperties({ api, onOpenSurveyList }) {
  const topOverlayRef = useViewerTopOverlayRef();
  const survey = api?.showSurveyPanel && !api.regionEditing ? api.surveyToolbar : null;
  const showSurveyPlacement = Boolean(survey
    && ['survey-marker', 'pan', 'select'].includes(api.activeTool)
    && (!api.contextTool || api.contextTool === api.activeTool));

  return (
    <div className="mobile-pdf-properties-stack" ref={survey ? topOverlayRef : null}>
      <MobileStripPresence api={api}>
        {survey && <MobileSurveyProperties survey={survey} onOpenSurveyList={onOpenSurveyList} />}
      </MobileStripPresence>
      <MobileStripPresence api={api}>
        <MobileActiveToolProperties api={api} showSurveyPlacement={showSurveyPlacement} />
      </MobileStripPresence>
    </div>
  );
}

function MobileSurveyProperties({ survey, onOpenSurveyList }) {
  const topOverlayRef = useViewerTopOverlayRef();
  return (
    <div className="mobile-pdf-properties mobile-pdf-properties--survey" data-mobile-tool-properties="true" role="toolbar" aria-label="Survey placement" ref={topOverlayRef}>
      {/* App-styled dropdown (OWNER DECISION 3) replaces the OS module roller. */}
      {/* Owner 2026-09-30 (survey bar design, decided after a design review):
            [ Module v ]   (centred)
          - The pill is exactly as wide as its LONGEST module name
            (fitOptions: every name sits invisibly in one grid cell), so
            switching module never moves anything; it shrinks and
            ellipsises only when the row runs out of room.
          - (The "Reuse" switch is gone, owner 2026-10-26: the category
            always stays picked, the first one by default.)
          Owner 2026-10-07 (survey bar round, after a debate - the floating
          Survey chip under the top bar is gone): the strip names the mode
          itself and is the way out, the desktop bar's twin:
            [glyph template v]  [ Module v ]   Done
          The template is a menu (switch template); it is the one item
          that gives way when the strip runs out of room (ellipsis). "Done"
          leaves Survey with an Undo toast; 44px finger target. */}
      {/* From 15 templates (lead decision 2026-10-13, long lists) the menu
          is the phone's list sheet - "Find a template" and the 3 most
          recently used on top - like the desktop template menu; the trigger
          looks the same. */}
      {onOpenSurveyList && (survey.templates || []).length >= SURVEY_LIST_SEARCH_FROM ? (
        <div className="mobile-styled-select mobile-pdf-properties__survey-template">
          <button
            type="button"
            className="mobile-styled-select__trigger"
            aria-haspopup="dialog"
            aria-label={`Survey template: ${survey.templateName || 'Survey'}`}
            data-survey-template-menu="sheet"
            onClick={() => onOpenSurveyList('templates')}
          >
            <span className="mobile-styled-select__preview" aria-hidden="true"><Icon name="survey" size={14} color="var(--accent)" /></span>
            <span>{survey.templateName || 'Survey'}</span>
            <Icon name="chevronDown" size={9} color="currentColor" />
          </button>
        </div>
      ) : (
        <MobileStyledSelect
          className="mobile-pdf-properties__survey-template"
          ariaLabel="Survey template"
          leading={<Icon name="survey" size={14} color="var(--accent)" />}
          value={survey.templateId || ''}
          placeholder={survey.templateName || 'Survey'}
          options={(survey.templates || []).map((template) => ({ value: template.id, label: template.name }))}
          onChange={(value) => survey.onSelectTemplate?.(value)}
        />
      )}
      <MobileStyledSelect
        className="mobile-pdf-properties__survey-module"
        ariaLabel="Survey module"
        fitOptions
        disabled={!survey.modules?.length}
        placeholder="No modules"
        value={survey.selectedModuleId || ''}
        options={(survey.modules || []).map((module) => ({ value: module.id, label: module.name || 'Untitled Module' }))}
        onChange={(value) => survey.onSelectModule?.(value)}
      />
      {/* A rule keeps the module and "Exit" from reading as one phrase. */}
      <span aria-hidden="true" className="mobile-pdf-properties__divider mobile-pdf-properties__done-rule" />
      <button
        type="button"
        className="mobile-pdf-properties__done"
        aria-label="Exit Survey mode"
        onClick={() => survey.onExit?.()}
      >
        Exit
      </button>
    </div>
  );
}

// The drawer's preview; a line shows its own Start and End heads, a pen its type.
function ToolSheetPreview({ api, tool, endsOn, preview }) {
  const ends = useLineEndingsControl(api, tool);
  const penType = usePenType();
  const headed = endsOn && ends && !preview.measure && (preview.kind === 'line' || preview.kind === 'polyline');
  return (
    <SheetPreview
      {...preview}
      penType={isFeatureOn('pen-types') ? penType : 'basic'}
      ends={headed ? { start: ends.start, end: ends.end } : preview.ends}
    />
  );
}

function MobileActiveToolProperties({ api, showSurveyPlacement }) {
  const tip = useTooltip();
  const polylineCurve = usePolylineCurve();
  const toolHatch = useToolHatch();
  // 2026-07-12 (Phase E, demo parity): which colour control has the shared
  // CompactColorPicker takeover open. null | 'textColor' | 'fill' | 'stroke'
  // | 'fontColorLive'. Replaces the old OS <input type=color> swatches so
  // every mobile colour control reuses the app's one shared picker (project
  // rule: color_picker_unified).
  const [colorPicker, setColorPicker] = useState(null);
  // The Counter's list of counts, in the drawer's place.
  const [countsOpen, setCountsOpen] = useState(false);
  const [textDefaultsOpen, setTextDefaultsOpen] = useState(false);
  // Phase F (motion & feel): the text-defaults sheet gets the shared bottom-sheet
  // motion — finger-follow drag off the handle, dy>82/vy>0.65 dismiss, spring-
  // back, and a 170ms slide-down exit before the portal unmounts (demo
  // AnnotationEditPanel.tsx:141-199 / inv-demo §17).
  const {
    motionStyle: textSheetMotionStyle,
    backdropStyle: textSheetBackdropStyle,
    sheetProps: textSheetProps,
    requestClose: requestTextSheetClose,
  } = useMobileSheetMotion(() => { setTextDefaultsOpen(false); setColorPicker(null); setCountsOpen(false); }, { open: textDefaultsOpen });
  // KAL-460: the tool settings sheet is modal (focus in, Tab stays in, Escape
  // closes, focus back to "..."). Not while a text box is being typed in: the
  // alignment sheet must leave focus on the text so the edit stays open.
  const textSheetFocusRef = useSheetFocus(
    textDefaultsOpen && !api?.richTextEditor,
    // Escape in the color picker or the counts goes back to the drawer.
    () => {
      if (colorPicker) setColorPicker(null);
      else if (countsOpen) setCountsOpen(false);
      else requestTextSheetClose();
    },
    textSheetProps.ref,
  );
  /* RESTORED 2026-09-23 (owner: "We had panels for every single annotation ...
     I hope we didn't lose what we had before"). The panel above is the ONE
     "<Tool> settings" panel again - opened from the "..." at the end of every
     tool strip, from "Aa" on a text box or callout (its Text side), and from the
     live text strip's alignment button (its alignment card). The row-list
     sheets that replaced it on 2026-09-22 (the arrow / counter "..." sheet, the
     "Aa" Text sheet and the Text alignment sheet) are gone; their controls live
     in the panel's cards. */
  const [textDefaultsTab, setTextDefaultsTab] = useState('text');
  const [textShapeColorSection, setTextShapeColorSection] = useState('fill');
  const tool = api?.contextTool || api?.activeTool;
  // Every strip below lies over the top of the PDF scroll area; registering it
  // gives the viewer scroll room to move the page out from under it (owner
  // 2026-09-23, src/utils/viewerTopOverlay.js).
  const topOverlayRef = useViewerTopOverlayRef();
  const textMarkup = getMobileTextMarkupPresentation(api);
  const liveTextEditing = Boolean(api?.richTextEditor);
  const wasLiveTextEditingRef = useRef(liveTextEditing);
  // A pinned tool's Settings (KAL-1066): the pin is armed, and this is the
  // sheet its changes go through. Arming it can switch the tool a moment
  // later, which must not shut the sheet that was asked for.
  const settingsAskedAtRef = useRef(0);
  useEffect(() => {
    const onAsk = (event) => {
      settingsAskedAtRef.current = Date.now();
      setColorPicker(null);
      setTextShapeColorSection(event.detail?.tool === 'counter' ? 'fill' : 'stroke');
      setTextDefaultsTab('shape');
      setTextDefaultsOpen(true);
    };
    window.addEventListener(OPEN_TOOL_SETTINGS_EVENT, onAsk);
    return () => window.removeEventListener(OPEN_TOOL_SETTINGS_EVENT, onAsk);
  }, []);

  useEffect(() => {
    // Close every tool-scoped popover/sheet when the active tool changes so a
    // stale colour picker or edit sheet never bleeds across tools. Starting or
    // ending a live text edit closes it too: the panel shows the editor's
    // alignment card while typing and the tool's defaults otherwise, so one must
    // never carry over into the other.
    // Owner 2026-10-02 (Test 21, "nothing ever disappears abruptly"): while
    // one live edit carries on, a flip of the context tool under it is not a
    // reason to yank the Font color / alignment sheet away mid-gesture - that
    // unmount has no slide. Those sheets close on a real dismiss only.
    const editContinues = wasLiveTextEditingRef.current && liveTextEditing;
    wasLiveTextEditingRef.current = liveTextEditing;
    if (editContinues || Date.now() - settingsAskedAtRef.current < 500) return;
    setColorPicker(null);
    setCountsOpen(false);
    setTextDefaultsOpen(false);
    api?.setShowAnnotationColorPicker?.(false);
  }, [tool, liveTextEditing]);

  if (!api) return null;

  if (api.regionEditing && api.regionToolbarApi) {
    const region = api.regionToolbarApi;
    return (
      // Owner 2026-10-26: no Cancel, no Full page. Delete takes the picked
      // area away (the rail's Erase takes any area away by touch; deleting
      // every area gives the whole page back), and Done - the house check,
      // as in every Select / Edit mode - leaves keeping the areas, as does
      // picking any drawing group in the rail. Undo takes either back.
      <div className="mobile-pdf-properties mobile-pdf-properties--actions" data-mobile-tool-properties="true" role="toolbar" aria-label="Area editing" ref={topOverlayRef}>
        <button type="button" disabled={!region.canDelete} onClick={region.deleteSelected}>Delete</button>
        <button
          type="button"
          className="mobile-pdf-properties__done"
          data-glyph-only=""
          aria-label="Done"
          {...tip('Done', 'below')}
          onClick={region.leave}
        >
          <Icon name={SECTION_DONE_ICON} size={20} color="currentColor" />
        </button>
      </div>
    );
  }

  if (showSurveyPlacement) return null;

  if (api.richTextEditor) {
    const editor = api.richTextEditor;
    const state = editor.state || {};
    const editorApi = editor.api || {};
    const textAlign = state.textAlign || 'left';
    const verticalAlign = state.verticalAlign || 'top';
    return (
      <>
      {/* data-rich-text-toolbar is TextEditOverlay's opt-out contract: a
          pointerdown anywhere inside it must not commit-and-close the editor.
          The desktop sub-row has always carried it; the phone bar did not, so a
          tap on Bold committed the text and then styled an editor that was
          already unmounting. */}
      <div className="mobile-pdf-properties mobile-pdf-properties--text" data-mobile-tool-properties="true" data-rich-text-toolbar role="toolbar" aria-label="Text formatting" ref={topOverlayRef}>
        {/* UX 2026-07-12 (Phase E, demo parity): font-colour swatch opens the
            app's shared CompactColorPicker takeover, not an OS colour input.
            PASS 7: it stays ONE swatch rather than gaining the quick-colour
            discs — four discs plus a rainbow is 110px, and this strip has 331px
            for seven controls. */}
        <button
          type="button"
          className="mobile-pdf-properties__color"
          aria-label="Font color"
          {...tip('Font color', 'left')}
          onPointerDown={keepTextEditFocus}
          onClick={() => setColorPicker('fontColorLive')}
        >
          <span style={{ background: composeTextColor(splitTextColor(state.fontColor).hex, splitTextColor(state.fontColor).opacity) }} />
        </button>
        <MobileStripDivider />
        {/* The font name ellipsises rather than widening the pill: a strip is a
            row of fixed widths, and the menu shows every name in full. */}
        <MobileStyledSelect
          ariaLabel="Font"
          value={state.fontFamily || 'Arial'}
          options={MOBILE_FONT_FAMILY_OPTIONS}
          onChange={(family) => editorApi.setFontFamily?.(family)}
          width="var(--mobile-strip-font-w)"
        />
        {/* The bare numeric input this replaced could not carry its unit and
            needed the iOS keypad for a value that is almost always one of the
            standard sizes. It is the desktop bar's dropdown now, at the strip's
            own size, and it reads "16 pt". */}
        <MobileStyledSelect
          ariaLabel="Font size"
          value={String(state.fontSize ?? 16)}
          options={mobileFontSizeOptions(state.fontSize ?? 16)}
          onChange={(size) => {
            const next = Number.parseInt(size, 10);
            if (Number.isFinite(next)) editorApi.setFontSize?.(Math.max(1, Math.min(200, next)));
          }}
          width="var(--mobile-strip-fontsize-w)"
        />
        <MobileStripDivider />
        {/* B / I / U / S are one 80px group of four 20px buttons, not four
            separate 28px controls 4px apart (124px). Their hit pads tile the
            group exactly — 20 x 44 each, no overlap — because two pads that
            overlap hand the press to the later sibling. */}
        <div className="mobile-pdf-properties__format-group" role="group" aria-label="Text style">
          {[
            ['formatBold', 'bold', 'toggleBold', 'Bold'],
            ['formatItalic', 'italic', 'toggleItalic', 'Italic'],
            ['formatUnderline', 'underline', 'toggleUnderline', 'Underline'],
            ['formatStrikethrough', 'strike', 'toggleStrike', 'Strikethrough'],
          ].map(([iconName, stateKey, method, title]) => (
            <button
              key={stateKey}
              type="button"
              className={`mobile-pdf-properties__format${state[stateKey] ? ' is-active' : ''}`}
              aria-label={title}
              aria-pressed={Boolean(state[stateKey])}
              onPointerDown={keepTextEditFocus}
              onClick={() => editorApi[method]?.()}
            >
              <Icon name={iconName} size={STRIP_GLYPH} />
            </button>
          ))}
        </div>
        {/* ONE alignment button, drawing the alignment in force. It
            opens the tool's settings panel on its alignment card (restored
            2026-09-23 - it used to open a separate "Text alignment" row sheet).
            It replaces a 104px pill whose label read "top left" and whose menu
            was nine rows of "vertical horizontal" - the control that fell off
            the right edge of every phone we support. */}
        <button
          type="button"
          className={`mobile-pdf-properties__align${textDefaultsOpen ? ' is-active' : ''}`}
          aria-label="Text alignment"
          {...tip('Text alignment', 'left')}
          aria-expanded={textDefaultsOpen}
          onPointerDown={keepTextEditFocus}
          onClick={() => setTextDefaultsOpen((open) => !open)}
        >
          <TextAlignGlyph textAlign={textAlign} verticalAlign={verticalAlign} mixed={!!state.alignMixed} size={STRIP_GLYPH} />
        </button>
      </div>
      {colorPicker === 'fontColorLive' && (
        <MobileColorPickerSurface
          title="Font color"
          /* UX 2026-09-23 (owner: text colour opacity everywhere text colour
             is picked). The Opacity row the desktop text popover has; the
             sheet hugs its content, so the row adds its own height and
             nothing else moves. 5% floor, as for a highlight; the
             Transparent cell never makes text invisible. */
          color={splitTextColor(state.fontColor).hex}
          opacity={splitTextColor(state.fontColor).opacity}
          minOpacity={0.05}
          firstPreset="none"
          /* Owner 2026-10-02 (Test 21): refocus: false - the colour lands on
             the text being edited and the box stays in edit mode, but the
             keyboard stays down while the sheet is in use (a refocus raised
             it on every swatch tap and every gradient or slider move). */
          onChange={(hex, alpha, meta) => editorApi.setFontColor?.(
            composeTextColor(hex, alpha > 0 ? alpha : splitTextColor(state.fontColor).opacity),
            { ...meta, refocus: false },
          )}
          onClose={() => setColorPicker(null)}
          trapFocus={false}
        />
      )}
      {/* The restored settings panel, on its alignment card, acting on the text
          being typed. Everything else the Text side holds (colour, font, size,
          B / I / U / S) is on the live strip right above it. It carries
          data-rich-text-toolbar because it portals to document.body: without the
          opt-out, TextEditOverlay's document-level pointerdown listener would
          commit and close the text box the moment a finger landed on it (see
          TextEditOverlay's onDocPointerDown). */}
      {textDefaultsOpen && typeof document !== 'undefined' && createPortal(
        <>
          <button
            type="button"
            className="mobile-pdf-sheet-backdrop"
            data-rich-text-toolbar
            aria-label="Close text formatting"
            onPointerDown={keepTextEditFocus}
            onClick={requestTextSheetClose}
            style={textSheetBackdropStyle}
          />
          <section
            className="mobile-pdf-text-defaults mobile-tool-sheet is-text"
            data-rich-text-toolbar
            aria-label={`${TOOL_LABELS[tool] || 'Text'} settings`}
            {...textSheetProps}
            style={textSheetMotionStyle}
          >
            <div className="mobile-pdf-sheet__handle" />
            {/* Owner 2026-09-30: no close X - a tap outside or a swipe down
                (anywhere on the sheet) closes it. Owner 2026-10-02: the title
                says what the sheet holds, with no "Focused on" line. */}
            <header className="mobile-tool-sheet__header">
              <strong>Text alignment</strong>
            </header>
            <div className="mobile-pdf-text-defaults__scroll">
              <MobileTextAlignmentCard
                textAlign={textAlign}
                verticalAlign={verticalAlign}
                keepFocus={keepTextEditFocus}
                canMoveUpDown={state.canMoveUpDown !== false}
                // The keyboard stays down while this sheet is in use (Test 21).
                onTextAlign={(next) => editorApi.setTextAlign?.(next, { refocus: false })}
                onVerticalAlign={(next) => editorApi.setVerticalAlign?.(next, { refocus: false })}
              />
            </div>
          </section>
        </>,
        document.body,
      )}
      </>
    );
  }

  // BOARD 7 — Select. The strip is the Box / Lasso / Text segmented toggle and
  // nothing else, using the app's own three select glyphs. It is the SAME
  // control as the desktop bar's, so a mode picked on one platform reads the
  // same on the other.
  // 2026-09-22 (owner ruling): this is now the ONLY mode control — the rail's
  // caret and its pop-up are gone — so it has to be reachable from ALL THREE
  // modes, Text included. It therefore sits ABOVE the text-markup branch and
  // covers text-select too: with Text Select armed and no range dragged yet,
  // the strip is the toggle, so Text is never a one-way door. The moment a
  // range is live, or a mark is selected (contextTool names that mark's tool),
  // the strip below belongs to the mark instead.
  const selectFamilyActive = api.activeTool === 'select' || api.activeTool === 'text-select';
  if (
    selectFamilyActive
    && (!api.contextTool || api.contextTool === api.activeTool)
    && !api.hasLiveTextSelection
  ) {
    const selectMode = api.activeTool === 'text-select' ? 'text' : (api.selectionMode || 'rectangle');
    return (
      <div className="mobile-pdf-properties" data-mobile-tool-properties="true" role="toolbar" aria-label="Select settings" ref={topOverlayRef}>
        {/* The full names are the desktop's (SELECT_MODE_OPTIONS):
            "Rectangle Select / Lasso Select / Text Select" on both. */}
        <MobileStripSegmented
          ariaLabel="Selection mode"
          large
          value={selectMode}
          onChange={(mode) => {
            const next = getSelectFamilyTransition(mode);
            api.setSelectionMode?.(next.selectionMode);
            api.setActiveTool?.(next.activeTool);
          }}
          options={[
            { value: 'rectangle', label: 'Box', ariaLabel: SELECT_MODE_OPTIONS[0].label, icon: getSelectModeIconName('rectangle') },
            { value: 'lasso', label: 'Lasso', ariaLabel: SELECT_MODE_OPTIONS[1].label, icon: getSelectModeIconName('lasso') },
            { value: 'text', label: 'Text', ariaLabel: SELECT_MODE_OPTIONS[2].label, icon: getSelectModeIconName('text') },
          ]}
        />
        {selectMode === 'lasso' && <MobileLassoMore api={api} />}
      </div>
    );
  }

  if (textMarkup.active) {
    const markupColor = toHexColor(textMarkup.color, '#f4d35e');
    const markupOpacity = textMarkup.opacity / 100;
    // The one write this strip's colour controls share — the quick dots and the
    // picker the colour button opens. A highlight keeps its own strength unless
    // the picker's slider is what moved, so a dot passes no alpha and the mark
    // keeps the opacity it had; 5% is the floor below which a highlight stops
    // marking anything at all.
    // `meta` is the picker's drag phase (UX 2026-09-23, CompactColorPicker):
    // a drag previews live and lands as ONE undo step on release.
    const applyMarkupPaint = (hex, alpha, meta) => {
      const opacity = Math.round(Math.max(0.05, alpha ?? markupOpacity) * 100);
      if (api.handleTextMarkupPaintChange) api.handleTextMarkupPaintChange(hex, opacity, meta);
      else {
        api.handleStrokeColorChange?.(hex, meta?.phase === 'commit' ? { phase: 'settle' } : meta);
        api.handleStrokeOpacityChange?.(opacity, meta);
      }
    };
    // 2026-09-22 (owner ruling: a selected mark's own controls must appear in
    // the strip). This used to return the picker alone and NO strip whenever a
    // text markup was selected or a range was live — the one annotation kind on
    // the phone that showed nothing when you tapped it, while the desktop bar
    // showed its colour row. The row renders in both states now; it is the same
    // row, acting on the selected mark or on the live range, and the floating
    // action bar it sits above owns the Highlight / Underline / Strike actions,
    // not the paint.
    return (
      <>
        <div
          className="mobile-pdf-properties mobile-pdf-properties--text-markup"
          data-mobile-tool-properties="true"
          data-readonly-disabled="true"
          data-mobile-text-markup-controls={textMarkup.editingSelection ? 'edit' : 'create'}
          role="toolbar"
          aria-label={textMarkup.editingSelection ? 'Edit text annotation' : 'Text annotation defaults'}
          ref={topOverlayRef}
        >
          {/* UX 2026-09-17 (owner): the same four quick colours the desktop
              text-markup row leads with. The phone strip had the colour
              button but no dots, which made highlighting the one place on
              the phone where changing colour still cost a sheet — and the
              one place the two platforms disagreed about what a tool row
              looks like. A tap repaints the armed markup and the selected
              one at the strength they already have. */}
          <QuickColourDots
            platform="phone"
            value={markupColor}
            onPick={(hex) => applyMarkupPaint(hex)}
          />
          <button
            type="button"
            /* No chosen mark on this button: the discs beside it carry it, and
               the class that used to put a gold ring here has had no rule behind
               it since the owner reversed that on 2026-09-21. */
            className="mobile-pdf-properties__color"
            aria-label="Text annotation color and opacity"
            {...tip('Text annotation color and opacity', 'left')}
            aria-expanded={Boolean(api.showAnnotationColorPicker)}
            onClick={() => api.setShowAnnotationColorPicker?.(true)}
          >
            <span style={{ background: markupColor, opacity: markupOpacity }} />
          </button>
          <MobileStyledSelect
            ariaLabel="Blend"
            minWidth={92}
            value={textMarkup.overlapMode}
            options={[
              { value: 'layered', label: 'See-through' },
              { value: 'uniform', label: 'Solid' },
            ]}
            onChange={(value) => api.setTextMarkupOverlapMode?.(value)}
          />
        </div>
        {api.showAnnotationColorPicker && (
          <MobileColorPickerSurface
            title="Text annotation color"
            color={markupColor}
            opacity={markupOpacity}
            minOpacity={0.05}
            onChange={applyMarkupPaint}
            onClose={() => api.setShowAnnotationColorPicker?.(false)}
          />
        )}
      </>
    );
  }

  // Pan has nothing to set, so it has no strip and the page keeps the 36px.
  // Owner 2026-10-04: a Pan pick shows the picked mark's strip, as a Select
  // pick does (contextTool is then the mark's tool).
  if (api.activeTool === 'pan' && (!api.contextTool || api.contextTool === 'pan')) return null;

  const isEraser = tool === 'eraser';
  // w41: the picked mark(s) decide what can change - a partly erased or
  // imported pen stroke has no width to set, and a mixed pick offers only what
  // at least one picked mark has (PDFViewer selectionCapabilities).
  const selectionCaps = api.selectionCapabilities || null;
  const showWidth = isEraser || (WIDTH_TOOLS.has(tool) && selectionCaps?.width !== false);
  const showFill = FILL_TOOLS.has(tool) && typeof api.handleFillColorChange === 'function';
  const showBorderStyle = BORDER_STYLE_TOOLS.has(tool) && typeof api.setLineBorderStyle === 'function'
    && selectionCaps?.lineStyle !== false;
  const showArrowhead = (tool === 'arrow' || tool === 'callout') && typeof api.setArrowheadStyle === 'function';
  // A measuring tool draws with a line, polyline or polygon but is its own tool:
  // its own name, its own sample, and no heads, curve or hatch to set.
  const measure = !api.selectionCount && ['line', 'polyline', 'polygon', 'rect'].includes(tool) ? (api.measureMode || null) : null;
  const lineEndingsOn = ['arrow', 'line', 'polyline'].includes(tool) && !measure && isFeatureOn('line-endings') && (api.selectionCount || 0) <= 1;
  const showStroke = !isEraser && (WIDTH_TOOLS.has(tool) || FILL_TOOLS.has(tool));
  const sizeLabel = isEraser || tool === 'counter' ? 'Size' : 'Width';
  const sizeValue = isEraser ? api.eraserSizeInputValue : api.strokeWidthInputValue;
  const sizeMin = tool === 'counter' ? COUNTER_SIZE_MIN : 1;
  const sizeMax = isEraser || tool === 'tape' ? 100 : tool === 'counter' ? COUNTER_SIZE_MAX : 50;
  const sizePresets = isEraser
    ? ANNOTATION_SIZE_PRESETS.eraser
    : tool === 'counter'
      ? ANNOTATION_SIZE_PRESETS.counter
      : tool === 'tape'
        ? ANNOTATION_SIZE_PRESETS.tape
        : ANNOTATION_SIZE_PRESETS.width;
  const handleSizeDraft = (value) => {
    const handler = isEraser ? api.handleEraserSizeInputChange : api.handleStrokeWidthInputChange;
    handler?.({ target: { value } });
  };
  const handleSizeCommit = (value) => {
    const handler = isEraser ? api.handleEraserSizeInputBlur : api.handleStrokeWidthInputBlur;
    handler?.({ currentTarget: { value } });
  };
  const handleSizeFocus = (focused) => {
    if (isEraser) api.setIsEraserSizeFocused?.(focused);
    else api.setIsStrokeWidthFocused?.(focused);
  };

  if (!isEraser && !showStroke && !showFill && !showBorderStyle && !showArrowhead) return null;

  const textDefaults = api.textStyleDefaults || {
    fontColor: '#1e293b',
    fontFamily: 'Arial',
    fontSize: 16,
    bold: true,
    italic: false,
    underline: false,
    strike: false,
    textAlign: 'left',
    verticalAlign: 'top',
  };
  // UX 2026-09-23: with a text box or callout selected, PDFViewer publishes
  // ITS text style here and writes changes to it (utils/selectedTextFormatting);
  // `meta` is the colour picker's drag phase, so a drag is one undo step. The
  // third argument is ONLY what this control changed, so a picked mark is
  // patched with that alone (never this render's possibly stale other fields).
  const updateTextDefaults = (patch, meta) => api.onTextStyleDefaultsChange?.({ ...textDefaults, ...patch }, meta, patch);
  // 2026-07-12 (Phase E, demo parity — matrix §6): the full edit panel opens
  // for EVERY annotation tool (demo AnnotationEditPanel), not just text/callout.
  // Non-text tools show only the shape-side cards; the eraser shows its own card.
  const isTextTool = tool === 'text' || tool === 'callout';
  const sheetTitle = MEASURE_LABELS[measure]
    || (tool === 'rect' && !api.selectionCount && api.lineBorderStyle === 'cloud' ? 'Cloud' : TOOL_LABELS[tool])
    || 'Annotation';
  // Effective panel tab: text/callout keep the Text/Shape segmented control;
  // pen/shape/counter force the shape-side cards.
  const sheetTab = isTextTool ? textDefaultsTab : 'shape';
  // Tools without a fill (pen/highlighter/line/arrow/polyline) collapse the
  // shape colour card to a single Stroke section (no Fill/Stroke sub-tabs).
  const hasFillSheet = FILL_TOOLS.has(tool);
  const shapeSection = hasFillSheet ? textShapeColorSection : 'stroke';
  const shapeColor = shapeSection === 'fill'
    ? toHexColor(api.fillColor, '#ffffff')
    : toHexColor(api.strokeColor, '#ff0000');
  const applyShapeColor = (color) => {
    if (shapeSection === 'fill') {
      api.handleFillColorChange?.(color);
      // A shape with no fill is a fill at 0% opacity, so a circle tapped on the
      // Fill tab would change a colour nobody can see. Picking a fill makes it
      // visible; a fill that already has a strength keeps it.
      if (Number(api.fillOpacity) === 0) api.handleFillOpacityChange?.(100);
    } else api.handleStrokeColorChange?.(color);
  };
  // A counter's two colours are its pin (the fill) and the number printed on it
  // (the stroke), so its second tab is "Number" - the same word the colour
  // picker's tab uses for it.
  const shapeSectionLabel = (section) => {
    if (section === 'fill') return 'Fill';
    // Owner 2026-09-23: one word app-wide - the colour picker's tabs say
    // "Border", so this panel does too (it said "Stroke").
    return tool === 'counter' ? 'Number' : 'Border';
  };
  // Owner 2026-10-02 (Test 19): a pen's colour row said "Border color". A line
  // tool has ONE colour and the sheet just calls it "Color"; the channel word
  // is only spoken where there are two (Fill / Border, Fill / Number).
  const channelWord = hasFillSheet ? shapeSectionLabel(shapeSection) : '';
  // The opacity of the channel the colour row is on - the same value and the
  // same write the shared colour picker's Opacity slider uses for that tab.
  const channelOpacity = Math.round(Number(shapeSection === 'fill' ? (api.fillOpacity ?? 100) : (api.strokeOpacity ?? 100)));
  const channelOpacityHandler = shapeSection === 'fill' ? api.handleFillOpacityChange : api.handleStrokeOpacityChange;
  const widthMixed = !!api.selectionMixed?.width;
  const textColor = splitTextColor(textDefaults.fontColor);
  // Open the panel. "..." opens the Shape side on the channel the strip's swatch
  // shows (the border for a shape, the pin for a counter); "Aa" opens the Text
  // side (demo: swatch / Aa -> AnnotationEditPanel focused on that face).
  const openSheet = (tab = 'shape') => {
    setTextShapeColorSection(tool === 'counter' ? 'fill' : 'stroke');
    setTextDefaultsTab(tab);
    setTextDefaultsOpen(true);
  };
  // UX 2026-09-17: WHICH COLOUR A QUICK DOT CHANGES — the same rule as the
  // desktop bar (see resolveAnnotationPaint in src/AppShell.jsx). The dots
  // change the paint you can see, which for every tool but one is the line:
  // the stroke of a pen or an arrow, the border of a rectangle, ellipse,
  // polygon, text box or callout. That is also what the two controls beside
  // them act on — the line width and the line type. The counter is the
  // exception and takes the fill, because a pin's colour IS its fill and its
  // stroke is only the number printed on it. Opacity is untouched: it belongs
  // to the sheet's slider, not to a dot.
  const quickColourValue = tool === 'counter'
    ? toHexColor(api.fillColor, '#ef4444')
    : toHexColor(api.strokeColor, '#ff0000');
  // w41: picked marks in different colours ring no disc.
  const quickColourShown = api.selectionMixed?.strokeColor ? null : quickColourValue;
  const applyQuickColour = (hex) => {
    if (tool === 'counter') api.handleFillColorChange?.(hex);
    else api.handleStrokeColorChange?.(hex);
  };
  // ---- PASS 7 strip option lists ------------------------------------------
  // The strip's pills are dropdowns ONLY (owner ruling: "Width is a dropdown
  // ONLY — stroke sample + '2 pt' + chevron. Never a bare line."), so the
  // options are built here from the app's own preset lists rather than from a
  // second list this file invents. A value the presets do not hold — a 2.5pt
  // cloud line, a width typed into the sheet — is prepended so the pill always
  // reads the width actually in force instead of falling back to a placeholder.
  const withCurrentValue = (presets, current) => {
    const value = String(current ?? '');
    const list = presets.map((preset) => String(preset));
    return list.includes(value) && value ? list : [value, ...list].filter(Boolean);
  };
  const widthOptions = withCurrentValue(tool === 'tape' ? ANNOTATION_SIZE_PRESETS.tape : ANNOTATION_SIZE_PRESETS.width, sizeValue).map((width) => ({
    value: width,
    label: `${width} pt`,
    // Owner 2026-10-26 (note item 33): the pill shows the number only; the
    // line sample cut it off. The desktop pill dropped it in #1196; the list
    // rows keep their samples.
    menuPreview: strokeSample(width, 24),
  }));
  // Board 6: the eraser's size field reads a bare number with a round nib
  // beside it — an eraser is measured in screen pixels, not in points, so it is
  // the one numeric field on the strip with no unit.
  const eraserSizeOptions = withCurrentValue(ANNOTATION_SIZE_PRESETS.eraser, sizeValue).map((size) => ({
    value: size,
    label: size,
    preview: <span style={{ display: 'block', width: 8, height: 8, borderRadius: '50%', background: 'currentColor' }} />,
    menuPreview: <span style={{ display: 'block', width: 8, height: 8, borderRadius: '50%', background: 'currentColor' }} />,
  }));
  // w41: picked marks with different line styles read "Mixed" (no row
  // chosen) until one style is picked for all of them.
  const lineStyleMixed = !!api.selectionMixed?.lineStyle;
  const lineStylePlaceholder = lineStyleMixed ? 'Mixed' : undefined;
  const lineStyleValue = lineStyleMixed
    ? ''
    : api.lineBorderStyle === 'cloud' && !api.supportsCloudStyle
    ? 'solid'
    : (api.lineBorderStyle || 'solid');
  // Nightly 'eraser-look': Drawboard's Full / Partial, Full first, each with
  // its icon (a whole stroke, a broken one).
  const eraserModeOptions = isFeatureOn('eraser-look')
    ? [
      { value: 'entire', label: 'Full', ariaLabel: 'Full Eraser', icon: 'eraserModeFull' },
      { value: 'partial', label: 'Partial', ariaLabel: 'Partial Eraser', icon: 'eraserModePartial' },
    ]
    : [
      { value: 'partial', label: 'Partial', ariaLabel: 'Partial erase' },
      { value: 'entire', label: 'Whole', ariaLabel: 'Erase the whole mark' },
    ];
  const lineStyleOptions = [
    { value: 'solid', label: 'Solid' },
    { value: 'dashed', label: 'Dashed' },
    { value: 'dotted', label: 'Dotted' },
    // Nightly 'line-dashes' (not on a callout).
    ...(isFeatureOn('line-dashes') && tool !== 'callout'
      ? [{ value: 'longDash', label: 'Long dash' }, { value: 'dashDot', label: 'Dash-dot' }]
      : []),
    /* Cloud is offered on every shape a revision cloud can enclose or trace and
       never on an arrow, a counter or a single straight line. supportsCloudStyle
       mirrors the desktop gate exactly. */
    ...(api.supportsCloudStyle ? [{ value: 'cloud', label: 'Cloud' }] : []),
  ].map((option) => ({
    ...option,
    preview: lineStyleSample(option.value, 18),
    menuPreview: lineStyleSample(option.value, 24),
  }));
  const curveOffered = polylineCurve.available && !measure && (tool === 'polyline' || api.selectedPolyline);
  const polylineCurved = Boolean(curveOffered && (api.selectedPolyline ? api.selectedPolyline.curved : polylineCurve.on));
  const setPolylineCurved = (curved) => {
    polylineCurve.set(curved);
    if (api.selectedPolyline) window.dispatchEvent(new CustomEvent(POLYLINE_CURVE_SET_EVENT, { detail: { curved } }));
  };
  // The picked shape's own hatch, or the one the next shapes take.
  const hatchOffered = isFeatureOn('hatch-fill') && (api.selectionCount
    ? Boolean(api.selectedHatch && api.setSelectedHatch)
    : ['rect', 'ellipse', 'polygon'].includes(tool));
  const shownHatch = !hatchOffered ? 'none' : (api.selectionCount ? api.selectedHatch.pattern : toolHatch) || 'none';
  const applyHatchChoice = (pattern) => {
    if (api.selectionCount) api.setSelectedHatch(pattern);
    else setToolHatch(pattern);
  };
  const arrowheadValue = api.arrowheadStyle || 'solidTriangle';
  /* PASS 7 (boards 15 + 16): the six heads the boards offer, in board order,
     each named with ONE word — None, Solid, Open, Circle, Square, Bar. The list
     and the words are the shared ARROWHEAD_MENU_ORDER / ARROWHEAD_SHORT_LABELS
     (src/components/Callout/types.js), which the desktop bar reads too, so the
     phone sheet and the desktop pill can never name the same head differently.
     This used to hold the app's PROSE names, stretched longer still ("Solid
     Triangle", "Horizontal Line"), and a 96px field sliced them mid-word.
     An imported-only head (open triangle, diamond, slash) is prepended when it
     is the live one, exactly as the desktop bar does, so the pill never lies
     about the mark in force. */
  const arrowheadOptions = [
    ...(ARROWHEAD_MENU_ORDER.includes(arrowheadValue) ? [] : [arrowheadValue]),
    ...ARROWHEAD_MENU_ORDER,
  ].map((value) => ({
    value,
    label: ARROWHEAD_SHORT_LABELS[value] || 'Arrowhead',
    preview: arrowheadSample(value, 15),
    menuPreview: arrowheadSample(value, 20),
  }));
  // Board 16's Arrow ends: End / Both / None. "None" is the app's own
  // arrowhead style 'none' (no head at either end), "Both" is its arrowBothEnds
  // flag, and "End" is the plain one-headed arrow — the three states the arrow
  // already had, given the one control the board draws for them.
  const arrowEndsValue = arrowheadValue === 'none' ? 'none' : (api.arrowBothEnds ? 'both' : 'end');
  const applyArrowEnds = (next) => {
    // w41: several picked arrows take the ends in one write (each keeps its
    // own head style; see PDFViewer setGroupArrowEnds).
    if (typeof api.setGroupArrowEnds === 'function') {
      api.setGroupArrowEnds(next);
      return;
    }
    if (next === 'none') {
      api.setArrowBothEnds?.(false);
      api.setArrowheadStyle?.('none');
      return;
    }
    // Leaving "None" restores a visible head rather than silently keeping none.
    if (arrowheadValue === 'none') api.setArrowheadStyle?.('solidTriangle');
    api.setArrowBothEnds?.(next === 'both');
  };
  // Which board a tool's strip follows. Multi-colour tools show ONE combined
  // swatch instead of the three preset discs (owner ruling); the counter's
  // swatch is its pin with its number.
  const isMultiColour = FILL_TOOLS.has(tool);
  const showLineStyleOnStrip = showBorderStyle && tool !== 'callout';
  // A selected line / polygon / polyline / counter can switch from point
  // handles to a resize-and-rotate box. That used to be a bare diagonal-arrow
  // glyph on the strip that nobody could read (owner, 2026-09-22); it is a named
  // button in the settings panel's Handles card.
  const canResizeRotate = !!(api.canEnterBBoxEdit && api.onEnterBBoxEdit);
  /* RESTORED 2026-09-23 (owner: "We had panels for every single annotation").
     EVERY tool strip ends in "..." and it opens that tool's settings panel - pen,
     highlighter, line, arrow, rectangle, ellipse, polygon, polyline, the cloud
     shapes, counter, text box, callout and eraser alike. It used to show only
     where a row sheet had something to hold (arrow, callout, counter, a mark
     that can resize-and-rotate). With a mark selected, the strip is that mark's,
     so the same "..." opens the same panel acting on the selection. Every strip
     still fits a 375px phone with it (tests/mobileToolPropertiesReach). */
  const showMoreOnStrip = true;
  // The live preview at the top of the sheet: what the tool will draw.
  const share = (percent) => Math.max(0, Math.min(1, (percent ?? 100) / 100));
  const samplePaint = {
    stroke: toHexColor(api.strokeColor, '#ff0000'),
    strokeOpacity: share(api.strokeOpacity),
    fill: toHexColor(api.fillColor, '#ffffff'),
    fillOpacity: hasFillSheet ? share(api.fillOpacity) : 0,
    width: api.strokeWidthInputValue,
    lineStyle: showBorderStyle ? lineStyleValue || 'solid' : 'solid',
    bump: api.cloudIntensity ?? 2,
  };
  const sampleKind = () => {
    if (isEraser) return { kind: 'eraser', width: sizeValue, mode: api.eraserMode === 'entire' ? 'entire' : 'partial' };
    if (isTextTool) {
      return {
        ...samplePaint,
        kind: tool === 'callout' ? 'callout' : 'text',
        ends: tool === 'callout' ? { start: 'none', end: api.arrowheadStyle || 'solidTriangle' } : null,
        text: {
          family: textDefaults.fontFamily || 'Arial',
          size: textDefaults.fontSize ?? 16,
          bold: textDefaults.bold,
          italic: textDefaults.italic,
          underline: textDefaults.underline,
          strike: textDefaults.strike,
          align: textDefaults.textAlign || 'left',
          vertical: textDefaults.verticalAlign || 'top',
          color: textColor.hex,
          opacity: textColor.opacity,
        },
      };
    }
    if (measure === 'length' || measure === 'polylength') return { ...samplePaint, kind: measure === 'length' ? 'line' : 'polyline', measure };
    if (measure) return { ...samplePaint, kind: 'measure', measure: MEASURE_SAMPLES[measure] || measure };
    if (tool === 'counter') return { ...samplePaint, kind: 'counter' };
    if (hasFillSheet) return { ...samplePaint, kind: 'shape', shape: tool, hatch: shownHatch };
    if (tool === 'polyline') return { ...samplePaint, kind: 'polyline', curved: polylineCurved };
    if (tool === 'line' || tool === 'arrow') {
      return { ...samplePaint, kind: 'line', ends: { start: 'none', end: tool === 'arrow' ? (api.arrowheadStyle || 'solidTriangle') : 'none' } };
    }
    return { ...samplePaint, kind: tool === 'highlighter' ? 'highlight' : 'stroke' };
  };
  const sheetPreview = sampleKind();

  /* PASS 7 (boards 17 and 18): the COLOUR SHEET the strip's colour controls
     open — titled "Color", with a gold Done, the shared picker's 12 presets
     edge to edge, its grid or gradient, its opacity slider and its one bottom
     row, at the Standard sheet height.

     A multi-colour tool opens it with the Border / Fill tabs, and a tab simply
     re-points this sheet at that channel — the target IS the tab, so the two can
     never disagree. A counter's two channels are its pin and the number printed
     on it, so its first tab is called "Number".

     WHAT THIS REPLACED: the rainbow custom disc did nothing at all on the phone
     (it carried a tooltip and no handler), and the combined swatch opened the
     "Rectangle settings" panel instead of a colour picker. The strip's colour
     controls open this picker sheet; the settings panel itself is reached from
     the strip's "..." (restored 2026-09-23), and ITS big swatch opens this same
     picker sheet. */
  const isCounterTool = tool === 'counter';
  const paintTabs = isMultiColour ? {
    // Owner 2026-09-23: Fill first, then Border, app-wide (the Templates order).
    items: [
      { id: 'fill', label: 'Fill' },
      { id: 'stroke', label: isCounterTool ? 'Number' : 'Border' },
    ],
    active: colorPicker,
    onSelect: (id) => setColorPicker(id),
  } : null;
  // Config for the shared CompactColorPicker takeover, per open target.
  const colorPickerConfig = colorPicker === 'textColor'
    ? {
      title: 'Text color',
      // UX 2026-09-23: text colour carries its opacity (see fontColorLive).
      color: splitTextColor(textDefaults.fontColor).hex,
      opacity: splitTextColor(textDefaults.fontColor).opacity,
      showOpacity: true,
      minOpacity: 0.05,
      firstPreset: 'none',
      onChange: (hex, alpha, meta) => updateTextDefaults({
        fontColor: composeTextColor(hex, alpha > 0 ? alpha : splitTextColor(textDefaults.fontColor).opacity),
      }, meta),
    }
    : colorPicker === 'fill'
      ? {
        title: 'Color',
        tabs: paintTabs,
        color: toHexColor(api.fillColor, '#ffffff'),
        opacity: Math.max(0, Math.min(1, (api.fillOpacity ?? 100) / 100)),
        showOpacity: typeof api.handleFillOpacityChange === 'function',
        firstPreset: 'transparent',
        // `meta` is the picker's drag phase (UX 2026-09-23): the colour write
        // settles, the opacity write after it commits the drag as one step.
        onChange: (hex, alpha, meta) => {
          api.handleFillColorChange?.(hex, meta?.phase === 'commit' ? { phase: 'settle' } : meta);
          api.handleFillOpacityChange?.(Math.round((alpha ?? 1) * 100), meta);
        },
      }
      : colorPicker === 'stroke'
        ? {
          title: 'Color',
          tabs: paintTabs,
          color: toHexColor(api.strokeColor, '#ff0000'),
          opacity: Math.max(0, Math.min(1, (api.strokeOpacity ?? 100) / 100)),
          showOpacity: typeof api.handleStrokeOpacityChange === 'function',
          firstPreset: 'transparent',
          onChange: (hex, alpha, meta) => {
            api.handleStrokeColorChange?.(hex, meta?.phase === 'commit' ? { phase: 'settle' } : meta);
            api.handleStrokeOpacityChange?.(Math.round((alpha ?? 1) * 100), meta);
          },
        }
        : null;

  return (
    <>
    {/* PASS 7 STRIP — the composition is per tool and comes straight off the
        approved boards. Order is always: colour, a divider, the shape controls,
        a divider, the tool's own extras. Nothing here scrolls: every strip is
        measured to fit a 375px screen (see tests/mobileToolPropertiesReach).

        board 1 pen / highlighter  discs | width
        board 2 rectangle          combined swatch | width | line style
        board 3 arrow              discs | width | line style | ...
        board 4 counter            pin swatch | series
        board 5 text box           combined swatch | width | line style | Aa
        board 6 eraser             Partial/Whole | size
        board 7 select             Box/Lasso/Text            */}
    <div className="mobile-pdf-properties" data-mobile-tool-properties="true" data-readonly-disabled="true" role="toolbar" aria-label={`${tool || 'Annotation'} settings`} ref={topOverlayRef}>
      {/* BOARD 6 — the eraser leads with its Partial/Whole toggle. It was a
          104px "Partial Erase / Full Stroke" dropdown, which is two taps and a
          menu to flip a two-state switch. */}
      {isEraser && api.setEraserMode && (
        <MobileStripSegmented
          ariaLabel="Eraser mode"
          // 60px a half: "Partial" with its glyph is 52px, so at 50px a half
          // its glyph ran into "Full" (KAL-962 phone check).
          width={120}
          value={api.eraserMode === 'entire' ? 'entire' : 'partial'}
          onChange={(mode) => api.setEraserMode(mode)}
          options={eraserModeOptions}
        />
      )}
      {/* BOARDS 1 & 3 — single-colour tools get the three preset discs plus the
          rainbow custom disc, which opens the shared picker. The discs and the
          swatch are the picker pass's components (src/components/
          QuickStyleControls.jsx); this file only says which tool gets which and
          where it sits. A tap applies straight away to the armed tool and to a
          selected mark, and it changes the paint you can SEE: the stroke of a
          pen or an arrow, the border of a shape. */}
      {!isEraser && showStroke && !isMultiColour && (
        <QuickColourDots
          platform="phone"
          {...quickColoursForTool(api?.quickColourTool || api?.contextTool || api?.activeTool, isFeatureOn('tool-quick-colours'))}
          value={quickColourShown}
          customActive={api.selectionMixed?.strokeColor ? false : undefined}
          onPick={applyQuickColour}
          /* Boards 17/18: the rainbow disc opens the Colour sheet. It used to
             carry a tooltip and no handler, so tapping it did nothing. */
          onOpenPicker={() => setColorPicker('stroke')}
        />
      )}
      {/* BOARDS 2, 4 & 5 — a multi-colour tool gets ONE combined swatch instead
          of the presets: fill in the centre, border as a 2px ring, and for the
          counter its real pin outline with its number. Tapping it opens the
          picker on the Border tab. Two colours cannot be shown by four discs, so
          the discs would have had to lie about one of them.
          This is the SAME component the desktop bar shows (QuickPaintSwatch in
          src/components/QuickStyleControls.jsx). The phone carried its own copy
          while the two passes were built side by side; the copy is gone. */}
      {!isEraser && showStroke && isMultiColour && (
        <QuickPaintSwatch
          platform="phone"
          variant={tool === 'counter' ? 'counter' : 'shape'}
          label={tool === 'counter' ? 'Pin and number colors' : 'Border and fill colors'}
          ring={tool === 'counter'
            ? toSwatchPaint(api.fillColor, api.fillOpacity, '#ef4444')
            : toSwatchPaint(api.strokeColor, api.strokeOpacity, '#ff0000')}
          /* Colour AND opacity, the way the desktop bar composes them: a shape
             with no fill hands the swatch a transparent centre instead of white.
             A counter's centre is the number printed on its pin. */
          center={tool === 'counter'
            ? toSwatchPaint(api.strokeColor, api.strokeOpacity, '#ffffff')
            : toSwatchPaint(api.fillColor, api.fillOpacity, '#ffffff')}
          /* Boards 17/18: the swatch opens the Colour sheet on the channel it is
             showing — the border ring for a shape, the pin for a counter — with
             the Border / Fill tabs for the other one. It used to open the old
             "<Tool> settings" sheet instead, which is not a colour picker. */
          onOpen={() => setColorPicker(tool === 'counter' ? 'fill' : 'stroke')}
          mixed={isPaintSelectionMixed(api.selectionMixed)}
        />
      )}
      <MobileStripDivider />
      {/* Width is a dropdown ONLY: a stroke at its real weight, "2 pt", and a
          chevron. The three preset width chips the 2026-09-17 pass put here are
          gone (owner ruling) — the preset list they held is what this dropdown
          lists, so nothing became unreachable. A width the presets do not hold
          is still typed in the tool's own sheet. */}
      {showWidth && !isEraser && tool !== 'counter' && (
        <MobileStyledSelect
          ariaLabel="Line width"
          width="var(--mobile-strip-dropdown-w)"
          // w41: picked marks with different widths read "Mixed".
          value={api.selectionMixed?.width ? '' : String(sizeValue ?? '')}
          placeholder={api.selectionMixed?.width ? 'Mixed' : undefined}
          options={widthOptions}
          onChange={(width) => { handleSizeDraft(width); handleSizeCommit(width); }}
        />
      )}
      {isEraser && (
        <MobileStyledSelect
          ariaLabel="Eraser size"
          width="var(--mobile-strip-dropdown-w)"
          value={String(sizeValue ?? '')}
          options={eraserSizeOptions}
          onChange={(size) => { handleSizeDraft(size); handleSizeCommit(size); }}
        />
      )}
      {/* BOARD 4 — the counter's series picker. Words only: a series is "Count
          1", not a colour, and the pin beside it already carries the colour.
          The counter's SIZE is behind this strip's "..." (board 16's sheet
          frame), because the board gives the strip two controls and a size is
          not one of them. */}
      {tool === 'counter' && (
        <CounterSeriesPicker api={api} width="var(--mobile-strip-series-w)" />
      )}
      {showLineStyleOnStrip && (
        <MobileStyledSelect
          ariaLabel="Line style"
          width="var(--mobile-strip-linestyle-w)"
          value={lineStyleValue}
          placeholder={lineStylePlaceholder}
          options={lineStyleOptions}
          onChange={(value) => api.setLineBorderStyle(value)}
        />
      )}
      {(showMoreOnStrip || (api.onEnterTextEdit && (tool === 'text' || tool === 'callout'))) && <MobileStripDivider />}
      {/* BOARD 5 — "Aa" opens text formatting: the live editor when there is
          something to edit, otherwise the settings panel on its Text side. */}
      {api.onEnterTextEdit && (tool === 'text' || tool === 'callout' || api.richTextEditor) && (
        <button
          type="button"
          className={`mobile-pdf-properties__edit${api.richTextEditor ? ' is-active' : ''}`}
          aria-label="Text formatting"
          aria-expanded={textDefaultsOpen && sheetTab === 'text'}
          onClick={() => {
            if (api.canEnterTextEdit || api.richTextEditor) api.onEnterTextEdit();
            else openSheet('text');
          }}
          data-press-label=""
        >
          <span>Aa</span>
        </button>
      )}
      {/* "..." at the end of every tool strip opens that tool's settings panel
          (restored 2026-09-23) on its Shape side - or, for the eraser, its own
          card. Gold while the panel is open, the selected state every chip uses. */}
      {showMoreOnStrip && (
        <button
          type="button"
          className={`mobile-pdf-properties__more${textDefaultsOpen ? ' is-active' : ''}`}
          aria-label={`More ${TOOL_LABELS[tool] || 'annotation'} settings`}
          aria-expanded={textDefaultsOpen}
          onClick={() => {
            if (textDefaultsOpen) requestTextSheetClose();
            else openSheet('shape');
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="5" cy="12" r="1.6" fill="currentColor" />
            <circle cx="12" cy="12" r="1.6" fill="currentColor" />
            <circle cx="19" cy="12" r="1.6" fill="currentColor" />
          </svg>
        </button>
      )}
    </div>
    {/* BOARD 16 content, folded into the restored panel (2026-09-23): the
        arrowhead card carries the Arrowhead dropdown and board 16's Arrow ends
        (End / Both / None, with the lucide move-right / move-horizontal / minus
        drawings). There is no separate arrow row sheet any more - the arrow has
        one panel like every other tool.

        THE "<Tool> settings" PANEL — ported from the owner's demo app
        (mobile-expo-go/src/components/format/AnnotationEditPanel.tsx) in
        4cd79d37f and RESTORED 2026-09-23 from 38f1ec95c, after the 2026-09-22
        row-list rebuild deleted it (owner: "We already had panel layouts with
        icons and all that that would come up from the bottom panel ... The only
        thing that we had fixed regarding this lower panel ... was the color
        picker"). Cards, per tool:
          Shape side  colour card (Fill / Stroke tabs on a fillable mark - Fill /
                      Number on a counter), a row of colour circles and the big
                      swatch that opens the NEW shared colour picker sheet;
                      line style + cloud bump | typed width (or typed size);
                      arrowhead + arrow ends (arrow, callout); counter series;
                      Resize and rotate when the selected mark can.
          Text side   text colour card, font, B / I / U / S | typed text size,
                      and the two rows of big alignment icons (text box, callout).
          Eraser      eraser mode | typed size.
        Adapted only where a later owner ruling requires it: the panel hugs its
        content under the shared max-height cap; "Color" is spelled the US way;
        the chosen colour circle is the HeroUI swatch (its own colour as the ring
        and a check, never gold); no gold box, ring or underline on a field; and
        the big swatch opens the new picker sheet. */}
    {textDefaultsOpen && typeof document !== 'undefined' && createPortal(
      <>
        <button
          type="button"
          className="mobile-pdf-sheet-backdrop"
          aria-label={`Close ${sheetTitle} settings`}
          onClick={requestTextSheetClose}
          style={textSheetBackdropStyle}
        />
        <section
          className={`mobile-pdf-text-defaults mobile-tool-sheet is-${isEraser ? 'eraser' : sheetTab} for-${sheetPreview.kind}${tool === 'callout' ? ' is-callout' : ''}${colorPickerConfig || countsOpen ? ' is-picking' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label={`${sheetTitle} settings`}
          {...textSheetProps}
          ref={textSheetFocusRef}
          tabIndex={-1}
          style={textSheetMotionStyle}
        >
          <div className="mobile-pdf-sheet__handle" />
          {/* Owner 2026-09-30: no close X - a tap outside or a swipe down
              (anywhere on the sheet) closes it.
              Owner 2026-10-02 (Test 19): the title is the tool's name and
              nothing under it - "Focused on Shape" named a tab, not the tool,
              and read wrong on a pen. */}
          <header className="mobile-tool-sheet__header">
            <strong>{sheetTitle}</strong>
            {/* Shape / Text only for the text box and callout - the two tools
                that have both a box and the words in it. On the title's line,
                so it costs no row. */}
            {isTextTool && (
              <SheetSegmented
                kind="tab"
                className="mobile-tool-sheet__tabs"
                ariaLabel="Annotation settings section"
                value={textDefaultsTab}
                options={[
                  { value: 'shape', label: 'Shape', ariaLabel: 'Shape settings' },
                  { value: 'text', label: 'Text', ariaLabel: 'Text settings' },
                ]}
                onChange={setTextDefaultsTab}
              />
            )}
          </header>
          <div className="mobile-pdf-text-defaults__scroll">
            <ToolSheetPreview api={api} tool={tool} endsOn={lineEndingsOn} preview={sheetPreview} />
            {isEraser ? (
              <SheetSection>
                <SheetRow label="Mode">
                  <SheetSegmented
                    ariaLabel="Eraser mode"
                    value={api.eraserMode === 'entire' ? 'entire' : 'partial'}
                    options={eraserModeOptions.map(({ icon, ...option }) => ({
                      ...option, preview: icon ? <Icon name={icon} size={18} color="currentColor" /> : null,
                    }))}
                    onChange={(mode) => api.setEraserMode?.(mode)}
                  />
                </SheetRow>
                <SheetRow label="Size">
                  <SheetScaleSlider
                    ariaLabel="Eraser size"
                    stops={SHEET_SIZE_STOPS.eraser}
                    value={sizeValue}
                    onSlide={(size) => handleSizeDraft(String(size))}
                    onRelease={(size) => { handleSizeDraft(String(size)); handleSizeCommit(String(size)); }}
                  />
                  <SheetSizeField
                    label={sizeLabel}
                    value={sizeValue}
                    min={sizeMin}
                    max={sizeMax}
                    onDraft={handleSizeDraft}
                    onCommit={handleSizeCommit}
                    unit="pt"
                    onFocusChange={handleSizeFocus}
                  />
                </SheetRow>
              </SheetSection>
            ) : sheetTab === 'text' ? (
              <div className="mobile-tool-sheet__side" key="text">
                <SheetSection>
                  <SheetSwatchRow
                    colors={MOBILE_ANNOTATION_COLORS}
                    value={textColor.hex}
                    ariaLabel="Text color"
                    swatchLabel={(color) => `Set Text color ${color}`}
                    customLabel="Open Text color picker"
                    onPick={(color) => updateTextDefaults({ fontColor: composeTextColor(color, textColor.opacity) })}
                    onCustom={() => setColorPicker('textColor')}
                  />
                  {/* The text colour carries its opacity (UX 2026-09-23); the
                      picker's floor is 5%, so this slider's is too. */}
                  <SheetOpacitySlider
                    color={textColor.hex}
                    value={Math.round(textColor.opacity * 100)}
                    min={0.05}
                    onChange={(percent, meta) => updateTextDefaults({ fontColor: composeTextColor(textColor.hex, percent / 100) }, meta)}
                  />
                </SheetSection>
                <SheetSection>
                  {/* KEPT from the 2026-09-22 row sheet: the font picker, on
                      the desktop bar's own list (single-name fonts only -
                      gotcha 2026-04-08). Six names, all on show, each in its
                      own face - no list leaving the sheet. */}
                  <SheetRow label="Font" className="is-tall">
                    <SheetSegmented
                      className="is-grid-3"
                      ariaLabel="Font"
                      value={textDefaults.fontFamily || 'Arial'}
                      options={MOBILE_FONT_FAMILY_OPTIONS.map(({ value }) => ({
                        value,
                        label: MOBILE_FONT_SHORT_NAMES[value] || value,
                        ariaLabel: value,
                        style: { fontFamily: value },
                      }))}
                      onChange={(fontFamily) => updateTextDefaults({ fontFamily })}
                    />
                  </SheetRow>
                  <SheetRow label="Style">
                    <div className="mobile-tool-sheet__seg mobile-pdf-text-defaults__format" role="toolbar" aria-label="Text formatting">
                      {[
                        ['formatBold', 'bold', 'Bold'],
                        ['formatItalic', 'italic', 'Italic'],
                        ['formatUnderline', 'underline', 'Underline'],
                        ['formatStrikethrough', 'strike', 'Strikethrough'],
                      ].map(([iconName, key, title]) => (
                        <button
                          key={key}
                          type="button"
                          className={`${key}${textDefaults[key] ? ' is-active' : ''}`}
                          aria-label={title}
                          aria-pressed={Boolean(textDefaults[key])}
                          onClick={() => updateTextDefaults({ [key]: !textDefaults[key] })}
                        >
                          <Icon name={iconName} size={16} />
                        </button>
                      ))}
                    </div>
                  </SheetRow>
                  <MobileTextSizeRow
                    value={textDefaults.fontSize ?? 16}
                    onCommit={(fontSize) => updateTextDefaults({ fontSize })}
                  />
                </SheetSection>
                <MobileTextAlignmentCard
                  textAlign={textDefaults.textAlign || 'left'}
                  verticalAlign={textDefaults.verticalAlign || 'top'}
                  canMoveUpDown={textDefaults.canMoveUpDown !== false}
                  onTextAlign={(textAlign) => updateTextDefaults({ textAlign })}
                  onVerticalAlign={(verticalAlign) => updateTextDefaults({ verticalAlign })}
                />
              </div>
            ) : (
              <div className="mobile-tool-sheet__side" key="shape">
                {/* 'pen-types': how the width behaves, Basic or Pressure, for the
                    armed Pen or Highlighter. */}
                {(tool === 'pen' || tool === 'highlighter') && api.activeTool === tool && isFeatureOn('pen-types') && (
                  <SheetSection>
                    <SheetRow label="Type">
                      <PenTypeSegments />
                    </SheetRow>
                  </SheetSection>
                )}

                {/* COLOR. A line tool has one colour (its stroke) and the row
                    needs no name over it (KAL-1064) - a pen has no border. A shape, text box,
                    callout or counter has two, picked with Fill / Border (Fill
                    / Number on a counter) at the end of the label line. */}
                <SheetSection
                  label={hasFillSheet ? 'Color' : ''}
                  aside={hasFillSheet ? (
                    <SheetSegmented
                      kind="tab"
                      className="is-compact"
                      ariaLabel="Shape color section"
                      value={textShapeColorSection}
                      options={['fill', 'stroke'].map((section) => ({
                        value: section,
                        label: shapeSectionLabel(section),
                        ariaLabel: `${shapeSectionLabel(section)} color`,
                      }))}
                      onChange={setTextShapeColorSection}
                    />
                  ) : null}
                >
                  <SheetSwatchRow
                    colors={MOBILE_ANNOTATION_COLORS}
                    value={shapeColor}
                    ariaLabel={channelWord ? `${channelWord} color` : 'Color'}
                    swatchLabel={(color) => `Set ${channelWord ? `${channelWord} color` : 'color'} ${color}`}
                    customLabel={`Open ${channelWord ? `${channelWord} color` : 'color'} picker`}
                    onPick={applyShapeColor}
                    onCustom={() => setColorPicker(shapeSection)}
                  />
                  {typeof channelOpacityHandler === 'function' && (
                    <SheetOpacitySlider
                      color={shapeColor}
                      value={channelOpacity}
                      onChange={(percent, meta) => channelOpacityHandler(percent, meta)}
                    />
                  )}
                </SheetSection>

                {(showWidth || showBorderStyle) && (
                  <SheetSection>
                    {showWidth && (
                      <SheetRow label={tool === 'counter' ? 'Size' : 'Width'}>
                        {/* The width presets as a slider (no list that leaves
                            the sheet), and the TYPED value beside it - a width
                            the presets do not hold (a typed 40, a cloud's
                            2.5pt - tests/cloudFillKnockout) is still typed
                            here and still places the thumb. */}
                        <SheetScaleSlider
                          ariaLabel={tool === 'counter' ? 'Counter size' : 'Line width'}
                          stops={SHEET_SIZE_STOPS[tool === 'counter' || tool === 'tape' ? tool : 'width']}
                          // Owner 2026-12-21: a line width slides to any size.
                          decimals={tool === 'counter' ? 0 : ANNOTATION_WIDTH_DECIMALS}
                          value={widthMixed ? null : api.strokeWidthInputValue}
                          unit={tool === 'counter' ? '' : 'pt'}
                          onSlide={(width) => api.handleStrokeWidthInputChange?.({ target: { value: String(width) } })}
                          onRelease={(width) => {
                            api.handleStrokeWidthInputChange?.({ target: { value: String(width) } });
                            api.handleStrokeWidthInputBlur?.({ currentTarget: { value: String(width) } });
                          }}
                        />
                        <SheetSizeField
                          label={tool === 'counter' ? 'Size' : 'Width'}
                          mixed={widthMixed}
                          value={api.strokeWidthInputValue}
                          min={tool === 'counter' ? COUNTER_SIZE_MIN : 1}
                          max={tool === 'counter' ? COUNTER_SIZE_MAX : tool === 'tape' ? 100 : 50}
                          decimals={tool === 'counter' ? 0 : ANNOTATION_WIDTH_DECIMALS}
                          unit={tool === 'counter' ? '' : 'pt'}
                          onDraft={(value) => api.handleStrokeWidthInputChange?.({ target: { value } })}
                          onCommit={(value) => api.handleStrokeWidthInputBlur?.({ currentTarget: { value } })}
                          onFocusChange={(focused) => api.setIsStrokeWidthFocused?.(focused)}
                        />
                      </SheetRow>
                    )}
                    {showBorderStyle && (
                      <SheetRow label="Style" className={curveOffered ? 'has-toggle' : ''}>
                        <SheetSegmented
                          ariaLabel="Stroke style"
                          value={lineStyleValue}
                          options={lineStyleOptions.map((option) => ({
                            value: option.value,
                            ariaLabel: option.label,
                            preview: lineStyleSample(option.value, 26),
                          }))}
                          onChange={(value) => api.setLineBorderStyle?.(value)}
                        />
                        {/* Curve ('spline-polyline'): the next polylines, and a
                            picked one, bend through their corners. One button
                            beside the styles, never a row of its own (owner
                            2026-12-30). */}
                        {curveOffered && (
                          <div className="mobile-tool-sheet__seg">
                            <button
                              type="button"
                              aria-label="Curve"
                              aria-pressed={polylineCurved}
                              className={polylineCurved ? 'is-active' : ''}
                              {...tip('Curve', 'above')}
                              onClick={() => setPolylineCurved(!polylineCurved)}
                            >
                              <Icon name="polylineCurve" size={22} color="currentColor" />
                            </button>
                          </div>
                        )}
                      </SheetRow>
                    )}
                    {/* Bump: between Style and Hatch on every shape and box
                        (owner 2026-12-30), folding open when Cloud is picked.
                        Same 1..20 clamp as the desktop bar. */}
                    {showBorderStyle && api.supportsCloudStyle && api.setCloudIntensity && (
                      <Expander open={api.lineBorderStyle === 'cloud'}>
                        <SheetRow label="Bump">
                          <SheetScaleSlider
                            ariaLabel="Cloud bump"
                            stops={SHEET_SIZE_STOPS.bump}
                            showMarks={false}
                            value={api.cloudIntensity ?? 2}
                            onSlide={(value) => api.setCloudIntensity(value)}
                            onRelease={(value) => api.setCloudIntensity(value)}
                          />
                          <label className="mobile-tool-sheet__field">
                            <CloudBumpInput
                              aria-label="Cloud bump size"
                              // UX 2026-09-10: numeric chrome field - yields
                              // Enter / Escape to a click-to-place draft.
                              data-draft-yields-keys="true"
                              value={api.cloudIntensity ?? 2}
                              onCommit={api.setCloudIntensity}
                            />
                          </label>
                        </SheetRow>
                      </Expander>
                    )}
                    {hatchOffered && (
                      <SheetRow label="Hatch">
                        <SheetHatchRow value={shownHatch} onPick={applyHatchChoice} />
                      </SheetRow>
                    )}
                  </SheetSection>
                )}

                {/* Arrowhead (arrow, callout) and, for the arrow, its ends -
                    End / Both / None, the IDENTICAL control the desktop bar
                    carries. Every head is on show, drawn, not listed. */}
                {/* Nightly 'line-endings': Drawboard's Endings (Start | End,
                    ten heads) for the Line and Arrow, as on the desktop. */}
                {lineEndingsOn && (
                  <SheetSection>
                    <LineEndingsPanel api={api} tool={tool} tip={tip} compact />
                  </SheetSection>
                )}
                {showArrowhead && !lineEndingsOn && (
                  <SheetSection>
                    {tool === 'callout' && isFeatureOn('line-endings') ? (
                      <SheetRow label="Head">
                        <LineEndingsPicker
                          compact
                          side="end"
                          title="Head"
                          tip={tip}
                          control={{ start: 'none', end: arrowheadValue, pick: (_, style) => api.setArrowheadStyle?.(style) }}
                        />
                      </SheetRow>
                    ) : (
                      <SheetRow label="Head">
                        <SheetSegmented
                          ariaLabel="Arrowhead"
                          value={arrowheadValue}
                          options={arrowheadOptions.map((option) => ({
                            value: option.value,
                            ariaLabel: option.label,
                            preview: arrowheadSample(option.value, 20),
                          }))}
                          onChange={(value) => api.setArrowheadStyle?.(value)}
                        />
                      </SheetRow>
                    )}
                    {tool === 'arrow' && typeof api.setArrowBothEnds === 'function' && (
                      <SheetRow label="Ends">
                        <SheetSegmented
                          ariaLabel="Arrow ends"
                          value={arrowEndsValue}
                          options={ARROW_ENDS_OPTIONS.map((option) => ({
                            value: option.value,
                            label: option.label,
                            preview: option.menuPreview,
                          }))}
                          onChange={applyArrowEnds}
                        />
                      </SheetRow>
                    )}
                  </SheetSection>
                )}

                {/* The count in use. Its button opens every count in the
                    drawer's place (SheetCounts). */}
                {(tool === 'counter' || canResizeRotate) && (
                  <SheetSection>
                    {tool === 'counter' && (
                      <SheetRow label="Count" className="is-count">
                        <SheetCountButton api={api} onOpen={() => setCountsOpen(true)} />
                      </SheetRow>
                    )}
                    {/* A selected line / polygon / polyline / counter can
                        switch from point handles to a resize-and-rotate box. */}
                    {canResizeRotate && (
                      <SheetRow label="Handles">
                        <button
                          type="button"
                          className="mobile-tool-sheet__action"
                          aria-label="Resize and rotate"
                          onClick={() => { requestTextSheetClose(); api.onEnterBBoxEdit(); }}
                        >
                          Resize and rotate
                        </button>
                      </SheetRow>
                    )}
                  </SheetSection>
                )}
              </div>
            )}
          </div>
          <MotionPresence open={Boolean(colorPickerConfig)} kind="state">
            {colorPickerConfig ? (
              <div className="mobile-tool-sheet__takeover">
                <SheetColorPicker insideSelector=".mobile-tool-sheet" config={colorPickerConfig} onDone={() => setColorPicker(null)} />
              </div>
            ) : null}
          </MotionPresence>
          <MotionPresence open={countsOpen} kind="state">
            {countsOpen ? (
              <div className="mobile-tool-sheet__takeover">
                <SheetCounts api={api} onDone={() => setCountsOpen(false)} />
              </div>
            ) : null}
          </MotionPresence>
        </section>
      </>,
      document.body
    )}
    {colorPickerConfig && !textDefaultsOpen && (
      <MobileColorPickerSurface
        title={colorPickerConfig.title}
        color={colorPickerConfig.color}
        opacity={colorPickerConfig.opacity}
        showOpacity={colorPickerConfig.showOpacity}
        firstPreset={colorPickerConfig.firstPreset}
        tabs={colorPickerConfig.tabs}
        minOpacity={colorPickerConfig.minOpacity}
        onChange={colorPickerConfig.onChange}
        onClose={() => setColorPicker(null)}
      />
    )}
    </>
  );
}

const NO_ROWS = [];

export function MobilePdfViewerToolRail({ bottomToolbarApi, leftRailApi, signedInUser = null, onOpenPanel, onAuxPanelStateChange, auxCloseRequestKey = 0, versions = null, shareRows = NO_ROWS }) {
  const tip = useTooltip();
  const [openCategory, setOpenCategory] = useState(null);
  // Nightly 'suite-match' (owner 2026-11-29): Draw reads Pen, Highlighter,
  // Eraser, Tape, Laser pointer; the Ruler sits beside the Shapes strip's
  // Measure button (utils/suiteToolGroups.js). Flag off: TOOL_GROUPS as is.
  const [suiteMatchOn] = useState(() => isFeatureOn('suite-match'));
  // #1986, Nightly 'tool-groups-five': the desktop's five groups (Draw,
  // Shapes, Text, Measure, Insert) on the phone rail too, with the Ruler last
  // in Measure under 'suite-match' (mobileFiveGroups.js).
  const [toolGroupsFiveOn] = useState(() => isFeatureOn('tool-groups-five'));
  const railGroupsBase = useMemo(() => (toolGroupsFiveOn
    ? phoneFiveGroups(TOOL_GROUPS, { depth: isFeatureOn('measure-depth'), angle: isFeatureOn('measure-angle') })
    : TOOL_GROUPS), [toolGroupsFiveOn]);
  const railToolToGroup = useMemo(() => toolToGroup(railGroupsBase), [railGroupsBase]);
  const railToolGroups = useMemo(() => arrangeToolGroups(railGroupsBase, { suiteMatch: suiteMatchOn, measureGroup: toolGroupsFiveOn }), [railGroupsBase, suiteMatchOn, toolGroupsFiveOn]);
  // #1956: a Viewer or Commenter can't draw (the server refuses the write), so
  // the rail's draw tools show disabled, as the desktop bar's groups do. A
  // Commenter keeps Page comment, the one tool here that writes a comment.
  // A Commenter reads as view-only but may leave Page comments.
  const commenterOnly = bottomToolbarApi?.canDraw === false && bottomToolbarApi?.canWriteComments === true;
  const railToolViewOnly = (tool) => bottomToolbarApi?.canDraw === false
    && !(tool.id === 'pin' && bottomToolbarApi?.canWriteComments === true);
  const [moreOpen, setMoreOpen] = useState(false);
  // #1984, Nightly 'share-export-one': every export lives in the header's
  // Share menu, so the More menu stops listing them.
  const [exportsInShare] = useState(() => isFeatureOn('share-export-one'));
  const allMarksHidden = useMarksHidden();
  const [presenceOpen, setPresenceOpen] = useState(false);
  // Phone survey round (2026-10-13): the long-list sheet ('categories' |
  // 'entities' | 'templates') - MobileSurveyRail.jsx.
  const [surveyListKind, setSurveyListKind] = useState(null);
  // Owner 2026-12-08: the rail foot reads Share, More, History and your
  // picture. Share sits where the drawing-preferences hand was and opens
  // beside it; More sits where the sync dot was. Each menu stands on its own
  // button's bottom edge when there is room.
  const [shareOpen, setShareOpen] = useState(false);
  const railMenuButton = useRef(null);
  const shareMenuRef = useRef(null);
  const moreMenuRef = useRef(null);
  useMenuFocus(shareMenuRef, shareOpen);
  useMenuFocus(moreMenuRef, moreOpen);
  useMoreBelow(shareMenuRef, shareOpen);
  useMoreBelow(moreMenuRef, moreOpen);
  const { drawMode } = usePencilMode();
  const [holdToShape, setHoldToShape] = useState(isHoldToShapeEnabled);
  // Back (browser / Android) closes an open rail flyout first ('back-button').
  useBackLayer(Boolean(openCategory), () => setOpenCategory(null));
  useBackLayer(moreOpen, () => setMoreOpen(false));
  useBackLayer(shareOpen, () => setShareOpen(false));
  // Phase F (motion & feel): the active-users sheet gets the shared bottom-sheet
  // motion — finger-follow drag off the handle + dy>82/vy>0.65 dismiss + spring-
  // back + 170ms slide-down exit before unmount (inv-demo §17).
  const {
    motionStyle: usersSheetMotionStyle,
    backdropStyle: usersBackdropStyle,
    sheetProps: usersSheetProps,
    requestClose: requestUsersSheetClose,
  } = useMobileSheetMotion(() => setPresenceOpen(false), { open: presenceOpen });
  // KAL-66 / KAL-460: the sheet is modal (dimmed page behind it) - focus goes
  // in, Tab stays in, Escape slides it away and focus comes back.
  const usersSheetFocusRef = useSheetFocus(presenceOpen, requestUsersSheetClose, usersSheetProps.ref);
  const popoverRef = useRef(null);
  const popoverInsideRefs = useMemo(() => [popoverRef], []);
  // useMenuFocus keeps the page still. Scroll only the menu if an arrow
  // key moved focus outside its visible rows.
  const revealRailMenuItem = ({ currentTarget, target }) => {
    if (!lastInputWasKeyboard()) return;
    // The opening transition scales screen rectangles, but scrollTop uses
    // layout pixels. Convert back and leave room for the focus ring.
    const menu = currentTarget.getBoundingClientRect();
    const item = target.getBoundingClientRect();
    const scale = menu.height && currentTarget.offsetHeight ? menu.height / currentTarget.offsetHeight : 1;
    const inset = currentTarget.clientTop + (parseFloat(window.getComputedStyle(currentTarget).paddingTop) || 0);
    const above = (item.top - menu.top) / scale - inset;
    const below = (item.bottom - menu.bottom) / scale + inset;
    if (above < 0) currentTarget.scrollTop += Math.floor(above);
    else if (below > 0) currentTarget.scrollTop += Math.ceil(below);
  };
  // The entire rail can scroll in landscape. Keep the first action below
  // the header and tool strip, even if the trigger is near the top.
  useLayoutEffect(() => {
    const menu = shareOpen ? shareMenuRef.current : moreOpen ? moreMenuRef.current : null;
    const button = railMenuButton.current;
    const rail = popoverRef.current?.parentElement;
    if (!menu || !button || !rail) return undefined;
    const place = () => {
      const top = rail.getBoundingClientRect().top + (parseFloat(window.getComputedStyle(rail).paddingTop) || 0);
      menu.style.setProperty('--rail-menu-top', `${top}px`);
      const bottom = Math.max(button.getBoundingClientRect().bottom, top + menu.offsetHeight);
      menu.style.setProperty('--rail-menu-bottom', `${window.innerHeight - bottom}px`);
    };
    place();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    observer?.observe(menu);
    observer?.observe(rail);
    rail.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    return () => {
      observer?.disconnect();
      rail.removeEventListener('scroll', place);
      window.removeEventListener('resize', place);
    };
  }, [shareOpen, moreOpen]);
  const openRailMenu = (event, which) => {
    railMenuButton.current = event.currentTarget;
    setPresenceOpen(false);
    if (which === 'share') {
      setMoreOpen(false);
      setShareOpen((open) => !open);
    } else {
      setShareOpen(false);
      setHoldToShape(isHoldToShapeEnabled());
      setMoreOpen((open) => !open);
    }
  };
  // withDevFakePresence: dev-only `?fakePeers=N`, as on the desktop footer.
  const presenceUsers = useMemo(() => normalizeMobilePresence(withDevFakePresence({
    presence: leftRailApi?.presence,
    // 2026-10-07 (phone loading): until the viewer publishes who is here, the
    // signed-in account stands in, so the avatar opens on your own initials
    // instead of a placeholder "U" that switched a moment later.
    currentUserId: leftRailApi?.currentUserId ?? signedInUser?.id ?? null,
    currentUserEmail: leftRailApi?.currentUserEmail ?? signedInUser?.email ?? null,
    currentUserDisplayName: leftRailApi?.currentUserDisplayName
      ?? signedInUser?.user_metadata?.full_name ?? null,
  })), [
    leftRailApi?.presence,
    leftRailApi?.currentUserId,
    leftRailApi?.currentUserEmail,
    leftRailApi?.currentUserDisplayName,
    signedInUser,
  ]);
  const deviceOnline = useBrowserOnline();
  const sync = useMemo(() => getMobileSyncPresentation(
    leftRailApi?.cloudSyncStatus,
    leftRailApi?.cloudSyncQueueSize,
    leftRailApi?.cloudSyncEnabled !== false,
    { offline: !deviceOnline },
  ), [leftRailApi?.cloudSyncStatus, leftRailApi?.cloudSyncQueueSize, leftRailApi?.cloudSyncEnabled, deviceOnline]);

  // Owner 2026-12-08: no separate sync dot on the rail any more. Your
  // picture's own dot (bottom right, 4:30) carries the sync colour, its name
  // starts with the sync word, and the Active users sheet it opens says what
  // is going on, with Retry where a retry can help.
  const syncTone = sync.state === 'unavailable' ? 'here'
    : sync.tone === 'warning' || sync.state === 'syncing' ? 'saving'
      : sync.state === 'offline' ? 'not-saved' : 'here';
  const syncWord = sync.state === 'unavailable' ? '' : `${String(sync.label).replace(/(\.\.\.|…)$/, '')}. `;
  // The desktop Share menu's own rows (utils/shareMenuRows.js, built by
  // AppShell); PDF tools stays in More on a phone.
  const shareItems = shareRows
    .filter((row) => row.id !== 'pdfTools')
    .map((row) => ({ ...row, onSelect: () => { commitPanelTyping(); row.onSelect(); } }));

  const activeTool = bottomToolbarApi?.activeTool || 'pan';
  const activeGroup = phoneActiveGroup(activeTool, { fiveGroups: toolGroupsFiveOn, measureMode: bottomToolbarApi?.measureMode, map: railToolToGroup });
  // Owner 2026-10-01 (Spaces toolbar): while a Space's areas are edited the
  // rail's own Select picks areas (no second Select), the area tools are the
  // open group's tools (so they morph in like a group switch), and a drawing
  // group leaves area editing, keeping the areas. Pan stays Pan.
  // Until the tool publishes its state (a render after the mode starts) the
  // rail draws its opening state, so the area tools morph in as one change.
  const regionApi = isAreaEditing(bottomToolbarApi) ? (bottomToolbarApi.regionToolbarApi || REGION_TOOLBAR_OPENING_STATE) : null;
  const regionPanArmed = Boolean(regionApi) && activeTool === 'pan';
  const regionDrawing = Boolean(regionApi) && regionApi.toolType !== 'move' && !regionPanArmed;
  const railGroupKey = regionApi ? 'areas' : openCategory;
  const userInitial = presenceUsers[0]?.initials || 'U';
  const presenceCount = Math.max(presenceUsers.length, 1);

  useEffect(() => {
    onAuxPanelStateChange?.(presenceOpen ? 'users' : (surveyListKind ? 'survey-list' : null));
    return () => onAuxPanelStateChange?.(null);
  }, [onAuxPanelStateChange, presenceOpen, surveyListKind]);

  // Another panel was opened (the dock stays usable under this sheet since
  // 2026-10-01): slide the Active users sheet away so only one sheet is up.
  const auxCloseKeyRef = useRef(auxCloseRequestKey);
  useEffect(() => {
    if (auxCloseKeyRef.current === auxCloseRequestKey) return;
    auxCloseKeyRef.current = auxCloseRequestKey;
    if (presenceOpen) requestUsersSheetClose();
  }, [auxCloseRequestKey, presenceOpen, requestUsersSheetClose]);

  // Nightly 'suite-match': a strip the viewer holds open after a setup card
  // was cancelled (Wall area's depth) stays open with nothing armed
  // (utils/toolSetupStep.js); toolRowHold is only ever set with the flag.
  const heldRailGroup = phoneGroupForHeldRow(bottomToolbarApi?.toolRowHold, toolGroupsFiveOn && Boolean(railGroupsBase.measure));
  useEffect(() => {
    if (activeGroup) {
      setOpenCategory(activeGroup);
    } else if (heldRailGroup) {
      setOpenCategory(heldRailGroup);
    } else {
      setOpenCategory(null);
    }
  }, [activeGroup, activeTool, heldRailGroup]);

  const [groupToolsEl, setGroupToolsEl] = useState(null);
  const [groupBoxEl, setGroupBoxEl] = useState(null);
  const [groupSlotEl, setGroupSlotEl] = useState(null);
  const [groupGhostLayerEl, setGroupGhostLayerEl] = useState(null);
  useRailGroupMotion({
    wrap: groupToolsEl, box: groupBoxEl, slot: groupSlotEl, layer: groupGhostLayerEl, groupKey: railGroupKey, glyphPx: SUBTOOL_GLYPH,
  });

  // Phone survey round (2026-10-13): the survey block of the rail - the
  // marker-shape chip, then the category and entity disc columns, each long
  // one ending in an "All" disc (MobileSurveyRail.jsx). How many discs each
  // column draws is the desktop count rule, fitted to the rail's height.
  const surveyToolbar = bottomToolbarApi?.surveyToolbar || null;
  const surveyRailOn = Boolean(bottomToolbarApi?.showSurveyPanel && surveyToolbar && !bottomToolbarApi?.regionEditing);
  const surveyCategories = surveyRailOn ? (surveyToolbar.categories || []) : [];
  const surveyEntities = surveyRailOn ? (surveyToolbar.entities || []) : [];
  const [railMainEl, setRailMainEl] = useState(null);
  const [surveyAnchorEl, setSurveyAnchorEl] = useState(null);
  // Entering / leaving Survey: the survey chips fade and grow in (and out)
  // and anything they move glides (owner 2026-12-02).
  useRailSurveyMotion(railMainEl, surveyRailOn);
  // When an open tool group (Shapes on an iPhone SE) runs the column past the
  // rail, the rail scrolls (owner rule: scroll, never compress). Mark it so
  // CSS can fade the bottom edge as a hint that more tools sit below.
  useEffect(() => {
    const el = railMainEl;
    if (!el) return undefined;
    let frame = 0;
    const update = () => {
      frame = 0;
      const more = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      if (more) el.setAttribute('data-more-below', 'true');
      else el.removeAttribute('data-more-below');
      // Scroll room under the last tool so it can clear the fade and the
      // footer's "more" button (see .mobile-pdf-tools__main[data-overflows]).
      const room = el.hasAttribute('data-overflows') ? 20 : 0;
      if (el.scrollHeight - room > el.clientHeight + 2) el.setAttribute('data-overflows', 'true');
      else el.removeAttribute('data-overflows');
    };
    // A phone held sideways scrolls the whole rail instead of this column
    // (see the landscape rule in mobilePdfViewer.css), so the rail gets the
    // same "more below" mark for its own fade.
    const rail = el.parentElement;
    const updateRail = () => {
      if (!rail) return;
      const scrolls = rail.scrollHeight > rail.clientHeight + 2;
      const more = scrolls && rail.scrollTop + rail.clientHeight < rail.scrollHeight - 2;
      if (more) rail.setAttribute('data-more-below', 'true');
      else rail.removeAttribute('data-more-below');
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { update(); updateRail(); }); };
    update();
    updateRail();
    el.addEventListener('scroll', schedule, { passive: true });
    rail?.addEventListener('scroll', schedule, { passive: true });
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    resize?.observe(el);
    if (rail) resize?.observe(rail);
    const mutation = typeof MutationObserver === 'function' ? new MutationObserver(schedule) : null;
    mutation?.observe(rail || el, { childList: true, subtree: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener('scroll', schedule);
      rail?.removeEventListener('scroll', schedule);
      rail?.removeAttribute('data-more-below');
      resize?.disconnect();
      mutation?.disconnect();
    };
  }, [railMainEl]);
  // A phone held sideways (Android, 360px tall) leaves the tool column about
  // 100px: an opened group landed below it, hidden under the footer, so a tap
  // where Measure was drawn opened History. Scroll the open group into view
  // once it has glided open, keeping the chip above it in sight.
  useEffect(() => {
    const main = railMainEl;
    const wrap = groupToolsEl;
    if (!railGroupKey || !main || !wrap) return undefined;
    let gone = false;
    const reveal = () => {
      if (gone) return;
      // Sideways phones scroll the whole rail, not just its main part:
      // move whichever box actually scrolls.
      let box = main;
      while (box && box !== document.body && box.scrollHeight <= box.clientHeight + 1) box = box.parentElement;
      if (!box || box === document.body) return;
      const m = box.getBoundingClientRect();
      const w = wrap.getBoundingClientRect();
      // Pan and Select stay pinned over the column's top (KAL-962), so the
      // open group's chip must land below them, not under them.
      const pinned = main.querySelector('.mobile-pdf-tools__pinned');
      const topEdge = pinned ? Math.max(m.top, pinned.getBoundingClientRect().bottom) : m.top;
      // 8px more than the last tool needs, so it clears the column's fade.
      const delta = Math.min(w.bottom + 8 - m.bottom, w.top - 40 - topEdge);
      if (delta > 1) box.scrollTo({ top: box.scrollTop + delta, behavior: 'smooth' });
    };
    // A slow phone is still opening the group at 230ms, and half a group
    // measured too short: its last tools stayed cut off. Wait for the glide.
    const timer = setTimeout(() => {
      const gliding = wrap.getAnimations?.({ subtree: true }) || [];
      if (!gliding.length) reveal();
      else Promise.allSettled(gliding.map((glide) => glide.finished)).then(reveal);
    }, 230);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [railGroupKey, railMainEl, groupToolsEl]);
  const surveyRailBudget = useMobileSurveyRailSlots({
    mainEl: railMainEl,
    anchorEl: surveyAnchorEl,
    groupOpen: Boolean(railGroupKey),
    bothColumns: surveyCategories.length > 0 && surveyEntities.length > 0,
  });
  // #1853: when Survey mode turns on in a short landscape viewport where the
  // whole rail scrolls, reset scroll to the top so Pan, Select, and the
  // promoted Survey category filter dots (C/D/I/All) are immediately visible.
  useEffect(() => {
    if (!surveyRailOn || !railMainEl) return;
    const rail = railMainEl.parentElement;
    if (rail && rail.scrollTop > 0) rail.scrollTop = 0;
  }, [surveyRailOn, railMainEl]);
  const surveyPlan = planPhoneSurveyRail({
    categoryCount: surveyCategories.length,
    entityCount: surveyEntities.length,
    slots: surveyRailBudget.slots,
    firstColumnMax: surveyRailBudget.firstColumnMax,
  });
  const markerArmed = activeTool === 'survey-marker';

  const [measureMenuAnchor, setMeasureMenuAnchor] = useState(null);
  useEffect(() => { setMeasureMenuAnchor(null); }, [activeTool, openCategory]);
  const stampPickerOpen = useStampPickerOpen();
  const signatureCardOpen = useSignatureCardOpen();
  const [imageCameraOn] = useState(() => isFeatureOn('image-camera'));
  const imageMenu = useImageInsertMenu({ camera: imageCameraOn, onBeforeOpen: closeInsertCards });
  const rulerOn = useRulerOn();
  const selectTool = (toolId) => {
    bottomToolbarApi?.setActiveTool?.(toolId);
    bottomToolbarApi?.setActiveCategoryDropdown?.(null);
  };

  // 2026-10-01 (owner: rail toggles must read the way they look): a survey
  // category or entity disc that is already armed (gold) disarms on a second
  // tap and hands the tool back to Pan, like a closed tool group. Any other tap
  // arms it exactly as before.
  const toggleSurveyPick = (picked, arm) => {
    if (picked && activeTool === 'survey-marker') {
      selectTool('pan');
      return;
    }
    arm();
  };

  // #1986 (five groups): Measure arms the last measure used and Insert the
  // last Insert tool that stays armed, as the desktop's group buttons do
  // (PDFViewer handleArmToolGroup). Opening Shapes or Text skips a last tool
  // that now sits in Measure or Insert (the Counter, a Note): railToolToGroup.
  // A Measure arm that holds the row open (a last Wall area or Volume, Nightly
  // 'suite-match') keeps the 'measure' dropdown the viewer set: clearing it
  // ends the hold and shuts the strip at once. The same goes for Insert with
  // no tool that stays armed (only Stamp, say). The effect below clears it
  // once a tool is armed, as for every other phone pick.
  const armFiveGroup = (groupId) => {
    if (activeGroup === groupId) return;
    bottomToolbarApi?.armToolGroup?.(groupId);
    if (groupId !== 'measure' && groupId !== 'insert') bottomToolbarApi?.setActiveCategoryDropdown?.(null);
  };
  const heldDropdownLeft = toolGroupsFiveOn
    && ['measure', 'insert'].includes(bottomToolbarApi?.activeCategoryDropdown)
    && !bottomToolbarApi?.toolRowHold;
  const setCategoryDropdown = bottomToolbarApi?.setActiveCategoryDropdown;
  useEffect(() => {
    if (heldDropdownLeft) setCategoryDropdown?.(null);
  }, [heldDropdownLeft, setCategoryDropdown]);

  const toggleCategory = (groupId) => {
    const group = railGroupsBase[groupId];
    // UX 2026-09-16 (phone chrome pass): a second tap on the group that is
    // already open closes its strip and gives the rail its height back. The
    // armed tool is deliberately left alone — closing the strip is a view
    // change, not a tool change. Reference: Drawboard PDF's phone rail
    // collapses an expanded group on a repeat tap. Opening a group still arms
    // its last-used tool (unchanged).
    // RULED CHANGE 2026-10-01 (owner: closing a group that way left its icon
    // gold, because its tool stayed armed): the repeat tap now also hands the
    // tool back to Pan, so a closed group is never the live one. Pan, not
    // "whatever came before": it is the phone's resting tool, the tool a
    // one-shot Survey Marker placement already returns to, and the same
    // result every time, whatever was armed before the group opened.
    if (openCategory === groupId) {
      setOpenCategory(null);
      if (activeGroup === groupId) selectTool('pan');
      return;
    }
    setOpenCategory(groupId);
    if (group?.armsGroup) { armFiveGroup(groupId); return; }
    if (activeGroup !== groupId) {
      const lastUsed = groupId === 'draw'
        ? bottomToolbarApi?.lastDrawTool
        : groupId === 'shape'
          ? bottomToolbarApi?.lastShapeTool
          : bottomToolbarApi?.lastReviewTool;
      const preferred = railToolToGroup[lastUsed] === groupId ? lastUsed : null;
      selectTool(preferred && TOOL_TO_GROUP[preferred] === groupId ? preferred : group.fallback);
    }
  };

  return (
    <>
      <DismissBarrier
        active={moreOpen || shareOpen}
        insideRefs={popoverInsideRefs}
        onDismiss={() => {
          setMoreOpen(false);
          setShareOpen(false);
        }}
      />
      <aside className="mobile-pdf-tools" aria-label="Document tools">
        <div ref={setRailMainEl} className="mobile-pdf-tools__main">
          {/* KAL-962 (owner 2026-12-21, copy Drawboard): Pan and Select stay
              in sight at the top of the rail. When an open group makes the
              column scroll, the tools scroll under them; they never leave. */}
          <div className="mobile-pdf-tools__pinned">
          <RailButton active={activeTool === 'pan'} icon="pan" label="Pan" data-tool-switch="true" onClick={() => { setOpenCategory(null); selectTool('pan'); }} />
          {/* PASS 7 (board 7, owner ruling 2026-09-22): Select is a PLAIN rail
              chip, the same 28px square as Pan and the group buttons. Tapping it
              arms the family and nothing else — no caret, no pop-up menu, and no
              gold box around the armed chip; armed reads as the gold glyph only.
              Which mode is live (Box / Lasso / Text) is chosen in the segmented
              toggle the strip shows while Select is armed, which is the same
              control the desktop bar draws, so a mode picked on one platform
              reads the same on the other. */}
          <RailButton
            active={regionApi
              ? (regionApi.toolType === 'move' && !regionPanArmed)
              : (activeTool === 'select' || activeTool === 'text-select')}
            label={getSelectFamilyLabel(activeTool, bottomToolbarApi?.selectionMode)}
            data-tool-switch="true"
            onClick={() => {
              if (regionApi) {
                regionApi.setToolType?.('move');
                return;
              }
              setOpenCategory(null);
              selectTool(
                activeTool === 'text-select' || bottomToolbarApi?.selectionMode === 'text'
                  ? 'text-select'
                  : 'select',
              );
            }}
          >
            {/* UX: centre the glyph on the phone rail axis; the desktop
                horizontal pair's -3px shift does not fit a vertical rail. */}
            <Icon name="selectGroup" size={RAIL_GLYPH} color="currentColor" />
          </RailButton>
          <div className="mobile-pdf-tools__divider" />
          </div>
          {Object.entries(railGroupsBase).map(([groupId, group]) => (
            <RailButton
              key={groupId}
              active={!regionApi && (activeGroup === groupId || openCategory === groupId)}
              icon={group.icon}
              label={group.label}
              data-tool-switch="true"
              data-rail-tool-group={groupId}
              // View-only: Draw / Shapes / Text dim and go inert (ReadOnlyGate.css).
              // A Commenter still opens the group that holds Page comment.
              data-readonly-disabled={commenterOnly && group.tools?.some((t) => t.id === 'pin') ? undefined : 'true'}
              // Area editing: a drawing group leaves it, keeping the areas,
              // and opens that group (owner 2026-10-26).
              onClick={() => {
                if (regionApi) regionApi.leave?.();
                toggleCategory(groupId);
              }}
            />
          ))}
          {/* Owner 2026-10-01: the desktop group-switch morph on the phone
              (useRailGroupMotion). The block stays mounted, closed at zero
              height, so a switch can morph slot by slot and the block can
              glide open and shut instead of popping in and out. */}
          <div
            ref={setGroupToolsEl}
            className={`mobile-pdf-tools__group-tools${railGroupKey ? ' is-open' : ''}`}
          >
            <div className="mobile-pdf-tools__divider is-short" />
            <div ref={setGroupBoxEl} className="mobile-pdf-tools__subtools is-group">
              <div ref={setGroupSlotEl} className="mobile-pdf-tools__group-slot">
                {regionApi && (
                  <>
                    <RailButton
                      active={regionDrawing && regionApi.toolType === 'rectangular'}
                      icon="areaRect"
                      glyph={SUBTOOL_GLYPH}
                      label="Rectangle area"
                      data-morph-icon="areaRect"
                      onClick={() => regionApi.setToolType?.('rectangular')}
                    />
                    <RailButton
                      active={regionDrawing && regionApi.toolType === 'polygon'}
                      icon="areaPolygon"
                      glyph={SUBTOOL_GLYPH}
                      label="Polygon area"
                      data-morph-icon="areaPolygon"
                      onClick={() => regionApi.setToolType?.('polygon')}
                    />
                    <RailButton
                      active={regionDrawing && regionApi.toolType === 'freehand'}
                      icon="areaFreehand"
                      glyph={SUBTOOL_GLYPH}
                      label="Lasso area"
                      data-morph-icon="areaFreehand"
                      onClick={() => regionApi.setToolType?.('freehand')}
                    />
                    <RailButton
                      active={regionDrawing && regionApi.toolType === 'erase'}
                      icon="eraser"
                      glyph={SUBTOOL_GLYPH}
                      label="Erase area"
                      data-morph-icon="eraser"
                      onClick={() => regionApi.setToolType?.('erase')}
                    />
                    <div className="mobile-pdf-tools__divider is-short" />
                    <RailButton
                      active={regionApi.selectionMode === 'add'}
                      icon="plus"
                      glyph={SUBTOOL_GLYPH}
                      label="Add to area"
                      data-morph-icon="plus"
                      onClick={() => regionApi.setSelectionMode?.('add')}
                    />
                    <RailButton
                      active={regionApi.selectionMode === 'subtract'}
                      icon="minus"
                      glyph={SUBTOOL_GLYPH}
                      label="Subtract from area"
                      data-morph-icon="minus"
                      onClick={() => regionApi.setSelectionMode?.('subtract')}
                    />
                  </>
                )}
                {!regionApi && (railToolGroups[openCategory]?.tools || []).filter((tool) => (!tool.flag || isFeatureOn(tool.flag)) && (!tool.cloudOnly || bottomToolbarApi?.pinsAvailable) && !(tool.notWithPins && bottomToolbarApi?.pinsAvailable)).map((tool) => ((openCategory === 'shape' || openCategory === 'measure') && !tool.toggle ? (
                  <RailButton
                    key={tool.id}
                    // #1986: in the Measure group (Nightly 'tool-groups-five')
                    // each measure kind is its own button, as on the desktop's
                    // Measure strip; Page scale opens its card.
                    active={tool.measureKind
                      ? (tool.measureKind === 'scale' ? !!bottomToolbarApi?.measureScaleDialogOpen : bottomToolbarApi?.measureMode === tool.measureKind)
                      : isMobileShapeToolActive(tool.id, { activeTool, lineBorderStyle: bottomToolbarApi?.lineBorderStyle, measureMode: bottomToolbarApi?.measureMode, measureScaleDialogOpen: bottomToolbarApi?.measureScaleDialogOpen })}
                    icon={tool.icon}
                    glyph={SUBTOOL_GLYPH}
                    label={tool.label}
                    data-morph-icon={tool.icon}
                    data-tool-switch="true"
                    data-measure-tool={tool.measure ? 'menu' : tool.measureKind}
                    aria-haspopup={tool.measure ? 'menu' : undefined}
                    aria-expanded={tool.measure ? !!measureMenuAnchor : undefined}
                    disabled={railToolViewOnly(tool)}
                    onClick={(e) => {
                      if (railToolViewOnly(tool)) return;
                      if (tool.measureKind) {
                        applyMobileMeasurePick(tool.measureKind, bottomToolbarApi);
                        bottomToolbarApi?.setActiveCategoryDropdown?.(null);
                        return;
                      }
                      if (tool.measure) {
                        setMeasureMenuAnchor(e.currentTarget);
                        return;
                      }
                      selectTool(applyMobileShapePick(tool.id, bottomToolbarApi));
                    }}
                  />
                ) : (
                  <RailButton
                    key={tool.id}
                    active={tool.toggle ? rulerOn : tool.picker === 'signature' ? signatureCardOpen : tool.picker ? stampPickerOpen : activeTool === tool.id && !stampPickerOpen && !signatureCardOpen}
                    icon={tool.icon}
                    glyph={SUBTOOL_GLYPH}
                    label={tool.label}
                    disabled={tool.disabled || railToolViewOnly(tool)}
                    data-morph-icon={tool.icon}
                    data-tool-switch="true"
                    {...(tool.action === 'image' && imageMenu.hasMenu ? { 'aria-haspopup': 'menu', 'aria-expanded': imageMenu.open } : {})}
                    onClick={(e) => {
                      if (tool.disabled || railToolViewOnly(tool)) return;
                      if (tool.toggle) { toggleRuler(); return; }
                      // Placed from their card: the tool armed before lets go, or a
                      // tap beside the card would drop its mark (a new note).
                      if (tool.picker && activeGroup === 'insert') bottomToolbarApi?.holdInsertRow?.();
                      if (tool.picker === 'signature') { if (stampPickerOpen) setStampPickerOpen(false); setSignatureCardOpen(!signatureCardOpen); return; }
                      if (signatureCardOpen) setSignatureCardOpen(false);
                      if (tool.picker) { setStampPickerOpen(!stampPickerOpen); return; }
                      if (tool.action === 'equation') { if (stampPickerOpen) setStampPickerOpen(false); window.dispatchEvent(new CustomEvent(EQUATION_OPEN_EVENT)); return; }
                      if (tool.action === 'image') { imageMenu.toggle(e); return; }
                      if (tool.action === 'audio-note') { if (stampPickerOpen) setStampPickerOpen(false); window.dispatchEvent(new CustomEvent(AUDIO_NOTE_OPEN_EVENT)); return; }
                      if (tool.action) { if (stampPickerOpen) setStampPickerOpen(false); pickImageToInsert(); return; }
                      if (stampPickerOpen) setStampPickerOpen(false);
                      selectTool(tool.id);
                    }}
                  />
                )))}
                {imageMenu.element}
                {measureMenuAnchor && (
                  <MeasureToolMenu anchor={measureMenuAnchor} onDismiss={() => setMeasureMenuAnchor(null)} phone>
                    {mobileMeasureItems(isFeatureOn('measure-depth'), { angle: isFeatureOn('measure-angle') }).map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        role="menuitem"
                        aria-current={bottomToolbarApi?.measureMode === m.key || undefined}
                        data-measure-tool={m.key}
                        className={`btn ${bottomToolbarApi?.measureMode === m.key ? 'btn-active' : 'btn-ghost'}`}
                        style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, justifyContent: 'flex-start', padding: '0 12px' }}
                        onClick={() => {
                          setMeasureMenuAnchor(null);
                          applyMobileMeasurePick(m.key, bottomToolbarApi);
                          bottomToolbarApi?.setActiveCategoryDropdown?.(null);
                        }}
                      >
                        <Icon name={m.icon} size={SUBTOOL_GLYPH} color="currentColor" />
                        {m.label}
                      </button>
                    ))}
                  </MeasureToolMenu>
                )}
              </div>
              <div ref={setGroupGhostLayerEl} className="mobile-pdf-tools__group-ghosts" data-loadout-ghost-layer="true" aria-hidden="true" />
            </div>
          </div>
          {surveyRailOn && (
            <>
              <div className="mobile-pdf-tools__divider is-short" data-rail-survey-divider="shape" />
              <MobileMarkerShapeChip armed={markerArmed} onArm={() => surveyToolbar.onArmMarker?.()} glyph={RAIL_GLYPH} />
            </>
          )}
          {surveyRailOn && surveyCategories.length > 0 && (
            <MobileSurveyCategoryColumn
              toolbar={surveyToolbar}
              armed={markerArmed}
              max={surveyPlan.categoryMax}
              columnRef={setSurveyAnchorEl}
              allOpen={surveyListKind === 'categories'}
              onOpenAll={() => { setPresenceOpen(false); setMoreOpen(false); setSurveyListKind('categories'); }}
              onTapCategory={(category) => toggleSurveyPick(
                surveyToolbar.selectedCategoryId === category.id,
                () => surveyToolbar.onSelectCategory?.(category.id),
              )}
            />
          )}
          {surveyRailOn && surveyEntities.length > 0 && (
            <>
              {surveyCategories.length > 0 && <div className="mobile-pdf-tools__divider is-short" data-rail-survey-divider="entities" />}
              <MobileSurveyEntityColumn
                toolbar={surveyToolbar}
                armed={markerArmed}
                max={surveyPlan.entityMax}
                columnRef={surveyCategories.length > 0 ? undefined : setSurveyAnchorEl}
                allOpen={surveyListKind === 'entities'}
                onOpenAll={() => { setPresenceOpen(false); setMoreOpen(false); setSurveyListKind('entities'); }}
                onTapEntity={(entity) => {
                  // Survey audit P1-3: a second tap on the picked entity
                  // drops just the entity while a category is armed (it
                  // used to disarm the whole tool).
                  if (surveyToolbar.selectedEntityId === entity.id && surveyToolbar.selectedCategoryId && markerArmed) {
                    surveyToolbar.onSelectEntity?.(null);
                    return;
                  }
                  toggleSurveyPick(surveyToolbar.selectedEntityId === entity.id, () => surveyToolbar.onSelectEntity?.(entity.id));
                }}
              />
            </>
          )}
        </div>

        <div className="mobile-pdf-tools__footer" ref={popoverRef}>
          {/* Polish 3 (2026-10-04): an open menu is not a picked tool, so it
              never turns gold (gold = the active tool, owner 2026-10-02). The
              trigger says it is open (aria-expanded) and its glyph lights to
              --text-1, as the Spaces export icon does (styles.css). */}
          {/* Owner 2026-12-08: Share (with every export inside) sits where
              the drawing-preferences hand was; the hand's choices moved into
              More. With the flag off, Share and Export stay in the top bar. */}
          {exportsInShare && shareItems.length > 0 && (
            <RailButton
              icon="share"
              label="Share or export"
              aria-haspopup="menu"
              aria-expanded={shareOpen}
              data-mobile-header-export="true"
              data-viewer-share="true"
              onClick={(event) => openRailMenu(event, 'share')}
            />
          )}
          <div className="mobile-pdf-tools__footer-stack">
            <RailButton
              icon="more"
              label="More document options"
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              onClick={(event) => openRailMenu(event, 'more')}
            />
            <RailButton
              icon="history"
              label="History"
              disabled={!leftRailApi?.documentId}
              onClick={() => {
                setPresenceOpen(false);
                setMoreOpen(false);
                setShareOpen(false);
                onOpenPanel?.('history');
              }}
            />
            {/* A visitor's file on this device has no one else on it, and
                the visitor no name: the "U" face read as a stranger. */}
            {!isDeviceDocumentId(leftRailApi?.documentId) && (
            <RailButton
              label={`${syncWord}${presenceCount} active user${presenceCount === 1 ? '' : 's'}`}
              aria-haspopup="dialog"
              aria-expanded={presenceOpen}
              data-sync-state={sync.state}
              onClick={() => { setPresenceOpen((open) => !open); setMoreOpen(false); setShareOpen(false); }}
            >
              <span className="mobile-pdf-tools__avatar" style={presenceUsers[0]?.face}>
                {userInitial}
                <span className="mobile-presence-dot" data-presence-dot="here" data-sync-dot={syncTone} />
              </span>
              {presenceCount > 1 && <span className="mobile-pdf-tools__user-count">+{presenceCount - 1}</span>}
            </RailButton>
            )}
          </div>

          <MotionPresence open={shareOpen} kind="menu">
          {shareOpen ? (
            <div className="mobile-pdf-tools__popover is-share" role="menu" aria-label="Share or export" ref={shareMenuRef} onFocus={revealRailMenuItem}>
              {shareItems.map((item, index) => [
                item.separatorBefore && index > 0
                  ? <hr key={`${item.label}-rule`} className="mobile-pdf-tools__popover-rule" />
                  : null,
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  aria-disabled={item.offReason ? true : undefined}
                  onClick={() => {
                    if (!item.offReason) setShareOpen(false);
                    activateOrExplain(item.offReason, item.onSelect);
                  }}
                >
                  <Icon name={item.icon} size={16} color="currentColor" />
                  {item.label}
                </button>,
              ])}
            </div>
          ) : null}
          </MotionPresence>

          {/* Opens and closes on the menu motion (motion.css); MotionPresence
              keeps it for its exit (owner 2026-12-02). */}
          <MotionPresence open={moreOpen} kind="menu">
          {moreOpen ? (
            <div className="mobile-pdf-tools__popover is-more" role="group" aria-label="More document options" ref={moreMenuRef} onFocus={revealRailMenuItem}>
              {/* A file kept only on this device has no picture on the rail
                  to carry the sync dot, so its save state leads this menu. */}
              {isDeviceDocumentId(leftRailApi?.documentId) && sync.state !== 'unavailable' && (
                <p className="mobile-pdf-tools__popover-status" data-sync-state={sync.state}>
                  <span aria-hidden="true" style={{ background: sync.color }} />
                  <span>
                    <strong>{sync.label}</strong>
                    {sync.compactMessage}
                  </span>
                </p>
              )}
              {/* Owner 2026-12-08: the drawing-preferences hand left the rail;
                  its choices live here (docs/GESTURE-CONTRACT.md). */}
              <p className="mobile-pdf-tools__popover-heading">Annotate with</p>
              <div role="menu" aria-label="More document options">
                <div role="group" aria-label="Drawing preferences">
                  {DRAW_MODE_OPTIONS.map((option) => (
                    <button
                      key={option.mode}
                      type="button"
                      role="menuitemradio"
                      aria-checked={option.mode === drawMode}
                      data-pencil-mode-option={option.mode}
                      onClick={() => {
                        setMoreOpen(false);
                        setDrawMode(option.mode);
                      }}
                    >
                      <Icon name={option.icon} size={16} color="currentColor" />
                      <span className="mobile-pdf-tools__popover-word" aria-label={option.label}>{option.short}</span>
                      {option.mode === drawMode && <Icon name="check" size={16} color="currentColor" className="mobile-pdf-tools__popover-tick" />}
                    </button>
                  ))}
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={holdToShape}
                    data-hold-to-shape="true"
                    onClick={() => {
                      setMoreOpen(false);
                      setHoldToShapeEnabled(!holdToShape);
                      setHoldToShape(!holdToShape);
                    }}
                  >
                    <Icon name="shapes" size={16} color="currentColor" />
                    <span className="mobile-pdf-tools__popover-word">Hold to shape</span>
                    {holdToShape && <Icon name="check" size={16} color="currentColor" className="mobile-pdf-tools__popover-tick" />}
                  </button>
                </div>
                <hr className="mobile-pdf-tools__popover-rule" />
                {!exportsInShare && (
                <>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!bottomToolbarApi?.exportAnnotatedPdf}
                  onClick={() => {
                    setMoreOpen(false);
                    bottomToolbarApi?.exportAnnotatedPdf?.();
                  }}
                >
                  <Icon name="filePdf" size={16} color="currentColor" />
                  Export annotated PDF
                </button>
                {/* KAL-393: the marks alone as an XFDF file; the PDF stays the same. */}
                <button
                  type="button"
                  role="menuitem"
                  disabled={!bottomToolbarApi?.exportXfdf}
                  onClick={() => {
                    setMoreOpen(false);
                    bottomToolbarApi?.exportXfdf?.();
                  }}
                >
                  <Icon name="fileDown" size={16} color="currentColor" />
                  Export annotations (XFDF)
                </button>
                {/* KAL-410: marks, change log and page pictures in one ZIP. */}
                <button
                  type="button"
                  role="menuitem"
                  disabled={!bottomToolbarApi?.exportReviewBundle}
                  onClick={() => {
                    setMoreOpen(false);
                    bottomToolbarApi?.exportReviewBundle?.();
                  }}
                >
                  <Icon name="fileArchive" size={16} color="currentColor" />
                  Export review package (ZIP)
                </button>
                </>
                )}
                {/* Merge, split, compress, OCR... on this document; AppShell
                    listens and opens the Documents dialog (PdfToolsDialog). */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    window.dispatchEvent(new CustomEvent('survey-open-pdf-tools'));
                  }}
                >
                  <Icon name="document" size={16} color="currentColor" />
                  PDF tools…
                </button>
                {/* Hide all marks (Nightly 'hide-marks'): the phone has no
                    right rail, so its eye lives here. The chip over the page
                    brings them back. */}
                {isFeatureOn('hide-marks') && (
                  <button
                    type="button"
                    role="menuitem"
                    data-mobile-hide-marks=""
                    onClick={() => {
                      setMoreOpen(false);
                      setMarksHidden(!allMarksHidden);
                    }}
                  >
                    <EyeGlyph open={!allMarksHidden} size={16} />
                    {allMarksHidden ? 'Show marks' : 'Hide marks'}
                  </button>
                )}
                {/* The phone has no tab strip to right-click, so the open
                    document is renamed from here (owner 2026-10-29: everything
                    with a name can be renamed). AppShell opens the same dialog
                    the tab menu does. Someone who can only look or comment has
                    no such row, as in Walkthru. */}
                {!bottomToolbarApi?.viewOnly && (
                  <button
                    type="button"
                    role="menuitem"
                    data-mobile-rename-document="true"
                    disabled={!leftRailApi?.documentId}
                    onClick={() => {
                      setMoreOpen(false);
                      window.dispatchEvent(new CustomEvent(RENAME_OPEN_DOCUMENT_EVENT));
                    }}
                  >
                    <Icon name="edit" size={16} color="currentColor" />
                    Rename document…
                  </button>
                )}
                {/* Version history (Nightly, flag 'document-versions'): the
                    desktop's "v3" button, for the phone. Opens the same list,
                    and from there an older version or the overlay compare. */}
                {versions && (
                  <button
                    type="button"
                    role="menuitem"
                    data-mobile-document-versions="true"
                    onClick={() => {
                      setMoreOpen(false);
                      versions.onOpen();
                    }}
                  >
                    <Icon name="history" size={16} color="currentColor" />
                    {versions.label}
                  </button>
                )}
                {/* RULED 2026-09-22 (owner): "More = Export + Save log". Save log
                    used to be gated on window.Capacitor.isNativePlatform(), so the
                    menu on web mobile held ONE row and the ruling's second item
                    simply was not there — and web mobile is the only place a phone
                    user can hit Cmd+Shift+L from, which is to say nowhere. The row
                    fires the same event that shortcut does (see AppShell's
                    keyHandler), so the two paths are one path and it works wherever
                    the app runs. */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    const buffer = window.__consoleLogBuffer;
                    window.dispatchEvent(new CustomEvent('save-log-banner-start', {
                      detail: {
                        consoleText: Array.isArray(buffer) && buffer.length > 0
                          ? buffer.join('\n')
                          : '(no console output captured)',
                      },
                    }));
                  }}
                >
                  <Icon name="infoCircle" size={16} color="currentColor" />
                  Save log
                </button>
              </div>
              {/* UX (owner ruling 2026-09-17): zoom lives in exactly ONE place on
                  phone — the header's zoom menu behind the % pill. The two
                  duplicate zoom rows that used to sit here were removed so the
                  kebab stays a short document-actions list (export, and Save log
                  on native) instead of a second zoom control. Guarded by
                  tests/mobilePhoneSheetAndMoreMenuGuard.test.mjs. */}
            </div>
          ) : null}
          </MotionPresence>

        </div>
      </aside>
      {presenceOpen && (
        <>
          <button
            type="button"
            className="mobile-pdf-sheet-backdrop"
            aria-label="Close active users"
            onClick={requestUsersSheetClose}
            style={usersBackdropStyle}
          />
          <section className="mobile-pdf-sheet mobile-pdf-users-sheet" role="dialog" aria-modal="true" aria-label="Active users" {...usersSheetProps} ref={usersSheetFocusRef} tabIndex={-1} style={usersSheetMotionStyle}>
            <div className="mobile-pdf-sheet__handle" />
            {/* Owner 2026-09-30: no close X - a tap outside or a swipe down
                (anywhere on the sheet) closes it. */}
            <header>
              <div>
                <strong>Active users</strong>
                <span>{presenceCount} viewing this document</span>
              </div>
            </header>
            {/* Owner 2026-12-08: the save state that the rail's own dot used
                to show, now told by your picture's dot and spelled out here. */}
            {sync.state !== 'unavailable' && (
              <div className="mobile-pdf-users-sheet__sync" data-sync-state={sync.state} role="status">
                {sync.state === 'syncing'
                  ? <Spinner size={12} color={sync.color} style={{ boxShadow: 'none' }} />
                  : <span aria-hidden="true" style={{ background: sync.color }} />}
                <p>
                  <strong>{sync.label}</strong>
                  {sync.state !== 'synced' && <span>{sync.compactMessage}</span>}
                </p>
                {typeof leftRailApi?.cloudSyncOnRetry === 'function' && sync.canRetry !== false && sync.state !== 'synced' && (
                  <button
                    type="button"
                    aria-label="Retry now"
                    onClick={() => { void leftRailApi.cloudSyncOnRetry(); }}
                  >
                    <Icon name="retry" size={17} color="currentColor" />
                  </button>
                )}
              </div>
            )}
            <div className="mobile-pdf-users-sheet__list">
              {(presenceUsers.length ? presenceUsers : [{ id: 'current', label: 'You', initials: 'U', isCurrent: true }]).map((person) => (
                <div key={person.id} className="mobile-pdf-users-sheet__row">
                  <span className="mobile-pdf-users-sheet__avatar" style={person.face}>
                    {person.initials}
                    <span className="mobile-presence-dot" data-presence-dot={person.state || 'here'} />
                  </span>
                  <p>
                    <strong>{person.label}{person.isCurrent ? ' (you)' : ''}</strong>
                    <span>{person.role || (person.isCurrent ? 'Document owner' : 'Collaborator')}</span>
                  </p>
                  <em data-presence-state={person.state || 'here'}>{person.status || person.stateLabel || 'Here now'}</em>
                </div>
              ))}
            </div>
            <SpotlightMeButton phone onDone={requestUsersSheetClose} />
          </section>
        </>
      )}
      <MobileSurveyAllSheet
        kind={surveyRailOn ? surveyListKind : null}
        toolbar={surveyToolbar}
        armed={markerArmed}
        closeKey={auxCloseRequestKey}
        onClose={() => setSurveyListKind(null)}
      />
      <MobileToolProperties
        api={bottomToolbarApi}
        onOpenSurveyList={(kind) => { setPresenceOpen(false); setMoreOpen(false); setSurveyListKind(kind); }}
      />
    </>
  );
}

export function MobilePdfViewerDock({ onOpenPanel, onToggleHub, onOpenSurvey, hubMode = 'pages', hubOpen = false, spacesActive, surveyActive, covered = false, openPanel = null }) {
  const hubLabels = { pages: 'Pages', search: 'Search', bookmarks: 'Bookmarks', layers: 'Layers', library: 'Library', comments: 'Comments', markups: 'Annotations' };
  // Pages draws the desktop rail's Pages glyph (PDFSidebar), not the document.
  const hubIcons = { pages: 'pages', search: 'search', bookmarks: 'bookmark', layers: 'layers', library: 'library', comments: 'comment', markups: 'annotations' };
  // `covered`: a phone panel is open over the dock. The dock stays mounted
  // under it (so it is already in place when the panel slides away - see
  // AppShell), but takes no focus, taps or screen-reader reads meanwhile.
  return (
    <nav
      className="mobile-pdf-dock"
      aria-label="Document panels"
      aria-hidden={covered ? 'true' : undefined}
      inert={covered}
    >
      <div className="mobile-pdf-dock__surface" aria-hidden="true" />
      <button
        type="button"
        className={`mobile-pdf-dock__side${spacesActive ? ' is-active' : ''}`}
        aria-label="Open spaces"
        // Owner 2026-10-07: a dock button toggles its sheet, so it says
        // whether that sheet is up (no highlight - see AppShell's note).
        aria-expanded={openPanel === 'spaces'}
        onClick={() => onOpenPanel?.('spaces')}
      >
        <Icon name="spaces" size={DOCK_GLYPH} color="currentColor" />
      </button>
      <button
        type="button"
        // chrome-icon-btn: an icon + short word, so it presses like every
        // chrome icon (src/styles/states.css section 5, owner 2026-10-02).
        className={`mobile-pdf-dock__center chrome-icon-btn${hubOpen ? ' is-active' : ''}`}
        aria-label="Open pages, search, and bookmarks"
        aria-expanded={openPanel === 'hub'}
        onClick={onToggleHub}
      >
        {/* UX 2026-09-16: one size across all three dock controls; they ran
            21 / 18 / 22. DOCK_GLYPH is that size, 0.57 of the 30px dock
            chip the sizing pass settled on. */}
        <Icon name={hubIcons[hubMode] || 'pages'} size={DOCK_HUB_GLYPH} color="currentColor" />
        <span>{hubLabels[hubMode] || 'Pages'}</span>
        <Icon name="chevronDown" size={12} color="currentColor" />
      </button>
      <button
        type="button"
        className={`mobile-pdf-dock__side${surveyActive ? ' is-active' : ''}`}
        aria-label="Open survey"
        aria-expanded={openPanel === 'survey'}
        onClick={onOpenSurvey}
      >
        <Icon name="survey" size={DOCK_GLYPH} color="currentColor" />
      </button>
    </nav>
  );
}
