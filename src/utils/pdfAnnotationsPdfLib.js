/**
 * PDF Annotation System using pdf-lib Low-Level API
 * Manually creates PDF annotations following PDF 1.7 specification
 * Compatible with Adobe Acrobat and all PDF readers
 */

import { markCreatedAt } from './markupList.js';
import { getSurveyMarkerAuthorId } from '../lib/collab/permissionScope.js';
import { HATCH_LINE_WIDTH, hatchBorder, hatchCloudOutline, hatchColor, hatchPaint, hatchPatternOf, hatchSegments } from './hatchFill.js';
import {
  BlendMode,
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  PDFOptionList,
  PDFRef,
  PDFTextField,
  LineCapStyle,
  StandardFonts,
  appendBezierCurve,
  appendQuadraticCurve,
  concatTransformationMatrix,
  closePath as closePathOperator,
  clipEvenOdd as clipEvenOddOperator,
  endPath as endPathOperator,
  fill as fillOperator,
  degrees,
  drawObject,
  drawSvgPath as buildSvgPathOperators,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rectangle as rectangleOperator,
  rgb,
  scale as scaleOperator,
  setFillingRgbColor,
  setGraphicsState,
  setLineJoin,
  translate as translateOperator,
} from 'pdf-lib';
import { renderPathToSvgAttrs } from './svgPathAttrs.js';
// Unicode text: /Contents (and friends) as UTF-16BE hex when the text needs it,
// plus the standard-14 → per-script → CJK glyph fallback chain the flattener
// draws with, and the colour-emoji rasteriser. See src/utils/pdfUnicodeText.js
// for why all three exist.
import {
  buildTextFontRuns,
  drawTextRun,
  collectDrawnTextSamples,
  embedEmojiRasters,
  embedUnicodeFallbackFonts,
  EMOJI_BASELINE_DROP_EM,
  EMOJI_ADVANCE_EM,
  fontCoversCodePoint,
  pdfTextString,
  segmentGraphemes,
  widthOfTextRunsAtSize,
} from './pdfUnicodeText.js';
import { deepClone } from './deepClone.js';
import { buildMeasureLabel, getMeasureKind, layoutMeasureLabel } from './measure/measureScale.js';
import { measureSegmentCaptions, polylengthTotalPlace } from './measure/segmentCaptions.js';
import { isFeatureOn } from '../featureFlags.js';
import { DIMENSION_CAPTION_BG_PAD_PT, DIMENSION_EXTENSION_PT, isDimensionMeasure } from './measure/dimensionLine.js';
import { dimensionMarkLayout } from './measure/dimensionLayout.js';
import { PDF_MEASURE_INTENT_BY_SUBTYPE, SURVEY_KIND_BY_PDF_SUBTYPE, pdfMeasureEntriesForScale } from './measure/pdfMeasureDict.js';
import { keepTagInSight, normalizePresentationPdf, reflectPdfPagePresentations } from './pdfPagePresentation.js';
import {
  PDF_COUNTER_METADATA_KEY,
  PDF_COUNTER_SUBJECT,
  parsePdfCounterMetadata,
  serializePdfCounterMetadata,
} from './pdfCounterMetadata.js';
import {
  PDF_CALLOUT_METADATA_KEY,
  PDF_CALLOUT_SUBJECT,
  parsePdfCalloutMetadata,
  serializePdfCalloutMetadata,
} from './pdfCalloutMetadata.js';
import { importedCalloutWasEdited } from './calloutImportSignature.js';
import {
  PDF_APP_ANNOTATION_METADATA_KEY,
  PDF_APP_ANNOTATION_SUBJECT,
  PDF_APP_LAYER_STATE_KEY,
  buildPdfAppLayerStateMetadata,
  serializePdfAppLayerStateMetadata,
  serializePdfAppAnnotationMetadata,
  parsePdfAppAnnotationMetadata,
} from './pdfAppAnnotationMetadata.js';
import {
  buildWrittenFingerprint,
  calloutSnapshotHash,
  counterSnapshotHash,
  exportedMarkEntry,
  markSnapshotHash,
  pdfDateString,
  readableMarkSubject,
} from './pdfOutsideEdits.js';
import { markSubjectOf } from './markSubject.js';
import { markKindOf, markKindTitle } from './markKind.js';
import { markNoteOf } from './markNote.js';
import { decodePdfLibText } from './pdfLibValueReaders.js';
import {
  applyFormFieldValuesToPdfDoc,
  collectFormFieldValues,
  drawAsShown,
  fontsForAnswers,
  isFormFieldObject,
} from './pdfFormFieldExport.js';
import { isSurveyMarkerType } from './surveyMarkerType.js';
import { WAITING_MODULE_ID } from '../suite/waitingDevices.js';
import {
  ANNOTATION_VISIBILITY_SCOPE,
  getAnnotationVisibilityScope,
  getSpaceIdForRegionFromSpaces,
} from './annotationVisibilityRules.js';
import {
  commandsToPolygonSet,
  normalizeMultiPolygon,
} from './paperAnnotationGeometry.js';
import { createVariableInk } from './productionPaperInk.js';
import { normalizeOperationalInkPath } from './inkPathNormalization.js';
// KAL-405 — single-tap ink dots. Same detection rule and circle geometry the
// PDF importer uses, so a mark that renders on screen also lands in the file.
import {
  buildInkDotPathCommands,
  degenerateInkTapCenters,
  inkDotCollapseThreshold,
} from './inkTapDot.js';
import { createInkPathAffine } from './inkGeometryTransform.js';
// Callout leader arrowheads export via the SAME shared spec the arrow tool,
// SVG renderer, and canvas painter consume — one home for the head math
// (buildArrowheadRenderSpec in lineRenderHelpers.js). Pure JS, Node-safe.
import { ARROWHEAD_STYLES, DRAWBOARD_HEAD_REACH, LINE_ENDING_SET_DRAWBOARD, arrowheadShapePathD, buildArrowheadRenderSpec, buildCurvedLineBody, calloutLineDashArray, curvedLineLength, insetOpenPolylinePoints, lineEndingBodyInset, pathLength, resolveLineEndingStyles } from './lineRenderHelpers.js';
import { polySplineStep, smoothPolylinePoints, trimPointsByLength } from './polySpline.js';
import { describedDashArray, drawnDashArray, growDash, isDots } from './lineStyleOptions.js';
import { getCounterLabelLayout } from './counterGeometry.js';
import {
  adaptHighlight,
  adaptSquiggly,
  adaptStrikeOut,
  adaptUnderline,
  adaptLink,
  adaptRedact,
  getTextMarkupPageGeometry,
  viewportPointToPdfPoint,
} from './pdfNativeExport/adapters/textMarkup.js';
import { dropUnreachableObjects } from './pdfCutPages.js';
import { bakeNormalAppearance } from './pdfAppearanceBake.js';
import { PENDING_REDACTION_OUTLINE_PDF_RGB } from './pdfRedactionAppearance.js';
import { DRAWN_CENTERED_STROKE_CONTRACT } from './shapeCommitGeometry.js';
import { sanitizeUnappliedRedactionsForExport } from './pdfRedactionSafety.js';
// Linear min/max: a spread over a sampled point list overflows the call stack
// and used to make a big cloud vanish from the export (see arrayExtrema.js).
import { boundsOfPoints as linearBoundsOfPoints } from './arrayExtrema.js';
import {
  buildStickyNoteGlyphSpec,
  getCloudPathBounds,
  isStickyNoteGlyphObject,
  resolveAnnotationCloudSpec,
  stickyNoteOutlineColor,
} from './pdfAnnotationAppearance.js';
// UX 2026-09-09: printed clouds come from the same resolver the screen uses.
import { cloudOutlineBounds, cloudStrokeBandRings, resolveCloudAnnotationGeometry } from './cloudAnnotationGeometry.js';
import {
  insetRectForFill,
  sampleEllipsePoints,
  shouldKnockOutShapeFill,
  strokeBandCapsuleRings,
} from './shapeFillKnockout.js';
import {
  calloutBoxCloudStandIn,
  calloutCloudIntensity,
  colorWithAlpha,
  textboxCloudIntensity,
  textboxCloudStandIn,
} from './textCloudBorder.js';
import { CALLOUT_DESCENDER_RATIO, calculateCalloutConnection } from './calloutGeometry.js';
import { computeLineBboxCenter, getLineEndpoints } from './svgBoundingBox.js';
import { isPdfStampProxy, pngDataUrlToBytes } from './pdfStampProxy.js';
import { jpegDataUrlToBytes } from './insertedImage.js';
import { isLinkMark, linkMarkForPrint } from './linkMarkPaint.js';
import { adaptLinkBox } from './pdfNativeExport/adapters/linkBox.js';
import {
  getSymbol, isSymbolStamp, symbolStampBox, symbolStampStrokeWidth, transformSymbolPath,
} from './symbolLibrary.js';
import { isNoSpaceCluster } from './textWrapMode.js';
import { trueQuadratics } from './pdfTrueQuadratics.js';
import { sizeEveryPage } from './pageWithNoSize.js';
import { quadPageBox, quadTurn, quarterTurn, turnBox, turnPoint } from './textMarkupTurn.js';

// ---------------------------------------------------------------------------
// Linear operator append (2026-09-10).
//
// pdf-lib hands operators to a content stream as `contentStream.push(...ops)`
// - one ARGUMENT per operator - inside BOTH PDFPage#pushOperators and
// PDFPage#drawSvgPath. Past roughly 125,000 arguments V8 throws
// `RangeError: Maximum call stack size exceeded`, so a pen stroke or an
// imported ink path of ~80,000 commands could not be drawn at all: the print
// flattener's per-annotation fence swallowed the throw and the sheet printed
// WITHOUT that stroke while the /Annots export still wrote it - print and
// export disagreeing about what is on the page, silently. (50,000 commands
// drew fine; 80,000 / 120,000 / 200,000 all threw.) Everything below appends
// in fixed-size chunks instead: same operators, same order, same bytes, in
// constant stack space. Sibling of src/utils/arrayExtrema.js, which did the
// same for Math.min / Math.max spreads.
const PDF_OPERATOR_PUSH_CHUNK = 1024;

// A revealed tape's outline in the export (#1654): the page draws 2 px at half strength.
const TAPE_REVEALED_EXPORT_OPACITY = 0.5;
const TAPE_REVEALED_EXPORT_WIDTH = 1.5;

/** `target.push(...items)` without the one-argument-per-item spread. */
const appendAllInto = (target, items) => {
  for (let index = 0; index < items.length; index += 1) target.push(items[index]);
  return target;
};

const pushPdfOperators = (page, operators) => {
  const list = [];
  for (let index = 0; index < operators.length; index += 1) {
    if (operators[index]) list.push(operators[index]);
  }
  for (let index = 0; index < list.length; index += PDF_OPERATOR_PUSH_CHUNK) {
    page.pushOperators(...list.slice(index, index + PDF_OPERATOR_PUSH_CHUNK));
  }
  return list.length;
};

/**
 * pdf-lib's PDFPage#drawSvgPath, operator for operator but for its "Q", which it
 * draws as another curve (pdfTrueQuadratics.js) (same graphics-state
 * embed, same default black border when the caller names neither colour), but
 * the operators reach the content stream through pushPdfOperators - so the
 * path length no longer bounds what can be drawn.
 */
const drawSvgPathLinear = (page, path, options = {}) => {
  const graphicsState = typeof page.maybeEmbedGraphicsState === 'function'
    ? page.maybeEmbedGraphicsState({
      opacity: options.opacity,
      borderOpacity: options.borderOpacity,
      blendMode: options.blendMode,
    })
    : undefined;
  // pdf-lib defaults the border to black only when the caller names NEITHER
  // key (`'color' in options`), so key presence - not value - decides here too.
  const borderColor = (!('color' in options) && !('borderColor' in options))
    ? rgb(0, 0, 0)
    : options.borderColor;
  pushPdfOperators(page, trueQuadratics(buildSvgPathOperators(path, {
    x: options.x ?? page.getX(),
    y: options.y ?? page.getY(),
    scale: options.scale,
    rotate: options.rotate ?? degrees(0),
    color: options.color ?? undefined,
    borderColor: borderColor ?? undefined,
    borderWidth: options.borderWidth ?? 0,
    borderDashArray: options.borderDashArray ?? undefined,
    borderDashPhase: options.borderDashPhase ?? undefined,
    borderLineCap: options.borderLineCap ?? undefined,
    graphicsState,
  })));
};

/** A dash as drawSvgPathLinear, drawRectangle and drawEllipse take it. Dots need a round line end. */
const borderDashProps = (dash, cap) => {
  if (!dash) return {};
  const borderLineCap = isDots(dash) ? LineCapStyle.Round : cap;
  return { borderDashArray: dash, borderDashPhase: 0, ...(borderLineCap === undefined ? {} : { borderLineCap }) };
};

const pdfExportDebug = (...args) => {
  if (typeof window === 'undefined' || window.__PDF_EXPORT_DEBUG !== true) return;
  try { console.debug(...args); } catch { /* ignore debug logging failures */ }
};

const EXPORTABLE_FABRIC_TYPES = new Set([
  'path',
  'rect',
  'circle',
  // 'ellipse' is the imported rotated-ellipse form (Drawboard-style tilt
  // recovered from the /AP matrix at import). Missing from this set until
  // 2026-07-17, so an EDITED imported rotated ellipse was skipped
  // 'unsupported-type' and the exported file silently kept the stale native
  // shape (or lost it once the native dict was removed).
  'ellipse',
  'polygon',
  'polyline',
  'line',
  'textbox',
  'text',
  'i-text',
]);

const emptyExportCounts = () => ({
  totalObjectsConsidered: 0,
  objectsExported: 0,
  objectsSkipped: 0,
  pdfAnnotationsAdded: 0,
  importedNativeCopiesSkipped: 0,
  editedImportedCopiesExported: 0,
  editedImportedNativeCopiesRemoved: 0,
  editedImportedNativeCopiesRemoveMisses: 0,
  deletedImportedNativeCopiesRemoved: 0,
  deletedImportedNativeCopiesRemoveMisses: 0,
  byScope: {},
  byType: {},
  bySource: {},
  byRegion: {},
  bySpace: {},
  bySurvey: {},
  skippedByReason: {},
  skipped: [],
});

const increment = (target, key) => {
  const resolvedKey = key === null || key === undefined || key === '' ? 'none' : String(key);
  target[resolvedKey] = (target[resolvedKey] || 0) + 1;
};

const getObjectExportType = (obj) => {
  if (obj?.data?.type === 'counter') return 'counter';
  if (obj?.exportType) return obj.exportType;
  return obj?.type?.toLowerCase?.() || 'unknown';
};

const getObjectScope = (obj) => getAnnotationVisibilityScope({
  moduleId: obj?.moduleId ?? obj?.spaceId ?? null,
  regionId: obj?.regionId ?? null,
});

const getObjectId = (obj, fallback = null) => (
  obj?.id ||
  obj?.data?.id ||
  obj?.annotationId ||
  obj?.pdfAnnotationId ||
  fallback
);

const isPdfImportedObject = (obj) => Boolean(obj?.isPdfImported || obj?.pdfAnnotationId);

const isEditedPdfImportedObject = (obj) => (
  isPdfImportedObject(obj)
  && (
    obj?.pdfImportedEditState === 'edited'
    || obj?.data?.pdfImportedEditState === 'edited'
  )
);

// Browser print must use the same app-side object the SVG layer paints. Keeping
// an untouched native annotation means print uses its /AP stream while the app
// hides that stream and paints the imported Fabric copy. Those two sources are
// allowed to differ (opacity, inset stroke, colour, and even authored state).
// Only replace types this flattener can draw. Other AP-only imports stay native
// until they have an app renderer and flattener.
const canFlattenImportedObjectForPrint = (obj) => {
  if (!isPdfImportedObject(obj)) return true;
  if (isPdfStampProxy(obj)) return true;
  if (obj?.data?.type === 'text-markup' && Array.isArray(obj?.data?.quads)) return true;
  if (Array.isArray(obj?.objects)) return obj.objects.length > 0;
  return EXPORTABLE_FABRIC_TYPES.has(String(obj?.type || '').toLowerCase());
};

const getPdfAppearanceCompositeId = (obj) => (
  obj?.data?.pdfAppearanceCompositeId
  || obj?.pdfAppearanceCompositeId
  || null
);

const clonePlain = (value) => deepClone(value);

// Print is an image of the app's annotation state, not a second export policy.
// Carry every canvas, survey, space, and region mark. Drawable imported copies
// are also the paint truth even when untouched; their native originals are
// removed only after the app copy flattened successfully.
export function buildPrintableRegularAnnotationPayload({
  annotationsByPage = {},
  callouts = [],
  surveyMarkers = {},
} = {}) {
  const diagnostics = {
    included: {
      fabric: 0,
      callouts: 0,
      counters: 0,
      editedImportedCopies: 0,
      surveyMarkers: 0,
    },
    excluded: {
      fabric: 0,
      callouts: 0,
      counters: 0,
      surveyMarkers: 0,
      importedPdfNativePreserved: 0,
    },
    excludedByScope: {
      survey: 0,
      region: 0,
      space: 0,
      'survey-region': 0,
    },
  };
  const printableAnnotationsByPage = {};
  const surveyMarkerIds = new Set(Object.keys(surveyMarkers || {}).map(String));
  const calloutIds = new Set((Array.isArray(callouts) ? callouts : [])
    .map((callout) => getObjectId(callout))
    .filter(Boolean)
    .map(String));

  // Same composite pre-pass as buildPdfExportAnnotationPlan: editing ONE
  // member of a pdfAppearanceCompositeId group makes the whole group the
  // replacement (the native appearance is a single annot).
  const editedAppearanceCompositeIds = new Set();
  Object.values(annotationsByPage || {}).forEach((pageData) => {
    (Array.isArray(pageData?.objects) ? pageData.objects : []).forEach((obj) => {
      const compositeId = getPdfAppearanceCompositeId(obj);
      if (compositeId && isEditedPdfImportedObject(obj)) {
        editedAppearanceCompositeIds.add(compositeId);
      }
    });
  });
  const isEditedImportedReplacement = (obj) => {
    if (isEditedPdfImportedObject(obj)) return true;
    const compositeId = getPdfAppearanceCompositeId(obj);
    return Boolean(
      isPdfImportedObject(obj)
      && compositeId
      && editedAppearanceCompositeIds.has(compositeId)
    );
  };

  Object.entries(annotationsByPage || {}).forEach(([pageKey, pageData]) => {
    const objects = Array.isArray(pageData?.objects) ? pageData.objects : [];
    const printableObjects = [];

    objects.forEach((obj) => {
      const isCounter = obj?.data?.type === 'counter';
      const objectId = getObjectId(obj);
      const isProjectedCallout = (
        obj?.data?.type === 'callout'
        || obj?.type === 'callout'
        || obj?.exportType === 'callout'
      );
      // Callouts have their own source-of-truth list. The annotation layer may
      // also project one into by-page state for screen interaction; printing
      // both copies draws the leader twice.
      if (isProjectedCallout && objectId != null && calloutIds.has(String(objectId))) return;
      // Survey Markers can also have a canvas rect mirror for screen paint.
      // The marker map is the print source; flattening both would double its
      // opacity and make print darker than the screen.
      if (obj?.annotationId != null && surveyMarkerIds.has(String(obj.annotationId))) return;
      const editedImportedReplacement = isEditedImportedReplacement(obj);
      if (isPdfImportedObject(obj) && !canFlattenImportedObjectForPrint(obj)) {
        diagnostics.excluded.importedPdfNativePreserved += 1;
        return;
      }

      diagnostics.included.fabric += 1;
      if (isCounter) diagnostics.included.counters += 1;
      if (isPdfImportedObject(obj)) diagnostics.included.editedImportedCopies += 1;
      printableObjects.push(clonePlain(obj));
    });

    if (printableObjects.length > 0) {
      printableAnnotationsByPage[pageKey] = {
        ...(pageData || {}),
        objects: printableObjects,
      };
    }
  });

  const printableCallouts = [];
  (Array.isArray(callouts) ? callouts : []).forEach((callout) => {
    diagnostics.included.callouts += 1;
    printableCallouts.push(clonePlain(callout));
  });
  diagnostics.included.surveyMarkers = Object.keys(surveyMarkers || {}).length;

  return {
    annotationsByPage: printableAnnotationsByPage,
    callouts: printableCallouts,
    surveyMarkers: clonePlain(surveyMarkers || {}),
    diagnostics,
  };
}

const applyAppAnnotationMetadataToDict = (annotationDict, options = {}) => {
  if (!annotationDict || !options.appAnnotationMetadataJson) return;
  annotationDict.NM = pdfTextString(options.appAnnotationMetadata?.id || options.name || `survey-app-annotation-${Date.now()}`);
  annotationDict.Subj = pdfTextString(PDF_APP_ANNOTATION_SUBJECT);
  annotationDict[PDF_APP_ANNOTATION_METADATA_KEY] = pdfTextString(options.appAnnotationMetadataJson);
};

// The same for a mark over words or a link box, whose writers make the whole
// dict: who it is in Survey, so it comes back as itself.
const applyAppAnnotationMetadataToRef = (pdfDoc, ref, options = {}) => {
  const dict = ref ? lookupPdfValue(pdfDoc, ref) : null;
  if (!(dict instanceof PDFDict) || !options.appAnnotationMetadataJson) return;
  dict.set(PDFName.of('NM'), pdfTextString(options.appAnnotationMetadata.id));
  dict.set(PDFName.of(PDF_APP_ANNOTATION_METADATA_KEY), pdfTextString(options.appAnnotationMetadataJson));
};

/**
 * 2026-11-14 (pdfOutsideEdits.js): once a Survey mark's dict is final (after
 * the page-frame remap), give other apps what they show and stamp what
 * Survey needs to notice their edits later:
 *   * /Subj a readable kind ("Rectangle", "Arrow"), /T the author when known,
 *     /M and /CreationDate (Acrobat lists marks by these);
 *   * `written` in the metadata blob: /Rect, colours, width, /Contents and
 *     /M as written here, plus `snap`, the hash of the mark in Survey.
 * Returns true when the dict carried Survey's blob.
 */
const stampExportedAppAnnotation = (pdfDoc, ref, { modified = null, created = null, author = null, snap = null, replaced = null } = {}) => {
  const dict = lookupPdfValue(pdfDoc, ref);
  if (!(dict instanceof PDFDict)) return false;
  const metadataKey = PDFName.of(PDF_APP_ANNOTATION_METADATA_KEY);
  let metadata = null;
  try {
    metadata = parsePdfAppAnnotationMetadata(decodePdfLibText(lookupPdfValue(pdfDoc, dict.get(metadataKey))));
  } catch {
    metadata = null;
  }
  if (!metadata) return false;
  const subtype = String(dict.get(PDFName.of('Subtype'))?.toString?.() || '').replace(/^\//, '');
  const borderStyle = lookupPdfValue(pdfDoc, dict.get(PDFName.of('BS')));
  let borderWidth = borderStyle instanceof PDFDict
    ? readPdfNativeNumber(pdfDoc, borderStyle.get(PDFName.of('W')))
    : null;
  if (!Number.isFinite(borderWidth)) {
    const border = readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('Border')));
    borderWidth = Array.isArray(border) && border.length >= 3 ? border[2] : null;
  }
  const borderEffect = lookupPdfValue(pdfDoc, dict.get(PDFName.of('BE')));
  const hasCloudBorder = borderEffect instanceof PDFDict
    && String(borderEffect.get(PDFName.of('S'))?.toString?.() || '') === '/C';

  if (modified) {
    dict.set(PDFName.of('M'), pdfTextString(modified));
    if (dict.get(PDFName.of('CreationDate')) === undefined) {
      dict.set(PDFName.of('CreationDate'), pdfTextString(created || modified));
    }
  }
  if (author && dict.get(PDFName.of('T')) === undefined) {
    dict.set(PDFName.of('T'), pdfTextString(author));
  }
  // A mark's own subject (Nightly 'mark-subject') wins over its kind's name.
  const ownSubject = markSubjectOf({ data: metadata.data });
  dict.set(PDFName.of('Subj'), pdfTextString(ownSubject || replaced?.subject || readableMarkSubject({
    subtype,
    appType: metadata.appType,
    hasCloudBorder,
    markKind: metadata.flags?.markKind,
    // #1653: a tape is saved as pen ink; its subject is Tape, as Properties says.
    tape: metadata.data?.tape === true,
  })));
  // A mark's note (Nightly 'mark-note') is its comment in other apps, when
  // the mark has no words of its own (a text box's words, a measure's
  // reading). Set before the fingerprint, so it never reads as an outside edit.
  // An edited mark from another app keeps the comment and subject it came with.
  const ownNote = markNoteOf({ data: metadata.data }) || replaced?.contents;
  if (ownNote && !String(lookupPdfValue(pdfDoc, dict.get(PDFName.of('Contents')))?.decodeText?.() || '').trim()) {
    dict.set(PDFName.of('Contents'), pdfTextString(ownNote));
  }
  metadata.written = buildWrittenFingerprint({
    rect: readPdfExactNumberArray(pdfDoc, dict.get(PDFName.of('Rect'))),
    color: readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('C'))),
    interiorColor: readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('IC'))),
    opacity: readPdfNativeNumber(pdfDoc, dict.get(PDFName.of('CA'))),
    borderWidth,
    contents: lookupPdfValue(pdfDoc, dict.get(PDFName.of('Contents')))?.decodeText?.() || '',
    modified,
    snap,
  });
  dict.set(metadataKey, pdfTextString(JSON.stringify(metadata)));
  return true;
};

// And for a counter, in its own blob.
const stampExportedCounter = (pdfDoc, ref, { modified = null, snap = null } = {}) => {
  const dict = lookupPdfValue(pdfDoc, ref);
  if (!(dict instanceof PDFDict)) return false;
  const metadataKey = PDFName.of(PDF_COUNTER_METADATA_KEY);
  const metadata = parsePdfCounterMetadata(decodePdfLibText(lookupPdfValue(pdfDoc, dict.get(metadataKey))));
  if (!metadata) return false;
  metadata.written = buildWrittenFingerprint({
    rect: readPdfExactNumberArray(pdfDoc, dict.get(PDFName.of('Rect'))),
    interiorColor: readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('IC'))),
    contents: decodePdfDictText(pdfDoc, dict, 'Contents') || '',
    modified,
    snap,
  });
  dict.set(metadataKey, pdfTextString(JSON.stringify(metadata)));
  return true;
};

// The same for a callout's part, in the callout's own blob. After its /AP and
// the page frame: another app is compared with the numbers the file holds.
const stampExportedCalloutPart = (pdfDoc, ref, { modified = null, snap = null } = {}) => {
  const dict = lookupPdfValue(pdfDoc, ref);
  if (!(dict instanceof PDFDict)) return false;
  const metadataKey = PDFName.of(PDF_CALLOUT_METADATA_KEY);
  const metadata = parsePdfCalloutMetadata(decodePdfLibText(lookupPdfValue(pdfDoc, dict.get(metadataKey))));
  if (!metadata) return false;
  const borderStyle = lookupPdfValue(pdfDoc, dict.get(PDFName.of('BS')));
  const border = readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('Border')));
  metadata.written = buildWrittenFingerprint({
    rect: readPdfExactNumberArray(pdfDoc, dict.get(PDFName.of('Rect'))),
    line: readPdfExactNumberArray(pdfDoc, dict.get(PDFName.of('L'))),
    color: readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('C'))),
    borderWidth: borderStyle instanceof PDFDict
      ? readPdfNativeNumber(pdfDoc, borderStyle.get(PDFName.of('W')))
      : (Array.isArray(border) && border.length >= 3 ? border[2] : null),
    contents: decodePdfDictText(pdfDoc, dict, 'Contents') || '',
    modified,
    snap,
  });
  dict.set(metadataKey, pdfTextString(JSON.stringify(metadata)));
  return true;
};

// The border dash and the opacity of a plain shape, in the dict's own words.
// Its picture already shows them; an app that redraws the mark (Bluebeam and
// Acrobat do, once someone edits it) reads only these.
const PLAIN_PAINT_SUBTYPES = new Set(['Square', 'Circle', 'Polygon', 'PolyLine', 'Line']);
const describePlainPaint = (pdfDoc, ref, obj) => {
  const dict = lookupPdfValue(pdfDoc, ref);
  if (!(dict instanceof PDFDict)) return;
  const subtype = String(dict.get(PDFName.of('Subtype'))?.toString?.() || '').replace(/^\//, '');
  if (!PLAIN_PAINT_SUBTYPES.has(subtype) || dict.get(PDFName.of('BE')) !== undefined) return;
  const dash = describedDashArray(obj);
  if (dash && dict.get(PDFName.of('BS')) === undefined) {
    dict.set(PDFName.of('BS'), pdfDoc.context.obj({
      Type: 'Border', W: Number(obj.strokeWidth) || 1, S: 'D', D: dash,
    }));
  }
  const alpha = paintAlpha(obj?.stroke, obj?.opacity);
  if (alpha > 0 && alpha < 1 && dict.get(PDFName.of('CA')) === undefined) {
    dict.set(PDFName.of('CA'), PDFNumber.of(alpha));
  }
};

// Counters, callout parts and text markups hold no app metadata blob, so
// stampExportedAppAnnotation skips them. Another app still lists a mark by its
// subject and date.
const stampPlainExportedAnnotation = (pdfDoc, ref, { subject, modified, created }) => {
  const dict = lookupPdfValue(pdfDoc, ref);
  if (!(dict instanceof PDFDict)) return;
  const current = lookupPdfValue(pdfDoc, dict.get(PDFName.of('Subj')))?.decodeText?.() || '';
  if (!current || current === PDF_COUNTER_SUBJECT || current === PDF_CALLOUT_SUBJECT) {
    dict.set(PDFName.of('Subj'), pdfTextString(subject));
  }
  if (modified && dict.get(PDFName.of('M')) === undefined) dict.set(PDFName.of('M'), pdfTextString(modified));
  if (dict.get(PDFName.of('CreationDate')) === undefined && (created || modified)) {
    dict.set(PDFName.of('CreationDate'), pdfTextString(created || modified));
  }
};

/**
 * The comment and subject another app gave a mark that Survey has since
 * edited. Survey doesn't show them, so it must not lose them. A note written
 * in Survey is Survey's own to change or clear.
 */
const outsideWordsOf = (pdfDoc, pageNumber, obj) => {
  const pageIndex = Number(pageNumber) - 1;
  const matches = nativeAnnotationMatchesForObject(pdfDoc, pageIndex, obj);
  if (matches.length !== 1) return null;
  const native = lookupPdfValue(pdfDoc, pdfDoc.getPage(pageIndex).node.lookup(PDFName.of('Annots')).get(matches[0]));
  if (!(native instanceof PDFDict)) return null;
  const surveyNote = obj?.data?.type === 'note' || markNoteOf({ data: obj?.data?.appAnnotationMetadata?.data });
  const subject = decodePdfDictText(pdfDoc, native, 'Subj');
  return {
    contents: surveyNote ? null : decodePdfDictText(pdfDoc, native, 'Contents'),
    subject: subject === PDF_APP_ANNOTATION_SUBJECT ? null : subject,
  };
};

const markAuthorName = (obj, fallback = null) => {
  const name = obj?.data?.authorName || obj?.meta?.authorName || obj?.authorName
    || obj?.data?.createdByName || obj?.meta?.createdByName || fallback;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
};

const markCreatedDate = (obj) => {
  const at = markCreatedAt(obj);
  return at ? pdfDateString(at) : null;
};

const applyAppLayerStateMetadataToPdf = (pdfDoc, payload) => {
  const json = serializePdfAppLayerStateMetadata(payload);
  if (!pdfDoc || !json) return false;
  pdfDoc.catalog.set(PDFName.of(PDF_APP_LAYER_STATE_KEY), pdfTextString(json));
  return true;
};

const makeSkipDetail = ({ source, pageNumber, id, type, scope, reason }) => ({
  source,
  pageNumber,
  id: id || null,
  type,
  scope,
  reason,
});

const recordConsidered = (diagnostics, item) => {
  diagnostics.totalObjectsConsidered += 1;
  increment(diagnostics.byScope, item.scope);
  increment(diagnostics.byType, item.type);
  increment(diagnostics.bySource, item.source);
  if (item.regionId) increment(diagnostics.byRegion, item.regionId);
  if (item.spaceId) increment(diagnostics.bySpace, item.spaceId);
  if (item.moduleId || item.spaceId) increment(diagnostics.bySurvey, item.moduleId || item.spaceId);
};

const recordSkip = (diagnostics, item, reason) => {
  diagnostics.objectsSkipped += 1;
  increment(diagnostics.skippedByReason, reason);
  diagnostics.skipped.push(makeSkipDetail({ ...item, reason }));
};

const normalizeSurveyMarkerBounds = (surveyMarker) => {
  const bounds = surveyMarker?.bounds || surveyMarker?.pdfCoordinates || surveyMarker || {};
  const left = Number(bounds.x ?? bounds.left);
  const top = Number(bounds.y ?? bounds.top);
  const width = Number(bounds.width ?? (Number(bounds.right) - Number(bounds.left)));
  const height = Number(bounds.height ?? (Number(bounds.bottom) - Number(bounds.top)));

  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
    return null;
  }
  return { left, top, width, height };
};

const SURVEY_STATUS_LABELS = {
  open: 'Open',
  'in-progress': 'In progress',
  done: 'Done',
  'not-started': 'Not started',
  issue: 'Issue',
  blocked: 'Blocked',
};

/**
 * Human-readable text for a Survey Marker's PDF/XFDF `/Contents` (#1712):
 * marker name, labeled Entity (not a bare ", GC" suffix), Status when set,
 * where it is (#2446) and Note when present.
 */
export function formatSurveyMarkerContents(surveyMarker) {
  const parts = [];
  const name = String(surveyMarker?.name ?? '').trim();
  if (name) parts.push(name);
  const entity = String(surveyMarker?.entityName ?? '').trim();
  if (entity) parts.push(`Entity: ${entity}`);
  const rawStatus = String(surveyMarker?.tracking?.status ?? surveyMarker?.status ?? '').trim().toLowerCase();
  if (rawStatus && rawStatus !== 'open' && rawStatus !== 'not-started') {
    const label = SURVEY_STATUS_LABELS[rawStatus] || rawStatus.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
    parts.push(`Status: ${label}`);
  }
  for (const [field, label] of [['building', 'Building'], ['wing', 'Wing'], ['floor', 'Floor'], ['location', 'Location']]) {
    const place = String(surveyMarker?.[field] ?? '').trim();
    if (place) parts.push(`${label}: ${place}`);
  }
  const rawNote = typeof surveyMarker?.note === 'string'
    ? surveyMarker.note
    : (typeof surveyMarker?.note?.text === 'string'
      ? surveyMarker.note.text
      : (typeof surveyMarker?.notes === 'string' ? surveyMarker.notes : ''));
  const note = rawNote.trim();
  if (note) parts.push(`Note: ${note}`);
  return parts.join(' · ');
}

const surveyMarkerToFabricRect = (surveyMarker, annotationId) => {
  const bounds = normalizeSurveyMarkerBounds(surveyMarker);
  if (!bounds) return null;
  return {
    type: 'rect',
    exportType: 'survey-marker',
    annotationId,
    left: bounds.left,
    top: bounds.top,
    width: bounds.width,
    height: bounds.height,
    // Same paint as the screen: dashed blue outline until an entity is
    // assigned (needsEntity), the marker's colour after.
    fill: surveyMarker?.needsEntity ? 'transparent' : (surveyMarker?.color || 'rgba(255,235,59,0.25)'),
    stroke: surveyMarker?.needsEntity ? '#4A90E2' : 'transparent',
    strokeWidth: surveyMarker?.needsEntity ? 2 : 0,
    strokeDashArray: surveyMarker?.needsEntity ? [5, 5] : undefined,
    globalCompositeOperation: 'multiply',
    opacity: surveyMarker?.opacity ?? 1,
    moduleId: surveyMarker?.moduleId ?? surveyMarker?.spaceId ?? null,
    spaceId: surveyMarker?.spaceId ?? null,
    regionId: surveyMarker?.regionId ?? null,
    // Who placed it, for the PDF's Author (/T).
    authorId: getSurveyMarkerAuthorId(surveyMarker),
    // What a PDF viewer's comment list and XFDF show for it (#1712).
    markerLabel: formatSurveyMarkerContents(surveyMarker),
  };
};

const calloutToExportObject = (callout, pageSize) => {
  if (!callout || !pageSize) return null;
  const width = Number(pageSize.width) || 0;
  const height = Number(pageSize.height) || 0;
  if (width <= 0 || height <= 0) return null;

  const textBoxPosition = callout.textBoxPosition || callout.textBox || {};
  return {
    type: 'callout',
    exportType: 'callout',
    id: callout.id || callout.annotationId || null,
    pageNumber: callout.pageNumber,
    moduleId: callout.moduleId ?? callout.spaceId ?? null,
    spaceId: callout.spaceId ?? null,
    regionId: callout.regionId ?? null,
    isPdfImported: callout.isPdfImported === true,
    pdfAnnotationId: callout.pdfAnnotationId || null,
    pdfAnnotationType: callout.pdfAnnotationType || null,
    pdfNativeAnnotationIdentity: callout.pdfNativeAnnotationIdentity || null,
    ...(importedCalloutWasEdited(callout) ? { pdfImportedEditState: 'edited' } : {}),
    arrowTip: {
      x: Number(callout.arrowTip?.x ?? 0) * width,
      y: Number(callout.arrowTip?.y ?? 0) * height,
    },
    knee: {
      x: Number(callout.knee?.x ?? callout.arrowTip?.x ?? 0) * width,
      y: Number(callout.knee?.y ?? callout.arrowTip?.y ?? 0) * height,
    },
    textBox: {
      left: Number(textBoxPosition.x ?? 0) * width,
      top: Number(textBoxPosition.y ?? 0) * height,
      width: Math.max(18, Number(callout.textBoxWidth ?? callout.textBox?.width ?? 0.1) * width),
      height: Math.max(18, Number(callout.textBoxHeight ?? callout.textBox?.height ?? 0.05) * height),
    },
    originalCallout: callout,
    text: callout.text || '',
    style: callout.style || {},
  };
};

// UX 2026-07-17 (legacy arrow export): old saved documents store arrows as
// fabric GROUPS (a line child + optional triangle 'arrowHead' child — the
// exact shape renderArrow in svgAnnotationRenderers.jsx draws on screen and
// drawFlattenedObject already recurses for print). 'group' is not in
// EXPORTABLE_FABRIC_TYPES, so these arrows rendered on screen and printed but
// were silently DROPPED from PDF export as 'unsupported-type'. Map that one
// legacy shape onto the modern arrow form (type 'line' + ClosedArrow ending)
// so it rides the existing Line writer. Deliberately narrow: requires a line
// child with finite endpoints, so arbitrary groups (and callout/counter
// composites, which never reach here as bare groups) stay unexported.
const legacyArrowGroupToLine = (obj) => {
  if (String(obj?.type || '').toLowerCase() !== 'group') return null;
  if (obj?.data?.type === 'counter') return null;
  const children = Array.isArray(obj.objects) ? obj.objects : [];
  // fabric 7 toObject() capitalizes child types ('Line', 'Triangle') while
  // legacy fabric-5 saves store lowercase — compare lowercased (CLAUDE.md
  // 2026-07-08 gotcha), mirroring renderArrow's childType helper.
  const childType = (child) => String(child?.type || '').toLowerCase();
  const lineChild = children.find((child) => (
    child
    && childType(child) === 'line'
    && [child.x1, child.y1, child.x2, child.y2].every((value) => Number.isFinite(Number(value)))
  ));
  if (!lineChild) return null;
  const hasArrowHead = children.some((child) => (
    child && (child.name === 'arrowHead' || childType(child) === 'triangle')
  ));
  const left = Number(obj.left) || 0;
  const top = Number(obj.top) || 0;
  const { objects: _children, ...rest } = obj;
  return {
    ...rest,
    type: 'line',
    // The endpoints below are ABSOLUTE page coordinates, so the frame fields
    // must not add a centre on top of them (resolveLineWorldGeometry reads
    // left/top/width/height the way the renderer does, 2026-09-10).
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    x1: left + Number(lineChild.x1),
    y1: top + Number(lineChild.y1),
    x2: left + Number(lineChild.x2),
    y2: top + Number(lineChild.y2),
    stroke: obj.stroke || lineChild.stroke || '#000000',
    strokeWidth: obj.strokeWidth || lineChild.strokeWidth || 2,
    // Legacy arrow groups: picked styles live in data and are resolved by
    // resolveLineEndingStyles; a head child with no recorded style is the old
    // default solid triangle.
    ...(obj?.data?.arrowheadStyle || obj?.data?.startArrowheadStyle
      ? {}
      : (hasArrowHead ? { lineEnding2: 'ClosedArrow' } : {})),
  };
};

export function buildPdfExportAnnotationPlan({
  annotationsByPage = {},
  callouts = [],
  surveyMarkers = {},
  pageSizes = {},
  spaces = [],
  // UX (owner ruling 2026-09-02): "Export annotated PDF" matches what the user
  // is looking at — regular markup as before PLUS the Survey Markers of the
  // module currently open in the template; other modules' markers stay out.
  activeModuleId = null,
} = {}) {
  const diagnostics = emptyExportCounts();
  const items = [];
  const editedAppearanceCompositeIds = new Set();
  Object.values(annotationsByPage || {}).forEach((pageData) => {
    (Array.isArray(pageData?.objects) ? pageData.objects : []).forEach((obj) => {
      const compositeId = getPdfAppearanceCompositeId(obj);
      if (compositeId && isEditedPdfImportedObject(obj)) {
        editedAppearanceCompositeIds.add(compositeId);
      }
    });
  });

  const consider = (item, obj) => {
    recordConsidered(diagnostics, item);
    // KAL-441: a value typed into the PDF's OWN form field is not an app
    // annotation — it is written straight into the document's AcroForm by
    // applyFormFieldValuesToPdfDoc, so it must not also be drawn as a shape.
    if (isFormFieldObject(obj)) {
      recordSkip(diagnostics, item, 'form-field-value-written-to-acroform');
      return;
    }
    const appearanceCompositeId = getPdfAppearanceCompositeId(obj);
    const editedImportedReplacement = (
      isEditedPdfImportedObject(obj)
      || (
        isPdfImportedObject(obj)
        && appearanceCompositeId
        && editedAppearanceCompositeIds.has(appearanceCompositeId)
      )
    );

    if (!pageSizes[String(item.pageNumber)] && !pageSizes[item.pageNumber]) {
      recordSkip(diagnostics, item, 'missing-page-size');
      return;
    }

    const isActiveModuleSurveyMarker = (
      item.source === 'survey-marker'
      && activeModuleId != null
      // A device that waits for a Category shows in every module (KAL-1005).
      && (activeModuleId === '*' || [activeModuleId, WAITING_MODULE_ID].includes(item.moduleId ?? null))
    );
    if (item.source === 'survey-marker' && !isActiveModuleSurveyMarker) {
      recordSkip(diagnostics, item, 'survey-marker-export-excluded');
      return;
    }

    // #2313: a mark or callout drawn in Survey mode (scope survey, no region)
    // goes out with its module's Survey Markers, as the contract below says.
    const isActiveModuleDrawnMark = (
      item.source !== 'survey-marker'
      && item.scope === ANNOTATION_VISIBILITY_SCOPE.SURVEY
      && activeModuleId != null
      && (activeModuleId === '*' || (item.moduleId ?? null) === activeModuleId)
    );
    if (item.scope !== ANNOTATION_VISIBILITY_SCOPE.CANVAS && !isActiveModuleSurveyMarker && !isActiveModuleDrawnMark) {
      recordSkip(diagnostics, item, 'scoped-annotation-export-excluded');
      return;
    }

    if (isPdfImportedObject(obj) && !editedImportedReplacement) {
      diagnostics.importedNativeCopiesSkipped += 1;
      recordSkip(diagnostics, item, 'imported-pdf-native-preserved');
      return;
    }

    if (editedImportedReplacement) {
      diagnostics.editedImportedCopiesExported += 1;
    }

    if (item.source === 'fabric' && obj?.annotationId) {
      recordSkip(diagnostics, item, 'legacy-survey-marker-rendered-from-marker-state');
      return;
    }

    const isTextMarkupGroup = item.fabricType === 'group' && obj?.data?.type === 'text-markup';
    // w52: an edited imported stamp proxy is written as a /Stamp drawn by the
    // print flattener (createStampAnnotation) - print already drew it.
    const isStampProxy = isPdfStampProxy(obj);
    if (!EXPORTABLE_FABRIC_TYPES.has(item.fabricType) && !isTextMarkupGroup && !isStampProxy && item.type !== 'callout' && !isSurveyMarkerType(item.type)) {
      recordSkip(diagnostics, item, 'unsupported-type');
      return;
    }

    diagnostics.objectsExported += 1;
    items.push({
      ...item,
      object: obj,
      editedImportedReplacement,
      appearanceCompositeId,
    });
  };

  // w52 (2026-09-28): one stacking order per page. A callout is written into
  // /Annots at the slot of its projected group in the page's objects (PDF
  // viewers paint /Annots in array order, later on top), so the exported file
  // stacks callouts among the other marks exactly like the screen. Callouts
  // with no projected slot are written after, as before.
  const considerCallout = (callout, index) => {
    const pageNumber = Number(callout?.pageNumber || 1);
    const pageSize = pageSizes[String(pageNumber)] || pageSizes[pageNumber];
    const obj = calloutToExportObject(callout, pageSize);
    const scope = getObjectScope(callout);
    const regionId = callout?.regionId ?? null;
    const derivedSpaceId = regionId ? getSpaceIdForRegionFromSpaces(regionId, spaces) : null;
    const item = {
      source: 'callout',
      pageNumber,
      id: getObjectId(callout, `callout-${index}`),
      type: 'callout',
      fabricType: 'callout',
      scope,
      moduleId: callout?.moduleId ?? callout?.spaceId ?? null,
      regionId,
      spaceId: callout?.spaceId ?? derivedSpaceId ?? null,
    };
    if (!obj) {
      recordConsidered(diagnostics, item);
      recordSkip(diagnostics, item, 'invalid-callout-geometry');
      return;
    }
    consider(item, obj);
  };
  const calloutList = Array.isArray(callouts) ? callouts : [];
  const calloutSlots = new Map(); // `${page}:${id}` -> index in calloutList
  calloutList.forEach((callout, index) => {
    const id = callout?.id;
    if (id == null) return;
    const slotKey = `${Number(callout?.pageNumber || 1)}:${String(id)}`;
    if (!calloutSlots.has(slotKey)) calloutSlots.set(slotKey, index);
  });
  const exportedCallouts = new Set();

  Object.entries(annotationsByPage || {}).forEach(([pageKey, pageData]) => {
    const pageNumber = Number.parseInt(pageKey, 10);
    const objects = Array.isArray(pageData?.objects) ? pageData.objects : [];
    objects.forEach((rawObj, index) => {
      if (rawObj?.data?.type === 'callout' && rawObj?.data?.id != null) {
        const calloutIndex = calloutSlots.get(`${pageNumber}:${String(rawObj.data.id)}`);
        if (calloutIndex != null && !exportedCallouts.has(calloutIndex)) {
          exportedCallouts.add(calloutIndex);
          considerCallout(calloutList[calloutIndex], calloutIndex);
          return;
        }
      }
      // UX 2026-07-17: legacy arrow groups export as their modern line form;
      // every other object passes through untouched (see legacyArrowGroupToLine).
      const obj = legacyArrowGroupToLine(rawObj) || rawObj;
      const scope = getObjectScope(obj);
      const regionId = obj?.regionId ?? null;
      const derivedSpaceId = regionId ? getSpaceIdForRegionFromSpaces(regionId, spaces) : null;
      const type = getObjectExportType(obj);
      consider({
        source: 'fabric',
        pageNumber,
        id: getObjectId(obj, `fabric-${pageNumber}-${index}`),
        type,
        fabricType: obj?.type?.toLowerCase?.() || 'unknown',
        scope,
        moduleId: obj?.moduleId ?? obj?.spaceId ?? null,
        regionId,
        spaceId: obj?.spaceId ?? derivedSpaceId ?? null,
      }, obj);
    });
  });

  Object.entries(surveyMarkers || {}).forEach(([annotationId, surveyMarker]) => {
    const pageNumber = Number(surveyMarker?.pageNumber || 1);
    const obj = surveyMarkerToFabricRect(surveyMarker, annotationId);
    const scope = getObjectScope(obj || surveyMarker);
    const regionId = surveyMarker?.regionId ?? null;
    const derivedSpaceId = regionId ? getSpaceIdForRegionFromSpaces(regionId, spaces) : null;
    const item = {
      source: 'survey-marker',
      pageNumber,
      id: annotationId,
      type: 'survey-marker',
      fabricType: 'rect',
      scope,
      moduleId: surveyMarker?.moduleId ?? surveyMarker?.spaceId ?? null,
      regionId,
      spaceId: surveyMarker?.spaceId ?? derivedSpaceId ?? null,
    };
    if (!obj) {
      recordConsidered(diagnostics, item);
      recordSkip(diagnostics, item, 'invalid-highlight-bounds');
      return;
    }
    consider(item, obj);
  });

  calloutList.forEach((callout, index) => {
    if (exportedCallouts.has(index)) return;
    considerCallout(callout, index);
  });

  return {
    contract: {
      version: 1,
      defaultScope: 'regular-viewer-annotations-only',
      includedScopes: activeModuleId != null
        ? [ANNOTATION_VISIBILITY_SCOPE.CANVAS, ANNOTATION_VISIBILITY_SCOPE.SURVEY]
        : [ANNOTATION_VISIBILITY_SCOPE.CANVAS],
      excludedScopes: [
        ...(activeModuleId != null ? [] : [ANNOTATION_VISIBILITY_SCOPE.SURVEY]),
        ANNOTATION_VISIBILITY_SCOPE.REGION,
        ANNOTATION_VISIBILITY_SCOPE.SURVEY_REGION,
      ],
      activeModuleId,
      importedPdfNativeHandling: 'preserve-unedited-native-annots-skip-unedited-imported-copies-export-edited-imported-copies',
      visibilityHandling: activeModuleId != null
        ? 'export-regular-viewer-annotations-plus-active-module-survey-markers'
        : 'export-regular-viewer-annotations-only-exclude-survey-spaces-regions',
    },
    items,
    diagnostics,
  };
}

/**
 * Convert hex color to RGB object for pdf-lib
 */
const hexToRGB = (hex) => {
  if (typeof hex === 'string') {
    const rgba = hex.match(/rgba?\(\s*([+-]?\d*\.?\d+)\s*,\s*([+-]?\d*\.?\d+)\s*,\s*([+-]?\d*\.?\d+)/i);
    if (rgba) {
      return rgb(
        Math.max(0, Math.min(255, Number(rgba[1]))) / 255,
        Math.max(0, Math.min(255, Number(rgba[2]))) / 255,
        Math.max(0, Math.min(255, Number(rgba[3]))) / 255
      );
    }
  }
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (result) {
    return rgb(
      parseInt(result[1], 16) / 255,
      parseInt(result[2], 16) / 255,
      parseInt(result[3], 16) / 255
    );
  }
  return rgb(0, 0, 0);
};

const pdfNumberText = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '0';
  if (numeric === 0) return '0';
  const shortest = String(numeric);
  if (!/[eE]/.test(shortest)) return shortest;

  // PDF content streams do not formally accept exponent notation. Expand
  // JavaScript's shortest round-trippable representation into plain decimal
  // instead of rounding tiny/huge authored coordinates to fixed places.
  const [coefficient, exponentText] = shortest.toLowerCase().split('e');
  const exponent = Number(exponentText);
  const negative = coefficient.startsWith('-');
  const unsigned = negative ? coefficient.slice(1) : coefficient;
  const dot = unsigned.indexOf('.');
  const digits = unsigned.replace('.', '');
  const decimalIndex = (dot >= 0 ? dot : unsigned.length) + exponent;
  let expanded;
  if (decimalIndex <= 0) {
    expanded = `0.${'0'.repeat(-decimalIndex)}${digits}`;
  } else if (decimalIndex >= digits.length) {
    expanded = `${digits}${'0'.repeat(decimalIndex - digits.length)}`;
  } else {
    expanded = `${digits.slice(0, decimalIndex)}.${digits.slice(decimalIndex)}`;
  }
  return negative ? `-${expanded}` : expanded;
};

const paintAlpha = (paint, opacity = 1) => {
  const rgba = typeof paint === 'string'
    ? paint.match(/rgba\(\s*[+-]?\d*\.?\d+\s*,\s*[+-]?\d*\.?\d+\s*,\s*[+-]?\d*\.?\d+\s*,\s*([+-]?\d*\.?\d+)\s*\)/i)
    : null;
  const paintOpacity = rgba ? Number(rgba[1]) : 1;
  const objectOpacity = Number.isFinite(Number(opacity)) ? Number(opacity) : 1;
  return Math.max(0, Math.min(1, paintOpacity * objectOpacity));
};

// The /IC fill colour of a shape, or null for no fill. hexToRGB drops alpha,
// so a see-through fill ('rgba(255,255,255,0)', 'none', fillOpacity 0) used to
// export as /IC white, and Acrobat or Bluebeam drew white boxes over the
// drawing (deep test 2026-11-10; the XFDF interior-color comes from /IC too).
const visibleFillRGB = (fabricObj) => {
  const fill = fabricObj?.fill;
  if (!fill || typeof fill !== 'string') return null;
  if (fill === 'transparent' || fill === 'none') return null;
  if (paintAlpha(fill, 1) <= 0) return null;
  if (fabricObj.fillOpacity != null && Number(fabricObj.fillOpacity) <= 0) return null;
  return hexToRGB(fill);
};

const isFilledPaperInk = (fabricObj) => Boolean(
  fabricObj?.paperInkGeometry
  || fabricObj?.paperEraserGeometry
  || (
    Array.isArray(fabricObj?.polygons)
    && fabricObj.polygons.length > 0
    && fabricObj.fill
    && fabricObj.fill !== 'none'
    && fabricObj.fill !== 'transparent'
    && Number(fabricObj.strokeWidth || 0) === 0
  )
);

const paperInkPolygons = (fabricObj) => {
  const persisted = normalizeMultiPolygon(fabricObj?.polygons);
  if (persisted.length) return persisted;
  return commandsToPolygonSet(normalizeOperationalInkPath(fabricObj?.path), { fill: true });
};

const finiteNumber = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const pathCoordinateBounds = (path, polygons = [], centerline = []) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const include = (x, y) => {
    const numericX = Number(x);
    const numericY = Number(y);
    if (!Number.isFinite(numericX) || !Number.isFinite(numericY)) return;
    minX = Math.min(minX, numericX);
    minY = Math.min(minY, numericY);
    maxX = Math.max(maxX, numericX);
    maxY = Math.max(maxY, numericY);
  };
  for (const command of normalizeOperationalInkPath(path)) {
    for (let index = 1; index + 1 < command.length; index += 2) {
      include(command[index], command[index + 1]);
    }
  }
  if (!Number.isFinite(minX)) {
    for (const polygon of normalizeMultiPolygon(polygons)) {
      for (const ring of polygon) {
        for (const point of ring) include(point?.[0], point?.[1]);
      }
    }
  }
  if (!Number.isFinite(minX)) {
    for (const point of centerline || []) include(point?.x, point?.y);
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
};

// Match SVGAnnotationLayer's path transform exactly:
// translate(left/top) → rotate around the scaled path-bounds center →
// scale → translate(-pathOffset). PDF writers bake this transform once into
// page-space coordinates because /InkList has no equivalent Fabric transform.
// A measurement keeps its reading in the exported file: /Contents carries the
// label the page shows ("20' 0\"", "12.5 ft²"), so other PDF apps list it
// (R3-M B4: the values were lost on export).
function measureContentsOf(fabricObj) {
  try {
    if (!getMeasureKind(fabricObj)) return '';
    const label = buildMeasureLabel(fabricObj, fabricObj?.data?.measure?.scale || null);
    // The caption as the page shows it (label and picked readings, one per
    // line); with every line switched off, the plain reading still exports.
    return String(label?.text || label?.reading || '');
  } catch {
    return '';
  }
}

// A length / polylength / area measurement also writes the native PDF
// measurement entries (/IT ...Dimension + /Measure with the sheet scale), so
// Drawboard, Bluebeam and Acrobat read it as a measurement rather than a plain
// line (KAL-539). Kinds with no native match (perimeter, wall area, volume)
// keep only their /Contents reading.
function nativeMeasureEntriesOf(fabricObj, subtype) {
  try {
    const kind = getMeasureKind(fabricObj);
    if (!kind || SURVEY_KIND_BY_PDF_SUBTYPE[subtype] !== kind) return {};
    const measure = pdfMeasureEntriesForScale(fabricObj?.data?.measure?.scale, pdfTextString);
    return measure ? { IT: PDF_MEASURE_INTENT_BY_SUBTYPE[subtype], Measure: measure } : {};
  } catch {
    return {};
  }
}

export const createInkPageTransform = (fabricObj, path, polygons = [], centerline = []) => {
  const affine = createInkPathAffine(fabricObj, path, { polygons, centerline });
  const point = (x, y) => {
    const transformed = affine.point(finiteNumber(x), finiteNumber(y));
    return [transformed.x, transformed.y];
  };
  return {
    ...affine,
    point,
  };
};

export const transformInkPath = (path, transform) => (
  normalizeOperationalInkPath(path).map((command) => {
  if (!Array.isArray(command) || command.length === 0) return command;
  const transformed = [command[0]];
  for (let index = 1; index + 1 < command.length; index += 2) {
    transformed.push(...transform.point(command[index], command[index + 1]));
  }
  return transformed;
  })
);

const transformInkPolygons = (polygons, transform) => (
  normalizeMultiPolygon(polygons).map((polygon) => polygon.map((ring) => (
    ring.map(([x, y]) => transform.point(x, y))
  )))
);

const multiplyInkMatrices = (left, right) => {
  const [a1, b1, c1, d1, e1, f1] = left;
  const [a2, b2, c2, d2, e2, f2] = right;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
};

const unionInkBounds = (left, right) => {
  if (!left) return right;
  if (!right) return left;
  return {
    minX: Math.min(left.minX, right.minX),
    minY: Math.min(left.minY, right.minY),
    maxX: Math.max(left.maxX, right.maxX),
    maxY: Math.max(left.maxY, right.maxY),
  };
};

const operationalCurveMetrics = (path) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let current = null;
  let subpathStart = null;
  let subpathFirstTangent = null;
  let previousEndTangent = null;
  let subpathSegments = 0;
  const joins = [];
  const endpoints = [];

  const include = (point) => {
    if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return;
    minX = Math.min(minX, point[0]);
    minY = Math.min(minY, point[1]);
    maxX = Math.max(maxX, point[0]);
    maxY = Math.max(maxY, point[1]);
  };
  const hasCorner = (incoming, outgoing) => {
    if (!incoming || !outgoing) return false;
    const normalized = (vector) => {
      const scale = Math.max(Math.abs(vector[0]), Math.abs(vector[1]));
      if (scale === 0) return null;
      const x = vector[0] / scale;
      const y = vector[1] / scale;
      const length = Math.hypot(x, y);
      return length > 0 && Number.isFinite(length)
        ? [x / length, y / length]
        : null;
    };
    const incomingUnit = normalized(incoming);
    const outgoingUnit = normalized(outgoing);
    if (!incomingUnit || !outgoingUnit) return true;
    const cross = incomingUnit[0] * outgoingUnit[1]
      - incomingUnit[1] * outgoingUnit[0];
    const dot = incomingUnit[0] * outgoingUnit[0]
      + incomingUnit[1] * outgoingUnit[1];
    return (
      Math.abs(cross) > Number.EPSILON * 128
      || dot <= 0
    );
  };
  const finishOpenSubpath = () => {
    if (subpathSegments > 0 && subpathStart && current) {
      endpoints.push(subpathStart, current);
    }
  };
  const beginSegment = (startTangent) => {
    if (subpathSegments > 0 && hasCorner(previousEndTangent, startTangent)) {
      joins.push(current);
    }
    if (subpathSegments === 0) subpathFirstTangent = startTangent;
    subpathSegments += 1;
  };
  const nonzeroTangent = (...candidates) => (
    candidates.find((candidate) => (
      Array.isArray(candidate)
      && Math.hypot(candidate[0], candidate[1]) > 0
    )) || [0, 0]
  );
  const directionBetween = (from, to) => {
    const direct = [to[0] - from[0], to[1] - from[1]];
    if (direct.every(Number.isFinite)) return direct;
    const scale = Math.max(
      Math.abs(from[0]),
      Math.abs(from[1]),
      Math.abs(to[0]),
      Math.abs(to[1]),
      Number.MIN_VALUE,
    );
    return [
      to[0] / scale - from[0] / scale,
      to[1] / scale - from[1] / scale,
    ];
  };
  const lerpNumber = (from, to, t) => {
    const direct = (1 - t) * from + t * to;
    if (Number.isFinite(direct)) return direct;
    const scale = Math.max(Math.abs(from), Math.abs(to), Number.MIN_VALUE);
    return ((1 - t) * (from / scale) + t * (to / scale)) * scale;
  };
  const lerpPoint = (from, to, t) => [
    lerpNumber(from[0], to[0], t),
    lerpNumber(from[1], to[1], t),
  ];
  const quadraticPoint = (p0, p1, p2, t) => (
    lerpPoint(lerpPoint(p0, p1, t), lerpPoint(p1, p2, t), t)
  );
  const cubicPoint = (p0, p1, p2, p3, t) => {
    const p01 = lerpPoint(p0, p1, t);
    const p12 = lerpPoint(p1, p2, t);
    const p23 = lerpPoint(p2, p3, t);
    return lerpPoint(lerpPoint(p01, p12, t), lerpPoint(p12, p23, t), t);
  };
  const includeQuadraticAxis = (p0, p1, p2, axis) => {
    const scale = Math.max(
      Math.abs(p0[axis]),
      Math.abs(p1[axis]),
      Math.abs(p2[axis]),
      Number.MIN_VALUE,
    );
    const v0 = p0[axis] / scale;
    const v1 = p1[axis] / scale;
    const v2 = p2[axis] / scale;
    const d0 = v1 - v0;
    const d1 = v2 - v1;
    const denominator = d1 - d0;
    if (denominator === 0) return;
    const t = -d0 / denominator;
    if (t <= 0 || t >= 1) return;
    include(quadraticPoint(p0, p1, p2, t));
  };
  const derivativeRoots = (a, b, c) => {
    const scale = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Number.MIN_VALUE);
    const aa = a / scale;
    const bb = b / scale;
    const cc = c / scale;
    if (Math.abs(aa) <= Number.EPSILON * 64) {
      return Math.abs(bb) <= Number.EPSILON * 64 ? [] : [-cc / bb];
    }
    const discriminant = bb * bb - 4 * aa * cc;
    if (discriminant < 0) return [];
    const root = Math.sqrt(Math.max(0, discriminant));
    return [(-bb + root) / (2 * aa), (-bb - root) / (2 * aa)];
  };
  const includeCubicAxis = (p0, p1, p2, p3, axis) => {
    const scale = Math.max(
      Math.abs(p0[axis]),
      Math.abs(p1[axis]),
      Math.abs(p2[axis]),
      Math.abs(p3[axis]),
      Number.MIN_VALUE,
    );
    const v0 = p0[axis] / scale;
    const v1 = p1[axis] / scale;
    const v2 = p2[axis] / scale;
    const v3 = p3[axis] / scale;
    const d0 = v1 - v0;
    const d1 = v2 - v1;
    const d2 = v3 - v2;
    for (const t of derivativeRoots(
      d0 - 2 * d1 + d2,
      2 * (d1 - d0),
      d0,
    )) {
      if (t <= 0 || t >= 1 || !Number.isFinite(t)) continue;
      include(cubicPoint(p0, p1, p2, p3, t));
    }
  };

  for (const command of path || []) {
    const op = String(command?.[0] || '').toUpperCase();
    if (op === 'M') {
      finishOpenSubpath();
      current = [finiteNumber(command[1]), finiteNumber(command[2])];
      subpathStart = current;
      subpathFirstTangent = null;
      previousEndTangent = null;
      subpathSegments = 0;
      include(current);
    } else if (op === 'L' && current) {
      const end = [finiteNumber(command[1]), finiteNumber(command[2])];
      const tangent = directionBetween(current, end);
      beginSegment(tangent);
      include(end);
      previousEndTangent = tangent;
      current = end;
    } else if (op === 'Q' && current) {
      const control = [finiteNumber(command[1]), finiteNumber(command[2])];
      const end = [finiteNumber(command[3]), finiteNumber(command[4])];
      const chord = directionBetween(current, end);
      const startTangent = nonzeroTangent(
        directionBetween(current, control),
        chord,
      );
      const endTangent = nonzeroTangent(
        directionBetween(control, end),
        chord,
      );
      beginSegment(startTangent);
      includeQuadraticAxis(current, control, end, 0);
      includeQuadraticAxis(current, control, end, 1);
      include(end);
      previousEndTangent = endTangent;
      current = end;
    } else if (op === 'C' && current) {
      const control1 = [finiteNumber(command[1]), finiteNumber(command[2])];
      const control2 = [finiteNumber(command[3]), finiteNumber(command[4])];
      const end = [finiteNumber(command[5]), finiteNumber(command[6])];
      const chord = directionBetween(current, end);
      const startTangent = nonzeroTangent(
        directionBetween(current, control1),
        directionBetween(current, control2),
        chord,
      );
      const endTangent = nonzeroTangent(
        directionBetween(control2, end),
        directionBetween(control1, end),
        chord,
      );
      beginSegment(startTangent);
      includeCubicAxis(current, control1, control2, end, 0);
      includeCubicAxis(current, control1, control2, end, 1);
      include(end);
      previousEndTangent = endTangent;
      current = end;
    } else if (op === 'Z' && current && subpathStart) {
      const tangent = directionBetween(current, subpathStart);
      if (Math.hypot(tangent[0], tangent[1]) > 0) {
        beginSegment(tangent);
        previousEndTangent = tangent;
        current = subpathStart;
      }
      if (hasCorner(previousEndTangent, subpathFirstTangent)) joins.push(subpathStart);
      subpathSegments = 0;
      previousEndTangent = null;
      subpathFirstTangent = null;
    }
  }
  finishOpenSubpath();
  return Number.isFinite(minX)
    ? {
        bounds: { minX, minY, maxX, maxY },
        joins,
        endpoints,
      }
    : null;
};

const transformedPaperSourceBounds = (source, matrix) => {
  if (
    !source
    || !Array.isArray(matrix)
    || matrix.length !== 6
    || !matrix.every(Number.isFinite)
  ) return null;
  const operationalPath = (
    Array.isArray(source.operationalPath) && source.operationalPath.length > 0
      ? source.operationalPath
      : normalizeOperationalInkPath(source.path)
  );
  if (!operationalPath.length) return null;
  const [a, b, c, d, e, f] = matrix;
  const pagePath = operationalPath.map((command) => {
    if (!Array.isArray(command) || command.length < 2) return command;
    const next = [command[0]];
    for (let index = 1; index + 1 < command.length; index += 2) {
      const x = finiteNumber(command[index]);
      const y = finiteNumber(command[index + 1]);
      next.push(
        a * x + c * y + e,
        b * x + d * y + f,
      );
    }
    return next;
  });
  const metrics = operationalCurveMetrics(pagePath);
  if (!metrics) return null;
  const controlBounds = pathCoordinateBounds(pagePath);
  const roundOutward = (value, { padX = 0, padY = 0 } = {}) => {
    let { minX, minY, maxX, maxY } = value;
    const xScale = Math.max(
      Math.abs(minX),
      Math.abs(maxX),
      Number.MIN_VALUE,
    );
    const yScale = Math.max(
      Math.abs(minY),
      Math.abs(maxY),
      Number.MIN_VALUE,
    );
    const minNormal = 2 ** -1022;
    if (controlBounds && xScale < minNormal) {
      minX = Math.min(minX, controlBounds.minX - padX);
      maxX = Math.max(maxX, controlBounds.maxX + padX);
    }
    if (controlBounds && yScale < minNormal) {
      minY = Math.min(minY, controlBounds.minY - padY);
      maxY = Math.max(maxY, controlBounds.maxY + padY);
    }
    const guardedXScale = Math.max(Math.abs(minX), Math.abs(maxX), Number.MIN_VALUE);
    const guardedYScale = Math.max(Math.abs(minY), Math.abs(maxY), Number.MIN_VALUE);
    const guardX = Math.max(
      Number.MIN_VALUE,
      guardedXScale * Number.EPSILON * 16,
    );
    const guardY = Math.max(
      Number.MIN_VALUE,
      guardedYScale * Number.EPSILON * 16,
    );
    return {
      minX: minX - guardX,
      minY: minY - guardY,
      maxX: maxX + guardX,
      maxY: maxY + guardY,
    };
  };
  if (source.paintMode === 'fill') return roundOutward(metrics.bounds);
  let bounds = metrics.bounds;

  const halfWidth = Math.max(0, Number(source.strokeWidth) || 0) / 2;
  const cap = String(source.strokeLineCap || 'round').toLowerCase();
  const join = String(source.strokeLineJoin || 'round').toLowerCase();
  const rowScaleX = Math.hypot(a, c);
  const rowScaleY = Math.hypot(b, d);
  const basePadX = halfWidth * rowScaleX;
  const basePadY = halfWidth * rowScaleY;
  bounds = {
    minX: bounds.minX - basePadX,
    minY: bounds.minY - basePadY,
    maxX: bounds.maxX + basePadX,
    maxY: bounds.maxY + basePadY,
  };
  const includePointPad = (point, factor) => {
    if (!point) return;
    bounds = unionInkBounds(bounds, {
      minX: point[0] - basePadX * factor,
      minY: point[1] - basePadY * factor,
      maxX: point[0] + basePadX * factor,
      maxY: point[1] + basePadY * factor,
    });
  };
  if (cap === 'square') {
    if (
      Array.isArray(source.strokeDashArray)
      && source.strokeDashArray.length > 0
    ) {
      const extraFactor = Math.SQRT2 - 1;
      bounds = {
        minX: bounds.minX - basePadX * extraFactor,
        minY: bounds.minY - basePadY * extraFactor,
        maxX: bounds.maxX + basePadX * extraFactor,
        maxY: bounds.maxY + basePadY * extraFactor,
      };
    } else {
      for (const endpoint of metrics.endpoints) includePointPad(endpoint, Math.SQRT2);
    }
  }
  if (join === 'miter') {
    const miterLimit = Math.max(1, Number(source.strokeMiterLimit) || 10);
    for (const point of metrics.joins) includePointPad(point, miterLimit);
  }
  return roundOutward(bounds, { padX: basePadX, padY: basePadY });
};

const polygonBounds = (polygons) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const polygon of normalizeMultiPolygon(polygons)) {
    for (const ring of polygon) {
      for (const point of ring) {
        minX = Math.min(minX, point[0]);
        minY = Math.min(minY, point[1]);
        maxX = Math.max(maxX, point[0]);
        maxY = Math.max(maxY, point[1]);
      }
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
};

// #1620: Rebuild smooth variable-width outline (Calligraphy / Pro) from the
// saved centerline and per-point width factors when an unerased stroke carries
// a coarser pre-smoothing polygon path, so both Annotated PDF (/AP) and
// Flattened PDF exports keep the smooth variable-width brush look.
const resolveSmoothVariablePenExport = (fabricObj) => {
  if (!fabricObj || fabricObj.paperEraserGeometry || fabricObj.paperSourceStroke) return null;
  const centerline = fabricObj.paperCenterline;
  const penWidths = fabricObj.data?.penWidths;
  if (!Array.isArray(centerline) || centerline.length < 3) return null;
  if (!Array.isArray(penWidths) || penWidths.length !== centerline.length) return null;
  const width = Number(fabricObj.sourceWidth);
  if (!Number.isFinite(width) || width <= 0) return null;
  const rebuilt = createVariableInk(centerline, penWidths, {
    id: fabricObj.id,
    color: fabricObj.fill || '#000000',
    width,
  });
  if (!Array.isArray(rebuilt?.cmds) || rebuilt.cmds.length === 0) return null;
  const currentLen = Array.isArray(fabricObj.path) ? fabricObj.path.length : 0;
  if (rebuilt.cmds.length <= currentLen) return null;
  return { path: rebuilt.cmds, polygons: rebuilt.polygons };
};

const createFilledPaperInkAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  const originalLocalPolygons = paperInkPolygons(fabricObj);
  const transform = createInkPageTransform(
    fabricObj,
    fabricObj?.path,
    originalLocalPolygons,
    fabricObj?.paperCenterline,
  );
  const smoothed = resolveSmoothVariablePenExport(fabricObj);
  const localPolygons = smoothed ? normalizeMultiPolygon(smoothed.polygons) : originalLocalPolygons;
  const localPath = smoothed ? smoothed.path : fabricObj?.path;
  const polygons = transformInkPolygons(localPolygons, transform);
  const appearancePath = transformInkPath(localPath, transform);
  const polygonGeometryBounds = polygonBounds(polygons);
  const appearancePathBounds = pathCoordinateBounds(appearancePath);
  const paperSource = fabricObj?.paperSourceStroke;
  const hasAnalyticPaperSource = Boolean(
    Array.isArray(paperSource?.path)
    && paperSource.path.length > 0
    && Array.isArray(paperSource?.matrix)
    && paperSource.matrix.length === 6
    // w38: the screens clip the source to the survivor polygons, so a stored
    // survivor alone qualifies (cuts are only the no-polygon fallback clip).
    && (
      normalizeMultiPolygon(fabricObj?.polygons).length > 0
      || (Array.isArray(fabricObj?.paperEraserCuts) && fabricObj.paperEraserCuts.length > 0)
    )
  );
  const sourcePageMatrix = hasAnalyticPaperSource
    ? multiplyInkMatrices(transform.matrix, paperSource.matrix)
    : null;
  const sourceBounds = hasAnalyticPaperSource
    ? transformedPaperSourceBounds(paperSource, sourcePageMatrix)
    : null;
  const bounds = unionInkBounds(
    unionInkBounds(polygonGeometryBounds, appearancePathBounds),
    sourceBounds,
  );
  if (!bounds) return null;

  const width = Math.max(0, bounds.maxX - bounds.minX);
  const height = Math.max(0, bounds.maxY - bounds.minY);
  const sourceIsFill = hasAnalyticPaperSource && paperSource.paintMode === 'fill';
  const sourcePath = hasAnalyticPaperSource
    ? (
        Array.isArray(paperSource.operationalPath)
        && paperSource.operationalPath.length > 0
          ? paperSource.operationalPath
          : normalizeOperationalInkPath(paperSource.path)
      )
    : [];
  const sourcePaint = hasAnalyticPaperSource
    ? (
        fabricObj.fill
        || (sourceIsFill ? paperSource.fill : paperSource.stroke)
      )
    : (fabricObj.fill || fabricObj.stroke || '#000000');
  const color = hexToRGB(sourcePaint || '#000000');
  // #1654: a revealed tape (data.tapeRevealed) is a faded outline on the
  // page, so what is under it shows; the export draws the same outline
  // instead of the solid band.
  const revealedTape = !hasAnalyticPaperSource
    && fabricObj?.data?.tape === true && fabricObj.data.tapeRevealed === true;
  const alpha = paintAlpha(sourcePaint, fabricObj.opacity) * (revealedTape ? TAPE_REVEALED_EXPORT_OPACITY : 1);
  const useMultiply = fabricObj.globalCompositeOperation === 'multiply'
    || fabricObj.tool === 'highlighter';
  const needsGraphicsState = alpha < 0.99999 || useMultiply;
  // 2026-10-06 (test plan 68): a partially erased authored curve is drawn as
  // its SURVIVOR polygons, filled even-odd, like the SVG layer and the canvas
  // painter. Painting the source curve under a clip of those polygons put the
  // clip edge on the curve's own edge, so viewers anti-aliased every edge
  // pixel twice and thin lines printed 10-30% lighter than untouched ones.
  const survivorFill = hasAnalyticPaperSource && normalizeMultiPolygon(polygons).some((polygon) => (
    polygon.some((ring) => Array.isArray(ring) && ring.length >= 3)
  ));
  const content = ['q'];
  if (needsGraphicsState) content.push('/GS0 gs');
  content.push(
    `${pdfNumberText(color.red)} ${pdfNumberText(color.green)} ${pdfNumberText(color.blue)} ${
      hasAnalyticPaperSource && !sourceIsFill && !survivorFill ? 'RG' : 'rg'
    }`,
  );
  if (revealedTape) {
    content.push(`${pdfNumberText(color.red)} ${pdfNumberText(color.green)} ${pdfNumberText(color.blue)} RG`);
    content.push(`${pdfNumberText(TAPE_REVEALED_EXPORT_WIDTH)} w`, '1 j');
  }

  if (survivorFill) {
    for (const polygon of polygons) {
      for (const ring of polygon) {
        if (!Array.isArray(ring) || ring.length < 3) continue;
        const end = (
          ring.length > 1
          && ring[0][0] === ring.at(-1)[0]
          && ring[0][1] === ring.at(-1)[1]
        ) ? ring.length - 1 : ring.length;
        content.push(
          `${pdfNumberText(ring[0][0] - bounds.minX)} `
          + `${pdfNumberText(bounds.maxY - ring[0][1])} m`,
        );
        for (let index = 1; index < end; index += 1) {
          content.push(
            `${pdfNumberText(ring[index][0] - bounds.minX)} `
            + `${pdfNumberText(bounds.maxY - ring[index][1])} l`,
          );
        }
        content.push('h');
      }
    }
    content.push('f*');
  } else if (hasAnalyticPaperSource) {
    // Only a survivor with no polygons gets here: the authored source under
    // a (box minus paperEraserCuts) clip. w38 (2026-09-25): the cuts
    // are a second boolean between two polygons that share most edges and
    // can be wrong: slivers inside erased holes, notches beside them.
    const survivorClip = normalizeMultiPolygon(polygons).some((polygon) => (
      polygon.some((ring) => Array.isArray(ring) && ring.length >= 3)
    ));
    const clipPolygons = survivorClip
      ? polygons
      : transformInkPolygons(fabricObj.paperEraserCuts, transform);
    if (!survivorClip) {
      content.push(`0 0 ${pdfNumberText(width)} ${pdfNumberText(height)} re`);
    }
    for (const polygon of clipPolygons) {
      for (const ring of polygon) {
        if (!Array.isArray(ring) || ring.length < 3) continue;
        const end = (
          ring.length > 1
          && ring[0][0] === ring.at(-1)[0]
          && ring[0][1] === ring.at(-1)[1]
        ) ? ring.length - 1 : ring.length;
        content.push(
          `${pdfNumberText(ring[0][0] - bounds.minX)} `
          + `${pdfNumberText(bounds.maxY - ring[0][1])} m`,
        );
        for (let index = 1; index < end; index += 1) {
          content.push(
            `${pdfNumberText(ring[index][0] - bounds.minX)} `
            + `${pdfNumberText(bounds.maxY - ring[index][1])} l`,
          );
        }
        content.push('h');
      }
    }
    content.push('W*', 'n');

    const [a, b, c, d, e, f] = sourcePageMatrix;
    content.push(
      `${pdfNumberText(a)} ${pdfNumberText(-b)} `
      + `${pdfNumberText(c)} ${pdfNumberText(-d)} `
      + `${pdfNumberText(e - bounds.minX)} ${pdfNumberText(bounds.maxY - f)} cm`,
    );
    if (!sourceIsFill) {
      content.push(`${pdfNumberText(Math.max(0, Number(paperSource.strokeWidth) || 0))} w`);
      const cap = String(paperSource.strokeLineCap || 'round').toLowerCase();
      const join = String(paperSource.strokeLineJoin || 'round').toLowerCase();
      content.push(`${cap === 'round' ? 1 : cap === 'square' ? 2 : 0} J`);
      content.push(`${join === 'round' ? 1 : join === 'bevel' ? 2 : 0} j`);
      content.push(`${pdfNumberText(Math.max(1, Number(paperSource.strokeMiterLimit) || 10))} M`);
      const dash = Array.isArray(paperSource.strokeDashArray)
        ? paperSource.strokeDashArray.map((value) => Math.max(0, Number(value) || 0))
        : [];
      content.push(
        `[${dash.map(pdfNumberText).join(' ')}] `
        + `${pdfNumberText(Number(paperSource.strokeDashOffset) || 0)} d`,
      );
    }

    let cursor = null;
    let subpathStart = null;
    for (const command of sourcePath) {
      if (command[0] === 'M') {
        cursor = [finiteNumber(command[1]), finiteNumber(command[2])];
        subpathStart = cursor;
        content.push(`${pdfNumberText(cursor[0])} ${pdfNumberText(cursor[1])} m`);
      } else if (command[0] === 'L' && cursor) {
        cursor = [finiteNumber(command[1]), finiteNumber(command[2])];
        content.push(`${pdfNumberText(cursor[0])} ${pdfNumberText(cursor[1])} l`);
      } else if (command[0] === 'Q' && cursor) {
        const control = [finiteNumber(command[1]), finiteNumber(command[2])];
        const end = [finiteNumber(command[3]), finiteNumber(command[4])];
        const control1 = [
          cursor[0] + (2 / 3) * (control[0] - cursor[0]),
          cursor[1] + (2 / 3) * (control[1] - cursor[1]),
        ];
        const control2 = [
          end[0] + (2 / 3) * (control[0] - end[0]),
          end[1] + (2 / 3) * (control[1] - end[1]),
        ];
        content.push(
          `${pdfNumberText(control1[0])} ${pdfNumberText(control1[1])} `
          + `${pdfNumberText(control2[0])} ${pdfNumberText(control2[1])} `
          + `${pdfNumberText(end[0])} ${pdfNumberText(end[1])} c`,
        );
        cursor = end;
      } else if (command[0] === 'C' && cursor) {
        const end = [finiteNumber(command[5]), finiteNumber(command[6])];
        content.push(
          `${pdfNumberText(command[1])} ${pdfNumberText(command[2])} `
          + `${pdfNumberText(command[3])} ${pdfNumberText(command[4])} `
          + `${pdfNumberText(end[0])} ${pdfNumberText(end[1])} c`,
        );
        cursor = end;
      } else if (command[0] === 'Z') {
        content.push('h');
        cursor = subpathStart;
      }
    }
    content.push(
      sourceIsFill
        ? (paperSource.fillRule === 'evenodd' ? 'f*' : 'f')
        : 'S',
    );
  } else if (appearancePath.length > 0) {
    const toFormX = (x) => finiteNumber(x) - bounds.minX;
    const toFormY = (y) => bounds.maxY - finiteNumber(y);
    let cursor = null;
    let subpathStart = null;
    for (const command of appearancePath) {
      if (command[0] === 'M') {
        cursor = [toFormX(command[1]), toFormY(command[2])];
        subpathStart = cursor;
        content.push(`${pdfNumberText(cursor[0])} ${pdfNumberText(cursor[1])} m`);
      } else if (command[0] === 'L' && cursor) {
        cursor = [toFormX(command[1]), toFormY(command[2])];
        content.push(`${pdfNumberText(cursor[0])} ${pdfNumberText(cursor[1])} l`);
      } else if (command[0] === 'Q' && cursor) {
        const control = [toFormX(command[1]), toFormY(command[2])];
        const end = [toFormX(command[3]), toFormY(command[4])];
        const control1 = [
          cursor[0] + (2 / 3) * (control[0] - cursor[0]),
          cursor[1] + (2 / 3) * (control[1] - cursor[1]),
        ];
        const control2 = [
          end[0] + (2 / 3) * (control[0] - end[0]),
          end[1] + (2 / 3) * (control[1] - end[1]),
        ];
        content.push(
          `${pdfNumberText(control1[0])} ${pdfNumberText(control1[1])} `
          + `${pdfNumberText(control2[0])} ${pdfNumberText(control2[1])} `
          + `${pdfNumberText(end[0])} ${pdfNumberText(end[1])} c`,
        );
        cursor = end;
      } else if (command[0] === 'C' && cursor) {
        const end = [toFormX(command[5]), toFormY(command[6])];
        content.push(
          `${pdfNumberText(toFormX(command[1]))} ${pdfNumberText(toFormY(command[2]))} `
          + `${pdfNumberText(toFormX(command[3]))} ${pdfNumberText(toFormY(command[4]))} `
          + `${pdfNumberText(end[0])} ${pdfNumberText(end[1])} c`,
        );
        cursor = end;
      } else if (command[0] === 'Z') {
        content.push('h');
        cursor = subpathStart;
      }
    }
  } else {
    for (const polygon of polygons) {
      for (const ring of polygon) {
        if (!Array.isArray(ring) || ring.length < 3) continue;
        content.push(`${pdfNumberText(ring[0][0] - bounds.minX)} ${pdfNumberText(bounds.maxY - ring[0][1])} m`);
        const end = ring.length > 1
          && ring[0][0] === ring[ring.length - 1][0]
          && ring[0][1] === ring[ring.length - 1][1]
          ? ring.length - 1
          : ring.length;
        for (let index = 1; index < end; index += 1) {
          content.push(`${pdfNumberText(ring[index][0] - bounds.minX)} ${pdfNumberText(bounds.maxY - ring[index][1])} l`);
        }
        content.push('h');
      }
    }
  }
  if (!hasAnalyticPaperSource) {
    content.push(revealedTape ? 'S' : (fabricObj?.fillRule === 'nonzero' ? 'f' : 'f*'));
  }
  content.push('Q');

  const resources = {};
  if (needsGraphicsState) {
    resources.ExtGState = {
      GS0: {
        Type: 'ExtGState',
        ca: alpha,
        CA: alpha,
        ...(useMultiply ? { BM: 'Multiply' } : {}),
      },
    };
  }
  const appearance = pdfDoc.context.flateStream(`${content.join('\n')}\n`, {
    Type: 'XObject',
    Subtype: 'Form',
    FormType: 1,
    BBox: [0, 0, width, height],
    Resources: resources,
  });
  const appearanceRef = pdfDoc.context.register(appearance);

  const useCenterlineFallback = !fabricObj.paperEraserGeometry
    && Array.isArray(fabricObj.paperCenterline)
    && fabricObj.paperCenterline.length > 0;
  const fallbackPaths = useCenterlineFallback
    ? [fabricObj.paperCenterline.map((point) => transform.point(point.x, point.y))]
    : polygons.flatMap((polygon) => polygon);
  const inkListArray = pdfDoc.context.obj(fallbackPaths.map((path) => (
    path.flatMap(([x, y]) => [PDFNumber.of(x), PDFNumber.of(pageHeight - y)])
  )));
  const fallbackWidth = useCenterlineFallback
    ? Number(fabricObj.sourceWidth || 1) * transform.strokeScale
    : 0;
  const annotationDict = {
    Type: 'Annot',
    Subtype: 'Ink',
    Rect: [
      bounds.minX,
      pageHeight - bounds.maxY,
      bounds.maxX,
      pageHeight - bounds.minY,
    ],
    InkList: inkListArray,
    C: [color.red, color.green, color.blue],
    CA: alpha,
    Border: [0, 0, fallbackWidth],
    AP: pdfDoc.context.obj({ N: appearanceRef }),
    Contents: pdfTextString(''),
    P: page.ref,
  };
  if (options.name) annotationDict.NM = pdfTextString(String(options.name));
  applyAppAnnotationMetadataToDict(annotationDict, options);
  return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
};

/**
 * KAL-405 — turn a PDF-imported pen TAP into the filled dot a pen actually
 * leaves behind, so it survives export. Returns a shallow clone shaped like
 * native filled paper ink, or null when the object is not a tap.
 *
 * Scoped to PDF-IMPORTED ink on purpose (provenance fields, which the
 * exporter is explicitly allowed to read — renderers and editors are not).
 * Strokes drawn inside Survey are never rewritten by this path.
 *
 * The circle is centred on the tap point in the object's OWN local path
 * coordinates and left/top are untouched: the path-bounds centre is therefore
 * unchanged, so the ink affine places the dot exactly where the tap was.
 */
const importedInkTapDotObject = (fabricObj, localPathData) => {
  const isPdfImportedInk = (
    (fabricObj?.isPdfImported === true || fabricObj?.data?.isPdfImported === true)
    && (
      fabricObj?.pdfAnnotationType === 'Ink'
      || fabricObj?.data?.pdfAnnotationType === 'Ink'
    )
  );
  if (!isPdfImportedInk) return null;

  const strokeWidth = Number(fabricObj?.strokeWidth);
  // Diameter = the pen width, matching how every reference viewer renders the
  // round cap of a zero-length stroke. A hairline pen still leaves one unit.
  const diameter = Number.isFinite(strokeWidth) && strokeWidth > 0 ? strokeWidth : 1;
  const centers = degenerateInkTapCenters(
    localPathData,
    inkDotCollapseThreshold(diameter),
  );
  if (!centers || centers.length === 0) return null;

  const radius = diameter / 2;
  const path = [];
  for (const center of centers) {
    path.push(...buildInkDotPathCommands(center.x, center.y, radius));
  }
  // Colour comes straight from the source annotation — no backdrop-dependent
  // transform, no "boost" that assumes a white page.
  const paint = fabricObj?.fill && fabricObj.fill !== 'none' && fabricObj.fill !== 'transparent'
    ? fabricObj.fill
    : (fabricObj?.stroke && fabricObj.stroke !== 'transparent' ? fabricObj.stroke : '#000000');
  return {
    ...fabricObj,
    path,
    polygons: null,
    fill: paint,
    stroke: 'transparent',
    strokeWidth: 0,
    paperInkGeometry: 'v1',
  };
};

/**
 * Convert Fabric.js path to PDF Ink annotation
 */
export const createInkAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    if (isFilledPaperInk(fabricObj)) {
      return createFilledPaperInkAnnotation(pdfDoc, page, fabricObj, pageHeight, options);
    }
    const localPathData = normalizeOperationalInkPath(fabricObj.path);
    if (!localPathData || localPathData.length === 0) {
      return null;
    }
    // KAL-405 export mirror — single-tap ink dots.
    // Import now substitutes a filled circle for an imported pen tap, so the
    // normal case reaches this function already flagged as filled paper ink
    // and returns above. This guard covers the leftovers: annotations saved
    // BEFORE the import fix, and any imported tap whose polygon derivation
    // failed. Without it a zero-travel /InkList would be written straight
    // back out — geometry that paints nothing — so the dot would show on
    // screen and still be missing from the exported PDF.
    const importedInkDot = importedInkTapDotObject(fabricObj, localPathData);
    if (importedInkDot) {
      return createFilledPaperInkAnnotation(
        pdfDoc,
        page,
        importedInkDot,
        pageHeight,
        options,
      );
    }
    const transform = createInkPageTransform(fabricObj, localPathData);
    const pathData = transformInkPath(localPathData, transform);

    // Build InkList - array of arrays of coordinates
    const inkList = [];
    let currentPath = [];
    let currentPathStart = null;

    pathData.forEach(cmd => {
      const command = cmd[0];
      if (command === 'M') {
        // Move - start new path if we have points
        if (currentPath.length > 0) {
          inkList.push(currentPath);
          currentPath = [];
        }
        // Add point (flip Y coordinate for PDF)
        currentPath.push(cmd[1], pageHeight - cmd[2]);
        currentPathStart = [cmd[1], pageHeight - cmd[2]];
      } else if (command === 'L') {
        // Line - add point
        currentPath.push(cmd[1], pageHeight - cmd[2]);
      } else if (command === 'Q') {
        // Quadratic bezier - use end point
        currentPath.push(cmd[3], pageHeight - cmd[4]);
      } else if (command === 'C') {
        // Cubic bezier - use end point
        currentPath.push(cmd[5], pageHeight - cmd[6]);
      } else if (command === 'Z' && currentPathStart) {
        const lastX = currentPath[currentPath.length - 2];
        const lastY = currentPath[currentPath.length - 1];
        if (lastX !== currentPathStart[0] || lastY !== currentPathStart[1]) {
          currentPath.push(...currentPathStart);
        }
      }
    });

    // Add final path
    if (currentPath.length > 0) {
      inkList.push(currentPath);
    }

    if (inkList.length === 0) {
      return null;
    }

    // Calculate bounding rect
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    pathData.forEach(cmd => {
      const command = cmd[0];
      if (command === 'M' || command === 'L') {
        minX = Math.min(minX, cmd[1]);
        maxX = Math.max(maxX, cmd[1]);
        minY = Math.min(minY, pageHeight - cmd[2]);
        maxY = Math.max(maxY, pageHeight - cmd[2]);
      } else if (command === 'Q') {
        minX = Math.min(minX, cmd[1], cmd[3]);
        maxX = Math.max(maxX, cmd[1], cmd[3]);
        minY = Math.min(minY, pageHeight - cmd[2], pageHeight - cmd[4]);
        maxY = Math.max(maxY, pageHeight - cmd[2], pageHeight - cmd[4]);
      } else if (command === 'C') {
        minX = Math.min(minX, cmd[1], cmd[3], cmd[5]);
        maxX = Math.max(maxX, cmd[1], cmd[3], cmd[5]);
        minY = Math.min(minY, pageHeight - cmd[2], pageHeight - cmd[4], pageHeight - cmd[6]);
        maxY = Math.max(maxY, pageHeight - cmd[2], pageHeight - cmd[4], pageHeight - cmd[6]);
      }
    });

    // Get color
    const color = hexToRGB(fabricObj.stroke || '#000000');

    // Create InkList PDF array
    const inkListArray = pdfDoc.context.obj(
      inkList.map(path => path.map(coord => PDFNumber.of(coord)))
    );

    // UX 2026-07-17 (item 3, thin-stroke ink /AP): bake a stroked appearance
    // stream so thin pen strokes render identically in every viewer instead
    // of leaving each reader to improvise from /InkList (which drops the
    // bezier smoothing and cap/join style). Mirrors the filled-paper-ink
    // writer's form construction, but strokes the real M/L/Q/C path.
    //
    // GOTCHA (form-space flip — same trap as createFilledPaperInkAnnotation,
    // see also the drawSvgPath origin GOTCHAs below): the form's content is
    // authored in y-up form space relative to the /BBox origin, so app-space
    // (y-down) points map via (appMaxY - y) — do NOT pre-flip with getPdfY
    // (that lands the stroke outside the BBox because it flips around the
    // PAGE height, not the annotation's own bounds).
    const isPdfStrokeHairline = (
      fabricObj?.pdfStrokeHairline === true
      || fabricObj?.data?.pdfStrokeHairline === true
    );
    const localStrokeWidth = isPdfStrokeHairline
      ? 0
      : (Number(fabricObj.strokeWidth) || 1);
    const strokeWidth = isPdfStrokeHairline
      ? 0
      : localStrokeWidth * transform.strokeScale;
    const alpha = paintAlpha(fabricObj.stroke, fabricObj.opacity);
    // Keep the complete affine matrix in the appearance stream. Baking only
    // the centerline plus one scalar width loses nonuniform resize geometry.
    // The conservative max-axis pad prevents that transformed stroke from
    // clipping while leaving /BBox and /Rect at a 1:1 mapping.
    const pad = isPdfStrokeHairline
      ? 0.5
      : localStrokeWidth * transform.maxScale / 2;
    const appMinX = minX;
    const appMaxY = pageHeight - minY; // largest app-space (y-down) y
    const [a, b, c, d, e, f] = transform.matrix;
    const formMatrix = [
      a,
      -b,
      c,
      -d,
      e - appMinX + pad,
      appMaxY - f + pad,
    ];
    const n = pdfNumberText;
    const apContent = ['q'];
    if (alpha < 0.99999) apContent.push('/GS0 gs');
    const cap = String(fabricObj.strokeLineCap || 'round').toLowerCase();
    const join = String(fabricObj.strokeLineJoin || 'round').toLowerCase();
    const capCode = cap === 'butt' ? 0 : (cap === 'square' ? 2 : 1);
    const joinCode = join === 'miter' ? 0 : (join === 'bevel' ? 2 : 1);
    const dash = Array.isArray(fabricObj.strokeDashArray)
      ? fabricObj.strokeDashArray.map((value) => Math.max(0, finiteNumber(value)))
      : [];
    apContent.push(
      `${n(color.red)} ${n(color.green)} ${n(color.blue)} RG`,
      `${n(localStrokeWidth)} w`,
      `${capCode} J`,
      `${joinCode} j`,
      ...(joinCode === 0
        ? [`${n(Math.max(1, finiteNumber(fabricObj.strokeMiterLimit, 10)))} M`]
        : []),
      ...(dash.length
        ? [`[${dash.map(n).join(' ')}] ${n(finiteNumber(fabricObj.strokeDashOffset))} d`]
        : []),
      `${formMatrix.map(n).join(' ')} cm`,
    );
    let formCursor = null;
    let formSubpathStart = null;
    localPathData.forEach((cmd) => {
      const command = cmd[0];
      if (command === 'M') {
        formCursor = [finiteNumber(cmd[1]), finiteNumber(cmd[2])];
        formSubpathStart = formCursor;
        apContent.push(`${n(formCursor[0])} ${n(formCursor[1])} m`);
      } else if (command === 'L' && formCursor) {
        formCursor = [finiteNumber(cmd[1]), finiteNumber(cmd[2])];
        apContent.push(`${n(formCursor[0])} ${n(formCursor[1])} l`);
      } else if (command === 'Q' && formCursor) {
        // PDF has no quadratic operator — exact cubic elevation of the
        // quadratic. The appearance matrix transforms the resulting cubic.
        const qx = finiteNumber(cmd[1]);
        const qy = finiteNumber(cmd[2]);
        const ex = finiteNumber(cmd[3]);
        const ey = finiteNumber(cmd[4]);
        const c1x = formCursor[0] + (2 / 3) * (qx - formCursor[0]);
        const c1y = formCursor[1] + (2 / 3) * (qy - formCursor[1]);
        const c2x = ex + (2 / 3) * (qx - ex);
        const c2y = ey + (2 / 3) * (qy - ey);
        apContent.push(`${n(c1x)} ${n(c1y)} ${n(c2x)} ${n(c2y)} ${n(ex)} ${n(ey)} c`);
        formCursor = [ex, ey];
      } else if (command === 'C' && formCursor) {
        const ex = finiteNumber(cmd[5]);
        const ey = finiteNumber(cmd[6]);
        apContent.push(
          `${n(cmd[1])} ${n(cmd[2])} ${n(cmd[3])} ${n(cmd[4])} ${n(ex)} ${n(ey)} c`,
        );
        formCursor = [ex, ey];
      } else if (command === 'Z' && formCursor) {
        apContent.push('h');
        formCursor = formSubpathStart;
      }
    });
    apContent.push('S', 'Q');

    const apResources = {};
    if (alpha < 0.99999) {
      apResources.ExtGState = { GS0: { Type: 'ExtGState', ca: alpha, CA: alpha } };
    }
    const appearance = pdfDoc.context.flateStream(`${apContent.join('\n')}\n`, {
      Type: 'XObject',
      Subtype: 'Form',
      FormType: 1,
      BBox: [
        0,
        0,
        Math.max(0, (maxX - minX) + 2 * pad),
        Math.max(0, (maxY - minY) + 2 * pad),
      ],
      Resources: apResources,
    });
    const appearanceRef = pdfDoc.context.register(appearance);

    // Create annotation dictionary following PDF spec. /Rect is inflated by
    // the half-stroke pad to match the appearance BBox 1:1 (viewers map the
    // transformed BBox onto /Rect — a mismatch would rescale the stroke).
    const annotationDict = {
      Type: 'Annot',
      Subtype: 'Ink',
      Rect: [minX - pad, minY - pad, maxX + pad, maxY + pad],
      InkList: inkListArray,
      C: [color.red, color.green, color.blue],
      Border: [0, 0, strokeWidth],
      AP: pdfDoc.context.obj({ N: appearanceRef }),
      Contents: pdfTextString(''),
      P: page.ref, // Reference to page
    };

    if (options.name) annotationDict.NM = pdfTextString(String(options.name));
    applyAppAnnotationMetadataToDict(annotationDict, options);

    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating ink annotation:', e);
    return null;
  }
};

/**
 * UX 2026-09-09: /BE (Border Effect) is how the cloudy border round-trips. Every
 * shape writer that can carry the Cloud style writes the SAME dict the /Square
 * writer always did - /BE << /S /C /I <bump> >> - so exporting and re-importing
 * an ellipse, polygon or polyline cloud restores both the style and its bump
 * size instead of degrading to a plain outline.
 */
const applyCloudBorderEffectToDict = (pdfDoc, annotationDict, fabricObj) => {
  const cloud = resolveAnnotationCloudSpec(fabricObj);
  if (!cloud) return false;
  annotationDict.BE = pdfDoc.context.obj({
    S: PDFName.of('C'),
    I: PDFNumber.of(cloud.intensity),
  });
  return true;
};

// UX 2026-09-09: a cloud has to look the same in Acrobat, Preview, Chrome and
// poppler as it does on screen. Those viewers either ignore /BE or draw their
// own (different) scallops for it, so every cloud shape - rect, ellipse/circle
// (tilted or not), polygon, open polyline - ships an /AP /N form that paints
// the engine's exact crowns: the scalloped fill region first (nonzero, its own
// alpha), then the outline stroked with round caps and joins - the same two
// paints, in the same order, as the screen's CloudOutline and the flattener.
//
// The form is built in the shape's local, un-rotated frame (the engine frame,
// scale already baked in); /Matrix carries the tilt and /Rect is the page box
// of the ROTATED appearance box, so the viewer's BBox->Rect fit (PDF 32000
// 12.5.5) is a pure translation - never a hidden scale. Alpha is baked into
// the stream's ExtGState because a viewer must ignore /CA once an appearance
// stream exists (12.5.2); /CA is still written for viewers that regenerate.
// /BE + /I stay on the dict so our importer (and Acrobat) know the shape is a
// cloud and how big its bumps are, and /RD records the inset from the
// appearance box to the base rectangle/ellipse in that same local frame -
// which IS the spec's page-space definition whenever the shape is not tilted
// - so a re-import without our metadata rebuilds the base shape, not the
// inflated box.
const CLOUD_APPEARANCE_PAD = 1;

const cloudNumberText = (value) => pdfNumberText(Math.round(Number(value) * 1e4) / 1e4);

// Engine commands (absolute M/L/C/Z) -> content-stream operators through a
// point mapper (local frame -> form space).
const cloudCommandsToOperators = (commands, mapPoint) => {
  const lines = [];
  for (const [verb, ...values] of commands || []) {
    if (verb === 'Z') {
      lines.push('h');
      continue;
    }
    const operator = verb === 'M' ? 'm' : verb === 'L' ? 'l' : verb === 'C' ? 'c' : null;
    if (!operator) continue;
    const coords = [];
    for (let index = 0; index + 1 < values.length; index += 2) {
      const point = mapPoint(values[index], values[index + 1]);
      coords.push(cloudNumberText(point.x), cloudNumberText(point.y));
    }
    lines.push(`${coords.join(' ')} ${operator}`);
  }
  return lines;
};

// Per-run stroke operators: the studio (and the screen) paint one path per
// crown, so each run is its own `S`. A single multi-subpath `S` would paint
// the overlapping run junctions once (PDF 32000 11.7.4.4 treats one painting
// operation as one shape) and a translucent stroke would come out lighter
// there than on screen.
const cloudRunStrokeOperators = (geometry, mapPoint) => {
  const runs = Array.isArray(geometry.outlineRuns) && geometry.outlineRuns.length > 0
    ? geometry.outlineRuns
    : [geometry.outline];
  return runs.flatMap((run) => [...cloudCommandsToOperators(run, mapPoint), 'S']);
};

/**
 * The clip that knocks the fill out under a cloud's stroke band, as content
 * operators (2026-09-10). Exported so the fallback path can be tested without
 * building a whole PDF.
 *
 * `union` mode: ONE even-odd clip of the appearance box plus the band's rings.
 * A proper union's rings never overlap, so even-odd on that path is exactly
 * "the box minus the band".
 *
 * `pieces` mode (the clipper timed out or threw): one clip per capsule. PDF
 * clip paths INTERSECT (32000-1 8.5.4), so intersecting the complement of
 * each capsule in turn is the complement of their union - the same picture
 * from a longer stream, with no boolean at all.
 *
 * The caller opens a `q` before these and closes it after the fill, so the
 * crowns painted next are not clipped too.
 */
export const buildCloudStrokeBandClipOperators = (band, toForm, formWidth, formHeight) => {
  if (!band?.rings?.length) return [];
  const box = `${cloudNumberText(0)} ${cloudNumberText(0)} ${cloudNumberText(formWidth)} ${cloudNumberText(formHeight)} re`;
  const ringOperators = (ring) => ring.map((point, index) => {
    const mapped = toForm(point.x, point.y);
    return `${cloudNumberText(mapped.x)} ${cloudNumberText(mapped.y)} ${index === 0 ? 'm' : 'l'}`;
  }).concat('h');
  if (band.mode === 'union') {
    return [box, ...band.rings.flatMap(ringOperators), 'W*', 'n'];
  }
  return band.rings.flatMap((ring) => [box, ...ringOperators(ring), 'W*', 'n']);
};

/**
 * Build the /AP /N form for a cloud annotation. Returns null when the object
 * is not a cloud (or paints nothing), so the caller keeps its plain path.
 *
 * FILL KNOCKOUT (2026-09-09, Drawboard parity; reworked 2026-09-10): the fill
 * is absent under the whole stroke band, so a translucent stroke composites
 * over the page, never over its own fill, and fill alpha (ca) stays
 * independent of stroke alpha (CA). PDF has no mask-under-stroke primitive
 * and its transparency tools were probed and rejected: a knockout group
 * (/K true) is ignored by pdf.js, and a luminosity soft mask — Drawboard's
 * SVG mask in PDF terms — is dropped by Quartz inside annotation appearance
 * streams (Preview showed the cloud with NO fill at all; pdf.js additionally
 * mis-rasterises /DeviceGray groups). The knockout is therefore a plain CLIP:
 * cloudStrokeBandRings returns the stroke band, and the fill is painted
 * through the band's complement (`W*` on the appearance box plus the band).
 * It used to be a polygon-clipping subtraction that returned `fill minus
 * band` as rings; that unioned the fill contour with the crown lobes and the
 * body, which share exactly-coincident edges and hung the sweep line for over
 * ten minutes on some filled polygon clouds — the /AP and the flattened page
 * then never built at all. Clipping needs no region boolean and keeps the
 * fill edge on the engine's exact cubics instead of an 8-step resample.
 *
 * @param {object} [options]
 * @param {object} [options.geometry]        pre-resolved cloud geometry
 * @param {string} [options.strokeFallback]  stroke paint when the object has none
 * @returns {{
 *   ref: PDFRef, rect: number[], rd: number[]|null,
 *   strokeAlpha: number, vertices: {x:number,y:number}[],
 *   matrix: number[]|null, bbox: number[], content: string,
 * }|null}
 */
const buildCloudAppearance = (pdfDoc, fabricObj, pageHeight, options = {}) => {
  const geometry = options.geometry
    || (resolveAnnotationCloudSpec(fabricObj) ? resolveCloudAnnotationGeometry(fabricObj) : null);
  if (!geometry) return null;
  const bounds = getCloudPathBounds(geometry.outline);
  if (!bounds) return null;
  const stroke = resolvedPdfPaint(fabricObj?.stroke, options.strokeFallback ?? 'transparent');
  const fill = geometry.fill ? resolvedPdfPaint(fabricObj?.fill, 'transparent') : null;
  const strokeWidth = stroke ? Math.max(0, Number(geometry.strokeWidth) || 0) : 0;
  const hasStroke = Boolean(stroke) && strokeWidth > 0;
  if (!hasStroke && !fill) return null;
  const objectOpacity = Number.isFinite(Number(fabricObj?.opacity))
    ? Math.max(0, Math.min(1, Number(fabricObj.opacity)))
    : 1;
  const strokePaintAlpha = hasStroke ? (stroke.opacity ?? 1) : 1;
  const fillPaintAlpha = fill ? (fill.opacity ?? 1) : 1;
  const strokeAlpha = strokePaintAlpha * objectOpacity;
  const fillAlpha = fillPaintAlpha * objectOpacity;
  const multiply = fabricObj?.globalCompositeOperation === 'multiply';
  // UX 2026-09-09 (run-junction opacity parity): the screen puts the object's
  // opacity on the cloud's SVG <g>, so the crowns composite WITH EACH OTHER
  // first and the whole group is composited once. Baking the product
  // strokeOpacity*objectOpacity into one /CA used by every `S` instead makes a
  // junction covered by two runs land at 1-(1-CA)^2 rather than
  // (1-(1-strokeOpacity)^2)*objectOpacity — .4375 vs .375 for rgba(...,.5) at
  // opacity .5, ~13/255 of double-darkening the screen does not have. So when
  // the object carries an opacity below 1 the paint goes in an ISOLATED
  // TRANSPARENCY GROUP form (/Group << /S /Transparency /CS /DeviceRGB /I true >>)
  // at the paint's own alphas, and the object's opacity is a constant-alpha
  // ExtGState on the single `Do` that draws it — the PDF spelling of <g opacity>
  // (PDF 32000-1 11.6.6). /CS is DeviceRGB deliberately: pdf.js mis-rasterises
  // /DeviceGray groups. At opacity 1 the group would be a no-op, so the stream
  // stays flat and byte-identical to before.
  const groupsOpacity = objectOpacity < 0.99999;
  const paintStrokeAlpha = groupsOpacity ? strokePaintAlpha : strokeAlpha;
  const paintFillAlpha = groupsOpacity ? fillPaintAlpha : fillAlpha;
  const needsGraphicsState = paintStrokeAlpha < 0.99999
    || paintFillAlpha < 0.99999
    || (multiply && !groupsOpacity);

  // Appearance box in the local frame: the crowns plus the round caps' half
  // stroke, plus a small anti-aliasing margin so no viewer clips the edge.
  const pad = strokeWidth / 2 + CLOUD_APPEARANCE_PAD;
  const box = {
    minX: bounds.minX - pad,
    minY: bounds.minY - pad,
    maxX: bounds.maxX + pad,
    maxY: bounds.maxY + pad,
  };
  const formWidth = box.maxX - box.minX;
  const formHeight = box.maxY - box.minY;
  if (!(formWidth > 0) || !(formHeight > 0)) return null;
  // Local frame is y-down (app space); form space is y-up inside /BBox.
  const toForm = (x, y) => ({ x: x - box.minX, y: box.maxY - y });
  const bbox = [0, 0, formWidth, formHeight];

  const n = pdfNumberText;
  const paintResources = {};
  if (needsGraphicsState) {
    paintResources.ExtGState = {
      GS0: {
        Type: 'ExtGState',
        CA: paintStrokeAlpha,
        ca: paintFillAlpha,
        ...(multiply && !groupsOpacity ? { BM: 'Multiply' } : {}),
      },
    };
  }
  const content = ['q'];
  if (needsGraphicsState) content.push('/GS0 gs');
  content.push('1 J 1 j');
  if (fill) {
    // The fill is knocked out under the stroke band by CLIPPING it to the
    // band's complement (see cloudStrokeBandRings): the appearance box plus
    // the band rings, painted `W*`, leaves everything except the band. The
    // fill itself keeps its own nonzero path, so its edge is the engine's
    // exact scallop cubics. `q`/`Q` fence the clip so the stroke that follows
    // is not clipped by it.
    const band = hasStroke ? cloudStrokeBandRings(geometry) : null;
    if (band) {
      content.push('q');
      appendAllInto(content, buildCloudStrokeBandClipOperators(band, toForm, formWidth, formHeight));
    }
    content.push(`${n(fill.color.red)} ${n(fill.color.green)} ${n(fill.color.blue)} rg`);
    appendAllInto(content, cloudCommandsToOperators(geometry.fill, toForm));
    content.push('f');
    if (band) content.push('Q');
  }
  // Nightly 'hatch-fill': the same lines the page draws, laid out in the
  // cloud's own (unturned) frame from its bumps; the form's /Matrix
  // turns them with the cloud.
  const hatchPattern = hatchPatternOf(fabricObj);
  if (hatchPattern && Array.isArray(geometry.points) && geometry.points.length >= 3) {
    const segments = hatchSegments(hatchCloudOutline(geometry), hatchPattern, { border: hatchBorder(fabricObj), cloud: true });
    const hatchPaintColor = resolvedPdfPaint(hatchColor(fabricObj), '#000000');
    if (segments.length && hatchPaintColor) {
      content.push('q 0 J');
      content.push(`${n(hatchPaintColor.color.red)} ${n(hatchPaintColor.color.green)} ${n(hatchPaintColor.color.blue)} RG`);
      content.push(`${n(HATCH_LINE_WIDTH)} w`);
      for (const seg of segments) {
        const a = toForm(seg.x1, seg.y1);
        const b = toForm(seg.x2, seg.y2);
        content.push(`${n(a.x)} ${n(a.y)} m ${n(b.x)} ${n(b.y)} l`);
      }
      content.push('S Q');
    }
  }
  if (hasStroke) {
    content.push(`${n(stroke.color.red)} ${n(stroke.color.green)} ${n(stroke.color.blue)} RG`);
    content.push(`${n(strokeWidth)} w`);
    appendAllInto(content, cloudRunStrokeOperators(geometry, toForm));
  }
  content.push('Q');

  // fabric `angle` is screen-clockwise in y-down space; the same visual tilt
  // is a CCW rotation by -angle in PDF's y-up space (see createEllipseAnnotation).
  const angle = Number(geometry.angle) || 0;
  const theta = (-angle * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const matrix = angle ? [cos, sin, -sin, cos, 0, 0] : null;
  const paintText = `${content.join('\n')}\n`;
  // At opacity 1 the appearance IS the paint. Below 1 the paint becomes an
  // isolated transparency group and the appearance is the single `Do` that
  // composites it at the object's alpha (see groupsOpacity above).
  let contentText = paintText;
  let resources = paintResources;
  if (groupsOpacity) {
    const groupForm = pdfDoc.context.flateStream(paintText, {
      Type: 'XObject',
      Subtype: 'Form',
      FormType: 1,
      BBox: bbox,
      Group: { Type: 'Group', S: 'Transparency', CS: 'DeviceRGB', I: true },
      Resources: paintResources,
    });
    const groupRef = pdfDoc.context.register(groupForm);
    contentText = `q\n/GSO gs\n/CloudGroup Do\nQ\n`;
    resources = {
      ExtGState: {
        GSO: {
          Type: 'ExtGState',
          CA: objectOpacity,
          ca: objectOpacity,
          ...(multiply ? { BM: 'Multiply' } : {}),
        },
      },
      XObject: { CloudGroup: groupRef },
    };
  }
  const form = pdfDoc.context.flateStream(contentText, {
    Type: 'XObject',
    Subtype: 'Form',
    FormType: 1,
    BBox: bbox,
    ...(matrix ? { Matrix: matrix } : {}),
    Resources: resources,
  });
  const ref = pdfDoc.context.register(form);

  // /Rect = page box of the appearance box rotated about the shape's pivot
  // (the AABB size is rotation-pivot independent, so it matches the viewer's
  // transformed /BBox exactly and the fit reduces to a translation).
  const toWorld = (point) => {
    const rotated = rotateAppPoint(point, geometry.pivot, angle);
    return { x: rotated.x + geometry.origin.x, y: rotated.y + geometry.origin.y };
  };
  const corners = [
    { x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY },
  ].map(toWorld);
  const cornerBox = linearBoundsOfPoints(corners);
  const rect = [
    cornerBox.minX,
    pageHeight - cornerBox.maxY,
    cornerBox.maxX,
    pageHeight - cornerBox.minY,
  ];

  // /RD: [left, top, right, bottom] inset from the appearance box to the base
  // rectangle / ellipse box, in the local frame.
  let rd = null;
  if (geometry.kind === 'rectangle' || geometry.kind === 'ellipse') {
    const baseBox = linearBoundsOfPoints(geometry.points)
      || { minX: box.minX, minY: box.minY, maxX: box.maxX, maxY: box.maxY };
    rd = [
      baseBox.minX - box.minX,
      baseBox.minY - box.minY,
      box.maxX - baseBox.maxX,
      box.maxY - baseBox.maxY,
    ].map((value) => Math.max(0, value));
  }

  return {
    ref,
    rect,
    rd,
    strokeAlpha,
    vertices: geometry.points.map(toWorld),
    matrix,
    bbox,
    content: contentText,
  };
};

/**
 * Stamp a cloud annotation dict with its /AP, the matching /Rect (+ /RD, /CA)
 * and, for polygons/polylines, /Vertices from the same resolved geometry.
 * Returns the appearance (or null when the object is not a paintable cloud).
 */
const applyCloudAppearanceToDict = (pdfDoc, annotationDict, fabricObj, pageHeight) => {
  const appearance = buildCloudAppearance(pdfDoc, fabricObj, pageHeight);
  if (!appearance) return null;
  annotationDict.AP = pdfDoc.context.obj({ N: appearance.ref });
  annotationDict.Rect = appearance.rect;
  annotationDict.CA = appearance.strokeAlpha;
  if (appearance.rd) annotationDict.RD = appearance.rd;
  if (annotationDict.Vertices) {
    annotationDict.Vertices = appearance.vertices
      .flatMap((point) => [point.x, pageHeight - point.y])
      .map((value) => PDFNumber.of(value));
  }
  return appearance;
};

// ---------------------------------------------------------------------------
// Plain-shape /AP /N (2026-09-09).
//
// Before this, only clouds, counters, ink and the tilted-ellipse writer shipped
// an appearance stream: a plain /Square, /Circle, /Polygon, /PolyLine, /Line or
// /FreeText went out as a bare dict and left the drawing to the viewer. Every
// PDF viewer is ALLOWED to do that (PDF 32000-1 12.5.5 lets a conforming reader
// synthesise an appearance), but most do not: macOS Quick Look / Quartz drew
// NOTHING at all, and poppler synthesised its own inset box (measured 2.12pt
// Hausdorff off a 3pt rect). The annotated export therefore looked empty in
// Preview while the flattened print was right.
//
// The appearance is the PRINT FLATTENER'S OWN OUTPUT, not a second drawing of
// the same shape: the object is drawn onto a scratch page with
// drawFlattenedObject and that page's operators become the form's content. One
// drawing routine, so /AP and the flattened print can never drift, and every
// fix to one is a fix to both.
//
// FRAME: the writers author a virtual page (viewport-sized, y flipped around
// pageHeight); the form's /BBox is written in that same space with an identity
// /Matrix, and /Rect is set to the same box, so the viewer's BBox -> Rect fit
// (12.5.5) is the identity and the page-frame remap at the end of the export
// (remapAnnotationRefToPageFrame) moves the /Rect and composes the /Matrix
// together.
//
// /RD: /BBox has to include the stroke's outer half (a clipped BBox would eat
// half the outline), so /Rect is the padded appearance box and /RD carries the
// inset back to the base rectangle / circle / text box - the same convention
// the cloud writer already uses, and the one the importer reads.
//
// Alpha stays baked in the stream's ExtGState (the flattener already does it);
// no /CA is added, so a viewer never multiplies the alpha twice.
// ---------------------------------------------------------------------------

// A hair beyond the geometric half-stroke: rasterisers round a stroke edge
// outward and a clipped BBox shows as a shaved outline.
const PLAIN_APPEARANCE_EXTRA_PAD = 0.25;

const plainAppearanceStrokeWidth = (obj) => {
  const stroke = resolvedPdfPaint(obj?.stroke, '#000000');
  return stroke ? Math.max(0, Number(obj?.strokeWidth) || 1) : 0;
};

// Worst-case outward reach of a miter join at one vertex (PDF 32000-1 8.4.3.5:
// a miter longer than the miter limit - default 10 - is bevelled back to the
// half width). pdf-lib's drawSvgPath sets no join, so PDF's miter default is
// what polygons and polylines get.
const miterJoinExtent = (prev, point, next, strokeWidth) => {
  const half = strokeWidth / 2;
  const inX = point.x - prev.x; const inY = point.y - prev.y;
  const outX = next.x - point.x; const outY = next.y - point.y;
  const inLength = Math.hypot(inX, inY);
  const outLength = Math.hypot(outX, outY);
  if (!(inLength > 0) || !(outLength > 0)) return half;
  // Angle between the two segments AT the vertex (both pointing away from it).
  const cosTheta = Math.max(-1, Math.min(1, (
    (-inX / inLength) * (outX / outLength) + (-inY / inLength) * (outY / outLength)
  )));
  const halfTheta = Math.acos(cosTheta) / 2;
  const sinHalf = Math.sin(halfTheta);
  if (!(sinHalf > 1e-6)) return half * 10; // straight-back spike: miter limit
  const miter = half / sinHalf;
  return miter > half * 10 ? half : miter;
};

const polyJoinPad = (points, strokeWidth, closed) => {
  let pad = strokeWidth / 2;
  const count = points.length;
  if (count < 3) return pad;
  const first = closed ? 0 : 1;
  const last = closed ? count - 1 : count - 2;
  for (let index = first; index <= last; index += 1) {
    const prev = points[(index - 1 + count) % count];
    const next = points[(index + 1) % count];
    pad = Math.max(pad, miterJoinExtent(prev, points[index], next, strokeWidth));
  }
  return pad;
};

// How far an arrowhead reaches past the point it sits on. buildArrowheadRenderSpec
// sizes every style off max(8, strokeWidth * 3); the solid/open triangle is the
// longest (2/3 of that beyond the tip). One generous number covers all nine.
const lineEndingPad = (obj, strokeWidth) => {
  const { startStyle, endStyle, geometry } = resolveLineEndingStyles(obj);
  if (startStyle === ARROWHEAD_STYLES.NONE && endStyle === ARROWHEAD_STYLES.NONE) return 0;
  // Drawboard's heads (Nightly 'line-endings') scale with the width alone.
  if (geometry === LINE_ENDING_SET_DRAWBOARD) return DRAWBOARD_HEAD_REACH * strokeWidth + strokeWidth;
  return Math.max(8, strokeWidth * 3) + strokeWidth;
};

const inflateAppBounds = (bounds, pad) => ({
  minX: bounds.minX - pad,
  minY: bounds.minY - pad,
  maxX: bounds.maxX + pad,
  maxY: bounds.maxY + pad,
});

/**
 * w43: the app-space box an UN-ROTATED cloud stand-in's ink reaches (crowns
 * plus half the ink width), for growing a text box's or a callout text part's
 * appearance box around a clouded border. Null when it is not a cloud.
 */
const cloudStandInAppBounds = (standIn) => {
  if (!standIn || !resolveAnnotationCloudSpec(standIn)) return null;
  const geometry = resolveCloudAnnotationGeometry({ ...standIn, angle: 0 });
  const local = geometry ? cloudOutlineBounds(geometry) : null;
  if (!local) return null;
  const pad = (Number(geometry.strokeWidth) || 0) / 2 + PLAIN_APPEARANCE_EXTRA_PAD + 0.5;
  return {
    minX: geometry.origin.x + local.left - pad,
    minY: geometry.origin.y + local.top - pad,
    maxX: geometry.origin.x + local.left + local.width + pad,
    maxY: geometry.origin.y + local.top + local.height + pad,
  };
};

const unionAppBounds = (a, b) => {
  if (!a) return b;
  if (!b) return a;
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
};

const boundsOfPoints = (points, pad) => {
  // Linear, not `Math.min(...xs)`: an ink stroke or a many-vertex polygon can
  // carry more points than a spread can push onto the call stack.
  const box = linearBoundsOfPoints(points, { coerce: true });
  if (!box) return null;
  return {
    minX: box.minX - pad,
    minY: box.minY - pad,
    maxX: box.maxX + pad,
    maxY: box.maxY + pad,
  };
};

/**
 * The app-space (y-down) box the flattener's ink for `obj` fits inside, plus
 * the box of the shape's BASE geometry (what /RD must point back to).
 * Returns null for a shape this appearance path does not handle.
 */
// Nightly 'measure-plus': a measurement's reading pill and side captions are
// part of its appearance box too.
const plainAppearanceGeometry = (obj, fonts = null, pageSize = null) => {
  const geometry = plainAppearanceInkGeometry(obj, fonts, pageSize);
  if (!geometry?.bounds) return geometry;
  const readings = measureReadingCorners(obj);
  return readings.length
    ? { ...geometry, bounds: unionAppBounds(geometry.bounds, boundsOfPoints(readings, 1)) }
    : geometry;
};

const plainAppearanceInkGeometry = (obj, fonts = null, pageSize = null) => {
  const type = String(obj?.type || '').toLowerCase();
  const strokeWidth = plainAppearanceStrokeWidth(obj);
  const halfStroke = strokeWidth / 2 + PLAIN_APPEARANCE_EXTRA_PAD;
  const scaleX = Math.abs(Number(obj?.scaleX ?? 1) || 1);
  const scaleY = Math.abs(Number(obj?.scaleY ?? 1) || 1);
  const left = getObjNumber(obj, 'left');
  const top = getObjNumber(obj, 'top');
  if (type === 'rect') {
    const width = Math.max(0, getObjNumber(obj, 'width') * scaleX);
    const height = Math.max(0, getObjNumber(obj, 'height') * scaleY);
    if (!(width > 0 && height > 0)) return null;
    const base = { minX: left, minY: top, maxX: left + width, maxY: top + height };
    return { base, bounds: inflateAppBounds(base, halfStroke) };
  }
  if (type === 'circle' || type === 'ellipse') {
    const radius = Number(obj?.radius) || Math.max(
      getObjNumber(obj, 'width') * scaleX,
      getObjNumber(obj, 'height') * scaleY,
    ) / 2 || 10;
    const xRadius = (Number(obj?.rx) || radius) * scaleX;
    const yRadius = (Number(obj?.ry) || radius) * scaleY;
    if (!(xRadius > 0 && yRadius > 0)) return null;
    const base = {
      minX: left, minY: top, maxX: left + xRadius * 2, maxY: top + yRadius * 2,
    };
    return { base, bounds: inflateAppBounds(base, halfStroke) };
  }
  if (type === 'polygon' || type === 'polyline') {
    const points = fabricPolygonWorldPoints(obj);
    if (points.length < (type === 'polygon' ? 3 : 2)) return null;
    const base = boundsOfPoints(points, 0);
    const pad = polyJoinPad(points, strokeWidth, type === 'polygon')
      + PLAIN_APPEARANCE_EXTRA_PAD
      + (type === 'polyline' ? lineEndingPad(obj, strokeWidth) : 0);
    return { base, bounds: boundsOfPoints(points, pad) };
  }
  if (type === 'line') {
    const dim = dimensionWorldLayout(obj, { fonts, pageSize });
    if (dim) {
      const line = resolveLineWorldGeometry(obj);
      const inked = [
        ...dim.extensions.flat(), ...dim.segments.flat(), ...dim.chevrons.flat(), ...(dim.elbow || []),
      ];
      const base = boundsOfPoints([{ x: line.x1, y: line.y1 }, { x: line.x2, y: line.y2 }, ...inked], 0);
      const bounds = boundsOfPoints([...inked, ...dimensionCaptionCorners(dim)], strokeWidth / 2 + PLAIN_APPEARANCE_EXTRA_PAD);
      return { base, bounds };
    }
    const line = resolveLineWorldGeometry(obj);
    const points = [
      { x: line.x1, y: line.y1 },
      { x: line.x2, y: line.y2 },
    ];
    const midpoint = line.midpoint;
    if (midpoint) {
      // The bezier control point reaches twice as far from the chord as the
      // midpoint the user dragged (buildCurvedLineBody's quadratic).
      points.push({
        x: 2 * Number(midpoint.x) - (points[0].x + points[1].x) / 2,
        y: 2 * Number(midpoint.y) - (points[0].y + points[1].y) / 2,
      });
    }
    const base = boundsOfPoints(points, 0);
    const pad = Math.max(strokeWidth / 2, lineEndingPad(obj, strokeWidth))
      + PLAIN_APPEARANCE_EXTRA_PAD;
    return { base, bounds: boundsOfPoints(points, pad) };
  }
  if (type === 'textbox' || type === 'text' || type === 'i-text') {
    const width = Math.max(1, getObjNumber(obj, 'width', 200));
    const height = Math.max(1, getObjNumber(obj, 'height', Number(obj?.fontSize) || 14));
    const fontSize = Math.max(4, Number(obj?.fontSize) || 12);
    const base = { minX: left, minY: top, maxX: left + width, maxY: top + height };
    // The last baseline can sit a descender below the box on a large font
    // (drawFlattenedText only caps the LINE COUNT), so the appearance box
    // keeps a third of an em of room on every side - then is grown to hold
    // whatever the glyphs REALLY reach, which for a box narrower than one
    // glyph is well past that allowance. See flattenedTextInkBounds.
    // w43: a clouded border's crowns bulge past the box; the appearance box
    // grows to hold them (the /RD still points back to the drawn box).
    const cloudBounds = cloudStandInAppBounds(textboxCloudStandIn(
      { ...obj, angle: 0 },
      { left, top, width, height },
    ));
    return {
      base,
      bounds: unionAppBounds(boundsWithFlattenedTextInk(
        inflateAppBounds(base, halfStroke + fontSize * 0.35 + 1),
        obj,
        fonts,
      ), cloudBounds),
    };
  }
  return null;
};

/**
 * Run `draw` (a print-flattener call, or several) onto a throwaway page and
 * wrap the resulting operators in an /AP /N form whose /BBox is `bounds`.
 * Returns null (and changes nothing) when the draw paints no ink or anything
 * goes wrong - the caller then keeps its plain, appearance-less dict.
 *
 * `draw` receives the scratch page and returns how many pieces it painted.
 * Taking a CALLBACK rather than one fabric object is what lets a COMPOSITE -
 * a callout's arrow leader plus its head, its text box plus the glyphs inside
 * it - become one appearance stream drawn by exactly the code the print runs.
 */
const buildFlattenedAppearanceForm = (pdfDoc, pageHeight, bounds, draw) => {
  if (!bounds || ![bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].every(Number.isFinite)) {
    return null;
  }
  let scratch = null;
  try {
    // The size is irrelevant: every draw helper writes ABSOLUTE page
    // coordinates (y flipped around the pageHeight passed in) and pdf-lib
    // never clips to the page box. The form's /BBox is the real frame.
    scratch = pdfDoc.addPage([1, 1]);
    const drawn = draw(scratch);
    if (!drawn) return null;
    const content = scratch.contentStream ? scratch.contentStream.getContentsString() : '';
    if (!content.trim()) return null;
    const resources = typeof scratch.node.Resources === 'function' ? scratch.node.Resources() : null;
    const bbox = [
      bounds.minX,
      pageHeight - bounds.maxY,
      bounds.maxX,
      pageHeight - bounds.minY,
    ];
    const appearance = pdfDoc.context.flateStream(content, {
      Type: 'XObject',
      Subtype: 'Form',
      FormType: 1,
      BBox: bbox,
      ...(resources ? { Resources: resources } : {}),
    });
    return { ref: pdfDoc.context.register(appearance), rect: bbox };
  } catch (error) {
    console.warn('Failed to build flattened appearance stream:', error);
    return null;
  } finally {
    if (scratch) {
      try {
        const index = pdfDoc.getPages().indexOf(scratch);
        if (index >= 0) pdfDoc.removePage(index);
        if (scratch.contentStreamRef) pdfDoc.context.delete(scratch.contentStreamRef);
        pdfDoc.context.delete(scratch.ref);
      } catch { /* the scratch page is already gone from the tree */ }
    }
  }
};

/**
 * The single-fabric-object case of buildFlattenedAppearanceForm: the shape the
 * plain writers hand to the flattener.
 */
const buildFlattenedShapeAppearance = (pdfDoc, fabricObj, pageHeight, bounds, fonts, pageSize = null) => (
  buildFlattenedAppearanceForm(pdfDoc, pageHeight, bounds, (scratch) => (
    drawFlattenedObject(scratch, fabricObj, pageHeight, fonts || {}, { x: 0, y: 0 }, new Map(), pageSize)
  ))
);

/**
 * Put a /Matrix on a form built by buildFlattenedShapeAppearance. Returns
 * false when the ref is not a stream we can touch, so the caller can fall
 * back to shipping no appearance at all rather than a mis-placed one.
 */
const appearanceFormSetMatrix = (pdfDoc, ref, matrix) => {
  try {
    const form = pdfDoc.context.lookup(ref);
    if (!form?.dict?.set) return false;
    form.dict.set(PDFName.of('Matrix'), pdfDoc.context.obj(matrix));
    return true;
  } catch {
    return false;
  }
};

/**
 * Give `annotationDict` the flattener-built /AP (plus the matching /Rect and,
 * when the subtype's geometry lives in /Rect, /RD). No-op when the shape
 * already has an appearance (cloud, counter, ink) or cannot be drawn.
 *
 * @returns {boolean} whether an appearance was attached
 */
const applyPlainShapeAppearanceToDict = (pdfDoc, annotationDict, fabricObj, pageHeight, options = {}) => {
  if (annotationDict.AP) return false;
  const type = String(fabricObj?.type || '').toLowerCase();
  // 2026-09-10 (tilted plain shapes): a /Square and a /FreeText carry their
  // geometry in /Rect, which is axis-aligned by definition, so a tilted one
  // used to ship with NO appearance at all and every viewer drew it upright.
  // Give it the same shape the cloud and ellipse writers use: the appearance
  // is drawn UN-ROTATED (the object with `angle` stripped, which is exactly
  // what drawFlattenedRect / drawFlattenedText paint at angle 0), the tilt
  // lives in the form's /Matrix as a rotation about the box centre, and /Rect
  // is the page box of the four rotated /BBox corners - so /Rect and the
  // transformed /BBox agree and the fit stays a pure translation. /RD records
  // the appearance pad in that un-rotated frame, which is where the importer
  // reads it back (convertSquareToFabricRect / convertFreeTextToFabricTextbox
  // recover the angle from /Matrix and the size from /BBox less /RD).
  // Only these two families need it: polygon, polyline and line resolve their
  // own world points with the angle already folded in, so their flattened ink
  // is already tilted in page space.
  const tiltable = type === 'rect' || type === 'textbox' || type === 'text' || type === 'i-text';
  const angle = tiltable ? (Number(fabricObj?.angle) || 0) : 0;
  const drawObject = angle ? { ...fabricObj, angle: 0 } : fabricObj;
  const geometry = plainAppearanceGeometry(drawObject, options.fonts || null, options.pageSize || null);
  if (!geometry || !geometry.bounds || !geometry.base) return false;
  // Text needs real embedded fonts; without them the flattener cannot draw a
  // glyph, so leave the bare /FreeText (its /DA) rather than an empty form.
  const isText = ['textbox', 'text', 'i-text'].includes(type);
  if (isText && !options.fonts?.regular) return false;
  const appearance = buildFlattenedShapeAppearance(
    pdfDoc,
    drawObject,
    pageHeight,
    geometry.bounds,
    options.fonts,
    options.pageSize || null,
  );
  if (!appearance) return false;
  if (angle) {
    // fabric `angle` is screen-clockwise in y-down space; the same visual tilt
    // is a CCW rotation by -angle in PDF's y-up space (see
    // createEllipseAnnotation's GOTCHA). The pivot is the BASE box centre -
    // the pivot drawFlattenedRect / drawFlattenedText rotate about - which is
    // also the centre of the symmetric appearance box.
    const theta = (-angle * Math.PI) / 180;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const centerX = (geometry.base.minX + geometry.base.maxX) / 2;
    const centerY = pageHeight - (geometry.base.minY + geometry.base.maxY) / 2;
    if (!appearanceFormSetMatrix(pdfDoc, appearance.ref, [
      cos, sin, -sin, cos,
      centerX - centerX * cos + centerY * sin,
      centerY - centerX * sin - centerY * cos,
    ])) return false;
    const box = appearance.rect;
    const corners = [
      [box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]],
    ].map(([x, y]) => ({
      x: centerX + (x - centerX) * cos - (y - centerY) * sin,
      y: centerY + (x - centerX) * sin + (y - centerY) * cos,
    }));
    const xs = corners.map((point) => point.x);
    const ys = corners.map((point) => point.y);
    annotationDict.AP = pdfDoc.context.obj({ N: appearance.ref });
    annotationDict.Rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    if (options.writeRectangleDifferences) {
      // In the UN-ROTATED /BBox frame, which is where a tilted shape's inset
      // is meaningful at all (PDF 32000 12.5.6.8 assumes an upright box).
      annotationDict.RD = [
        Math.max(0, geometry.base.minX - box[0]),
        Math.max(0, box[3] - (pageHeight - geometry.base.minY)),
        Math.max(0, box[2] - geometry.base.maxX),
        Math.max(0, (pageHeight - geometry.base.maxY) - box[1]),
      ];
    }
    return true;
  }
  annotationDict.AP = pdfDoc.context.obj({ N: appearance.ref });
  annotationDict.Rect = appearance.rect;
  if (options.writeRectangleDifferences) {
    // /RD [left, top, right, bottom]: the inset from the padded appearance box
    // back to the base shape, in the writers' page frame (y-up), which is what
    // the spec means whenever the shape is not tilted.
    const baseRect = [
      geometry.base.minX,
      pageHeight - geometry.base.maxY,
      geometry.base.maxX,
      pageHeight - geometry.base.minY,
    ];
    annotationDict.RD = [
      Math.max(0, baseRect[0] - appearance.rect[0]),
      Math.max(0, appearance.rect[3] - baseRect[3]),
      Math.max(0, appearance.rect[2] - baseRect[2]),
      Math.max(0, baseRect[1] - appearance.rect[1]),
    ];
  }
  return true;
};

/**
 * w52 (2026-09-28): an EDITED imported stamp (the image proxy the app paints
 * in place of a native /Stamp) is written back as a /Stamp whose /AP is the
 * print flattener's own drawing of that image - the same routine
 * savePDFWithFlattenedRegularAnnotationsForPrint runs, so export and print
 * paint the stamp identically. Before this the export plan skipped image
 * proxies as 'unsupported-type', so a moved / resized stamp never reached the
 * exported file (and its stale native original stayed at the old spot).
 *
 * The rotation is drawn INTO the form (drawFlattenedObject rotates the image
 * about its centre), the /BBox is the rotated box's page bounds and the
 * /Matrix is identity - a re-import renders this /AP like any third-party
 * stamp. No app metadata is written: a stamp proxy is rebuilt from its /AP on
 * import, never from fabric geometry.
 */
const createStampAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const stampImages = options.stampImages;
    const source = fabricObj?.src || fabricObj?.dataUrl;
    // A library symbol (KAL-407) draws from its own paths, not an embedded PNG.
    if (!isSymbolStamp(fabricObj) && !stampImages?.get?.(source)) return null;
    const left = getObjNumber(fabricObj, 'left');
    const top = getObjNumber(fabricObj, 'top');
    const width = Math.max(0, getObjNumber(fabricObj, 'width') * Math.abs(Number(fabricObj?.scaleX ?? 1) || 1));
    const height = Math.max(0, getObjNumber(fabricObj, 'height') * Math.abs(Number(fabricObj?.scaleY ?? 1) || 1));
    if (!(width > 0 && height > 0)) return null;
    const angle = fabricObj?.data?.pdfStampAppearanceRotationBaked === true
      ? 0
      : Number(fabricObj?.angle) || 0;
    const centerX = left + width / 2;
    const centerY = top + height / 2;
    const radians = (angle * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({
      x: centerX + (sx * width / 2) * cos - (sy * height / 2) * sin,
      y: centerY + (sx * width / 2) * sin + (sy * height / 2) * cos,
    }));
    const bounds = boundsOfPoints(corners, PLAIN_APPEARANCE_EXTRA_PAD);
    const appearance = buildFlattenedAppearanceForm(pdfDoc, pageHeight, bounds, (scratch) => (
      drawFlattenedObject(scratch, fabricObj, pageHeight, {}, { x: 0, y: 0 }, stampImages)
    ));
    if (!appearance) return null;
    const annotationDict = {
      Type: 'Annot',
      Subtype: 'Stamp',
      Rect: appearance.rect,
      F: 4,
      Contents: pdfTextString(''),
      AP: pdfDoc.context.obj({ N: appearance.ref }),
      P: page.ref,
    };
    // Same app metadata (NM name + SurveyApp data) every other writer adds,
    // so a re-import recognises the stamp as this app's mark (review
    // 2026-09-28: without it a round trip could bring it back twice).
    applyAppAnnotationMetadataToDict(annotationDict, options);
    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating stamp annotation:', e);
    return null;
  }
};

/**
 * Embed each imported-stamp PNG once per document (keyed by its data URL) -
 * the lookup drawFlattenedObject draws stamp proxies from. Shared by print
 * and export so both embed the same bytes the same way.
 */
const embedStampProxyImages = async (pdfDoc, objects, purpose) => {
  const stampImages = new Map();
  for (const obj of objects) {
    if (!isPdfStampProxy(obj)) continue;
    const source = obj.src || obj.dataUrl;
    if (stampImages.has(source)) continue;
    const pngBytes = pngDataUrlToBytes(source);
    // Nightly 'insert-image': a placed photo is kept as a JPEG.
    const jpegBytes = pngBytes ? null : jpegDataUrlToBytes(source);
    if (!pngBytes && !jpegBytes) continue;
    try {
      stampImages.set(source, pngBytes ? await pdfDoc.embedPng(pngBytes) : await pdfDoc.embedJpg(jpegBytes));
    } catch (error) {
      console.warn(`Failed to embed imported stamp PNG for ${purpose}:`, error);
    }
  }
  return stampImages;
};

/**
 * Create Square annotation (rectangle)
 */
const createSquareAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const color = hexToRGB(fabricObj.stroke || '#000000');
    const fillColor = visibleFillRGB(fabricObj);

    const left = fabricObj.left || 0;
    const top = fabricObj.top || 0;
    const width = fabricObj.width || 0;
    const height = fabricObj.height || 0;

    // Calculate bounds (flip Y for PDF coordinate system)
    const minX = left;
    const minY = pageHeight - (top + height);
    const maxX = left + width;
    const maxY = pageHeight - top;

    const annotationDict = {
      Type: 'Annot',
      Subtype: 'Square',
      Rect: [minX, minY, maxX, maxY],
      C: [color.red, color.green, color.blue],
      Border: [0, 0, fabricObj.strokeWidth || 1],
      Contents: pdfTextString(''),
      P: page.ref,
    };

    // Add fill color if present
    if (fillColor && fabricObj.fill !== 'transparent') {
      annotationDict.IC = [fillColor.red, fillColor.green, fillColor.blue];
    }

    if (applyCloudBorderEffectToDict(pdfDoc, annotationDict, fabricObj)) {
      // A cloud rect paints its own scallops (see buildCloudAppearance); the
      // /Rect grows to the appearance box and /RD keeps the base rectangle.
      applyCloudAppearanceToDict(pdfDoc, annotationDict, fabricObj, pageHeight);
    } else {
      // Plain rectangle: ship the flattener's own drawing so Quick Look /
      // Quartz and poppler paint what the app paints. A TILTED rect gets the
      // same drawing un-rotated with the tilt in the form's /Matrix and /Rect
      // grown to the rotated box (2026-09-10) - before that it exported with
      // no appearance at all and every viewer showed it upright.
      applyPlainShapeAppearanceToDict(pdfDoc, annotationDict, fabricObj, pageHeight, {
        writeRectangleDifferences: true,
        fonts: options.flattenFonts,
      });
    }

    applyAppAnnotationMetadataToDict(annotationDict, options);

    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating square annotation:', e);
    return null;
  }
};

/**
 * Create Circle annotation (ellipse)
 */
const createCircleAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const color = hexToRGB(fabricObj.stroke || '#000000');
    const fillColor = visibleFillRGB(fabricObj);
    const counterMetadataJson = options.counterMetadataJson || null;
    const counterMetadata = options.counterMetadata || null;

    const left = fabricObj.left || 0;
    const top = fabricObj.top || 0;
    const radius = fabricObj.radius || 10;

    // Calculate bounds (flip Y for PDF coordinate system)
    const minX = left;
    const minY = pageHeight - (top + radius * 2);
    const maxX = left + radius * 2;
    const maxY = pageHeight - top;

    let counterAppearance = null;
    let counterRect = null;
    if (counterMetadataJson) {
      // Native /Circle viewers only paint the round body. Counters need an
      // explicit /AP stream so Preview/Acrobat also show the pin nub and the
      // centered number instead of a plain, unlabeled dot.
      const pointerAngle = Number(fabricObj?.data?.pointerAngle ?? 225);
      const angle = (pointerAngle * Math.PI) / 180;
      const tipDistance = radius + radius * 0.5;
      const centerX = left + radius;
      const centerY = top + radius;
      const tipX = centerX + Math.cos(angle) * tipDistance;
      const tipY = centerY + Math.sin(angle) * tipDistance;
      const tangentHalfAngle = Math.acos(radius / tipDistance);
      const t1x = centerX + Math.cos(angle + tangentHalfAngle) * radius;
      const t1y = centerY + Math.sin(angle + tangentHalfAngle) * radius;
      const t2x = centerX + Math.cos(angle - tangentHalfAngle) * radius;
      const t2y = centerY + Math.sin(angle - tangentHalfAngle) * radius;
      const pad = 1;
      const appMinX = Math.min(left, tipX) - pad;
      const appMaxX = Math.max(left + radius * 2, tipX) + pad;
      const appMinY = Math.min(top, tipY) - pad;
      const appMaxY = Math.max(top + radius * 2, tipY) + pad;
      const formWidth = appMaxX - appMinX;
      const formHeight = appMaxY - appMinY;
      const toX = (x) => x - appMinX;
      const toY = (y) => appMaxY - y;
      const cx = toX(centerX);
      const cy = toY(centerY);
      const k = 0.551784;
      const kr = k * radius;
      const n = pdfNumberText;
      const bodyColor = fillColor || color;
      const numberColor = hexToRGB(fabricObj?.data?.numberColor || '#ffffff');
      const label = String(counterMetadata?.displayNumber ?? counterMetadata?.number ?? '');
      const escapedLabel = label.replace(/([\\()])/g, '\\$1');
      const labelLayout = getCounterLabelLayout(radius, label);
      let fontSize = labelLayout.fontSize;
      // /F1 is Helvetica Bold; numeric glyphs are 0.556em wide. Keep an exact
      // appearance-stream guard in addition to the shared conservative layout.
      let approximateTextWidth = label.length * fontSize * 0.556;
      if (approximateTextWidth > labelLayout.maxWidth && approximateTextWidth > 0) {
        fontSize *= labelLayout.maxWidth / approximateTextWidth;
        approximateTextWidth = label.length * fontSize * 0.556;
      }
      const textX = cx - approximateTextWidth / 2;
      const textY = cy - fontSize * 0.34;
      const content = [
        'q',
        `${n(bodyColor.red)} ${n(bodyColor.green)} ${n(bodyColor.blue)} rg`,
        `${n(toX(tipX))} ${n(toY(tipY))} m`,
        `${n(toX(t1x))} ${n(toY(t1y))} l`,
        `${n(toX(t2x))} ${n(toY(t2y))} l h f`,
        `${n(cx + radius)} ${n(cy)} m`,
        `${n(cx + radius)} ${n(cy + kr)} ${n(cx + kr)} ${n(cy + radius)} ${n(cx)} ${n(cy + radius)} c`,
        `${n(cx - kr)} ${n(cy + radius)} ${n(cx - radius)} ${n(cy + kr)} ${n(cx - radius)} ${n(cy)} c`,
        `${n(cx - radius)} ${n(cy - kr)} ${n(cx - kr)} ${n(cy - radius)} ${n(cx)} ${n(cy - radius)} c`,
        `${n(cx + kr)} ${n(cy - radius)} ${n(cx + radius)} ${n(cy - kr)} ${n(cx + radius)} ${n(cy)} c h f`,
        'BT',
        `/F1 ${n(fontSize)} Tf`,
        `${n(numberColor.red)} ${n(numberColor.green)} ${n(numberColor.blue)} rg`,
        `1 0 0 1 ${n(textX)} ${n(textY)} Tm`,
        `(${escapedLabel}) Tj`,
        'ET',
        'Q',
      ];
      const fontRef = pdfDoc.context.register(pdfDoc.context.obj({
        Type: 'Font',
        Subtype: 'Type1',
        BaseFont: 'Helvetica-Bold',
        Encoding: 'WinAnsiEncoding',
      }));
      const appearance = pdfDoc.context.flateStream(`${content.join('\n')}\n`, {
        Type: 'XObject',
        Subtype: 'Form',
        FormType: 1,
        BBox: [0, 0, formWidth, formHeight],
        Resources: { Font: { F1: fontRef } },
      });
      const appearanceRef = pdfDoc.context.register(appearance);
      counterAppearance = pdfDoc.context.obj({ N: appearanceRef });
      counterRect = [appMinX, pageHeight - appMaxY, appMaxX, pageHeight - appMinY];
    }

    const annotationDict = {
      Type: 'Annot',
      Subtype: 'Circle',
      Rect: counterRect || [minX, minY, maxX, maxY],
      C: [color.red, color.green, color.blue],
      Border: [0, 0, counterAppearance ? 0 : (fabricObj.strokeWidth || 1)],
      ...(counterAppearance ? { AP: counterAppearance } : {}),
      Contents: pdfTextString(''),
      P: page.ref,
    };

    if (counterMetadataJson) {
      annotationDict.NM = pdfTextString(counterMetadata?.id || fabricObj.data?.id || fabricObj.id || `counter-${Date.now()}`);
      annotationDict.Subj = pdfTextString(PDF_COUNTER_SUBJECT);
      annotationDict.Contents = pdfTextString(String(counterMetadata?.displayNumber ?? counterMetadata?.number ?? ''));
      annotationDict[PDF_COUNTER_METADATA_KEY] = pdfTextString(counterMetadataJson);
    } else {
      applyAppAnnotationMetadataToDict(annotationDict, options);
    }

    // Add fill color if present
    if (fillColor && fabricObj.fill !== 'transparent') {
      annotationDict.IC = [fillColor.red, fillColor.green, fillColor.blue];
    }

    if (applyCloudBorderEffectToDict(pdfDoc, annotationDict, fabricObj)) {
      // Counters never resolve as clouds, so this only ever replaces the
      // viewer-drawn oval of a plain /Circle with the engine's scallops.
      applyCloudAppearanceToDict(pdfDoc, annotationDict, fabricObj, pageHeight);
    } else if (!counterAppearance) {
      // Plain circle: the flattener's own oval, so Quartz/poppler stop
      // guessing. (The counter above already ships its pin appearance.)
      applyPlainShapeAppearanceToDict(pdfDoc, annotationDict, fabricObj, pageHeight, {
        writeRectangleDifferences: true,
        fonts: options.flattenFonts,
      });
    }

    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating circle annotation:', e);
    return null;
  }
};

/**
 * Create Circle annotation from a rotated ellipse ('ellipse' fabric type —
 * produced by importing a tilted Circle annotation whose rotation lives in
 * the /AP appearance matrix, see pdfAnnotationImporter's
 * computeAppearanceRotationTransform). This writer is that importer's exact
 * inverse: /Rect gets the axis-aligned bounds of the ROTATED ellipse, while
 * the /AP /N form keeps the UN-rotated oblong dims in /BBox and the tilt in
 * /Matrix — so Drawboard/Acrobat and our own re-import all reconstruct the
 * same tilted shape.
 *
 * GOTCHA (rotation sign + origin): fabric's `angle` is screen-CLOCKWISE in a
 * y-down frame; the /AP /Matrix rotation is CCW in PDF's y-up frame — the
 * SAME visual tilt, so matrixTheta = -fabricAngle (the importer recovers
 * fabricAngleDeg = -atan2(b, a)). The form's content stream draws in y-up
 * form space inside /BBox, so there is NO getPdfY flip inside the stream;
 * only /Rect is built in flipped page coordinates. Do not "fix" either sign.
 */
const createEllipseAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const rx = Math.abs(Number(fabricObj.rx) || 0) * Math.abs(Number(fabricObj.scaleX) || 1);
    const ry = Math.abs(Number(fabricObj.ry) || 0) * Math.abs(Number(fabricObj.scaleY) || 1);
    if (rx <= 0 || ry <= 0) return null;

    const left = Number(fabricObj.left) || 0;
    const top = Number(fabricObj.top) || 0;
    // Import set left = centerX - rx / top = centerY - ry, so the center is
    // recovered the same way regardless of tilt.
    const centerX = left + rx;
    const centerY = top + ry;
    const theta = (-(Number(fabricObj.angle) || 0) * Math.PI) / 180;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const pdfCenterY = pageHeight - centerY;

    const strokePaint = fabricObj.stroke || '#000000';
    const color = hexToRGB(strokePaint);
    const fillColor = visibleFillRGB(fabricObj);
    const strokeWidth = Number(fabricObj.strokeWidth) || 1;
    const alpha = paintAlpha(strokePaint, fabricObj.opacity);
    // 2026-09-09: the /BBox used to be the EXACT ellipse box, so the outer half
    // of the stroke was clipped away by the form - measured 1.25pt of missing
    // outline (exactly half a 2.5pt stroke) against the flattened print in
    // poppler, cairo and Quartz. Pad the box by that half stroke and record
    // the pad in /RD so a re-import still recovers rx / ry.
    const strokePad = strokePaint && strokePaint !== 'transparent'
      ? strokeWidth / 2 + PLAIN_APPEARANCE_EXTRA_PAD
      : 0;
    const halfW = Math.abs((rx + strokePad) * cos) + Math.abs((ry + strokePad) * sin);
    const halfH = Math.abs((rx + strokePad) * sin) + Math.abs((ry + strokePad) * cos);

    // UX 2026-09-09: a cloud ellipse's /AP paints the engine's scallops
    // (buildCloudAppearance) instead of this plain oval - same /Matrix tilt
    // convention, /Rect grown to the rotated appearance box.
    const cloudAppearance = buildCloudAppearance(pdfDoc, fabricObj, pageHeight);
    let appearanceRef = cloudAppearance?.ref || null;
    if (!appearanceRef) {
      // Un-rotated ellipse (center rx,ry radii rx,ry) as four cubic arcs in
      // form space; the /Matrix applies the tilt.
      const k = 0.551784;
      const kx = k * rx;
      const ky = k * ry;
      const n = pdfNumberText;
      // Owner Test 15 (2026-10-02): the fill keeps ITS OWN alpha (it used to
      // take the border's, so a 40 % border also made the fill 40 %), and
      // under a see-through border the fill stops at the stroke's inner edge
      // - clipped off the stroke band, as the screen masks it.
      const fillAlpha = fillColor ? paintAlpha(fabricObj.fill, fabricObj.opacity) : alpha;
      const knockout = Boolean(fillColor) && shouldKnockOutShapeFill({
        fill: fabricObj.fill,
        stroke: strokePaint,
        strokeWidth,
        opacity: fabricObj.opacity,
      });
      const ellipsePath = [
        `${n(2 * rx)} ${n(ry)} m`,
        `${n(2 * rx)} ${n(ry + ky)} ${n(rx + kx)} ${n(2 * ry)} ${n(rx)} ${n(2 * ry)} c`,
        `${n(rx - kx)} ${n(2 * ry)} 0 ${n(ry + ky)} 0 ${n(ry)} c`,
        `0 ${n(ry - ky)} ${n(rx - kx)} 0 ${n(rx)} 0 c`,
        `${n(rx + kx)} 0 ${n(2 * rx)} ${n(ry - ky)} ${n(2 * rx)} ${n(ry)} c`,
        'h',
      ];
      const content = ['q'];
      if (alpha < 0.99999 || fillAlpha < 0.99999) content.push('/GS0 gs');
      content.push(`${n(color.red)} ${n(color.green)} ${n(color.blue)} RG`);
      if (fillColor) content.push(`${n(fillColor.red)} ${n(fillColor.green)} ${n(fillColor.blue)} rg`);
      content.push(`${n(strokeWidth)} w`);
      const outlineDash = drawnDashArray(fabricObj, strokeWidth);
      if (outlineDash) content.push(`[${outlineDash.map(n).join(' ')}] 0 d`);
      if (isDots(outlineDash)) content.push('1 J');
      if (knockout) {
        // Form space is y-up with the ellipse in [0, 2rx] x [0, 2ry]; the
        // band is symmetric, so the y-down outline maps over unchanged.
        const rings = strokeBandCapsuleRings(
          sampleEllipsePoints({ cx: rx, cy: ry, rx, ry }),
          { closed: true, halfWidth: strokeWidth / 2 },
        );
        const pad = strokeWidth + 2;
        const box = `${n(-pad)} ${n(-pad)} ${n(2 * rx + 2 * pad)} ${n(2 * ry + 2 * pad)} re`;
        content.push('q');
        for (const ring of rings) {
          content.push(box);
          ring.forEach((point, index) => content.push(`${n(point.x)} ${n(point.y)} ${index === 0 ? 'm' : 'l'}`));
          content.push('h', 'W*', 'n');
        }
        content.push(...ellipsePath, 'f', 'Q', ...ellipsePath, 'S', 'Q');
      } else {
        content.push(...ellipsePath, fillColor ? 'B' : 'S', 'Q');
      }

      const resources = {};
      if (alpha < 0.99999 || fillAlpha < 0.99999) {
        resources.ExtGState = { GS0: { Type: 'ExtGState', ca: fillAlpha, CA: alpha } };
      }
      const appearance = pdfDoc.context.flateStream(`${content.join('\n')}\n`, {
        Type: 'XObject',
        Subtype: 'Form',
        FormType: 1,
        // Padded so the outer half of the stroke is not clipped; /RD below
        // records the pad. The rotation pivot stays the ellipse centre, which
        // is the centre of this box too, so /Matrix is unchanged.
        BBox: [-strokePad, -strokePad, 2 * rx + strokePad, 2 * ry + strokePad],
        Matrix: [cos, sin, -sin, cos, 0, 0],
        Resources: resources,
      });
      appearanceRef = pdfDoc.context.register(appearance);
    }

    const annotationDict = {
      Type: 'Annot',
      Subtype: 'Circle',
      Rect: cloudAppearance ? cloudAppearance.rect : [
        centerX - halfW,
        pdfCenterY - halfH,
        centerX + halfW,
        pdfCenterY + halfH,
      ],
      C: [color.red, color.green, color.blue],
      CA: alpha,
      Border: [0, 0, strokeWidth],
      AP: pdfDoc.context.obj({ N: appearanceRef }),
      Contents: pdfTextString(''),
      P: page.ref,
    };
    if (fillColor) {
      annotationDict.IC = [fillColor.red, fillColor.green, fillColor.blue];
    }
    if (cloudAppearance?.rd) {
      annotationDict.RD = cloudAppearance.rd;
    } else if (strokePad > 0) {
      // The pad from the appearance box back to the base ellipse, measured in
      // the un-rotated /BBox frame (the same convention the cloud writer uses
      // for a tilted shape; identical to the spec's page-space definition
      // whenever there is no tilt).
      annotationDict.RD = [strokePad, strokePad, strokePad, strokePad];
    }
    applyCloudBorderEffectToDict(pdfDoc, annotationDict, fabricObj);
    applyAppAnnotationMetadataToDict(annotationDict, options);

    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating ellipse annotation:', e);
    return null;
  }
};

// UX 2026-07-17 (subtype-preserving export for edited imports): an imported
// Highlight / Text (sticky note) / Caret is proxied in-app as a plain rect or
// polyline, so an EDITED copy used to collapse through the fabric-type switch
// into /Square or /PolyLine — the re-exported file lost the annotation's real
// identity (and the sticky note lost its /Contents text). These three writers
// re-emit the original subtype; everything else keeps the fabric-switch
// default. Geometry follows the shared page-space convention: /Rect is the
// y-flipped app-space bounds (same flip as every other writer here).

// Highlight → /Highlight with QuadPoints derived from the rect proxy, in the
// same Adobe order (TL, TR, BL, BR) the survey-marker writer uses.
const createImportedHighlightAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const color = hexToRGB(fabricObj.fill || '#FFFF00');
    const left = Number(fabricObj.left) || 0;
    const top = Number(fabricObj.top) || 0;
    const width = (Number(fabricObj.width) || 0) * Math.abs(Number(fabricObj.scaleX) || 1);
    const height = (Number(fabricObj.height) || 0) * Math.abs(Number(fabricObj.scaleY) || 1);
    const minX = left;
    const minY = pageHeight - (top + height);
    const maxX = left + width;
    const maxY = pageHeight - top;

    const annotationDict = {
      Type: 'Annot',
      Subtype: 'Highlight',
      Rect: [minX, minY, maxX, maxY],
      QuadPoints: [
        minX, maxY,
        maxX, maxY,
        minX, minY,
        maxX, minY,
      ].map((value) => PDFNumber.of(value)),
      C: [color.red, color.green, color.blue],
      CA: paintAlpha(fabricObj.fill, fabricObj.opacity),
      Contents: pdfTextString(''),
      P: page.ref,
    };
    applyAppAnnotationMetadataToDict(annotationDict, options);
    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating imported highlight annotation:', e);
    return null;
  }
};

// Text (sticky note) → /Text preserving /Contents (the note body lives at
// data.noteText on the rect proxy, see convertTextToFabricNote) and the /Name
// note icon.
const createImportedTextNoteAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const color = hexToRGB(fabricObj.fill || '#FFEB3B');
    const left = Number(fabricObj.left) || 0;
    const top = Number(fabricObj.top) || 0;
    const width = (Number(fabricObj.width) || 20) * Math.abs(Number(fabricObj.scaleX) || 1);
    const height = (Number(fabricObj.height) || 20) * Math.abs(Number(fabricObj.scaleY) || 1);

    const annotationDict = {
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [left, pageHeight - (top + height), left + width, pageHeight - top],
      C: [color.red, color.green, color.blue],
      CA: paintAlpha(fabricObj.fill, fabricObj.opacity),
      Name: PDFName.of(String(fabricObj?.data?.pdfNoteIcon || 'Note')),
      Contents: pdfTextString(String(fabricObj?.data?.noteText ?? '')),
      P: page.ref,
    };
    applyAppAnnotationMetadataToDict(annotationDict, options);
    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating imported text note annotation:', e);
    return null;
  }
};

// Caret → /Caret. The polyline proxy's chevron points are display-only; the
// caret's PDF identity is just its /Rect.
const createImportedCaretAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const color = hexToRGB(fabricObj.stroke || '#FF0000');
    const left = Number(fabricObj.left) || 0;
    const top = Number(fabricObj.top) || 0;
    const points = Array.isArray(fabricObj.points) ? fabricObj.points : [];
    const pointsBox = linearBoundsOfPoints(points, { coerce: true });
    const pointsWidth = pointsBox ? pointsBox.maxX : 0;
    const pointsHeight = pointsBox ? pointsBox.maxY : 0;
    const width = (Number(fabricObj.width) || pointsWidth) * Math.abs(Number(fabricObj.scaleX) || 1);
    const height = (Number(fabricObj.height) || pointsHeight) * Math.abs(Number(fabricObj.scaleY) || 1);
    if (width <= 0 || height <= 0) return null;

    const annotationDict = {
      Type: 'Annot',
      Subtype: 'Caret',
      Rect: [left, pageHeight - (top + height), left + width, pageHeight - top],
      C: [color.red, color.green, color.blue],
      CA: paintAlpha(fabricObj.stroke, fabricObj.opacity),
      Contents: pdfTextString(''),
      P: page.ref,
    };
    applyAppAnnotationMetadataToDict(annotationDict, options);
    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating imported caret annotation:', e);
    return null;
  }
};

// The subtypes that get identity-preserving re-export when an imported copy
// was edited. Everything else (Square, Circle, Line, PolyLine, Polygon,
// FreeText, Ink…) already re-exports as its own subtype via the fabric switch.
const EDITED_IMPORT_SUBTYPE_WRITERS = {
  Highlight: createImportedHighlightAnnotation,
  Text: createImportedTextNoteAnnotation,
  Caret: createImportedCaretAnnotation,
};

/**
 * Create SurveyMarker annotation
 * Uses QuadPoints following Adobe's implementation (not PDF spec order)
 */
const createHighlightAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const color = hexToRGB(fabricObj.fill || '#FFFF00');

    const left = fabricObj.left || 0;
    const top = fabricObj.top || 0;
    const width = fabricObj.width || 0;
    const height = fabricObj.height || 0;

    // Calculate bounds (flip Y for PDF coordinate system)
    const minX = left;
    const minY = pageHeight - (top + height);
    const maxX = left + width;
    const maxY = pageHeight - top;

    // QuadPoints: Adobe order is TopLeft, TopRight, BottomLeft, BottomRight
    // (not PDF spec order which is counter-clockwise)
    const quadPoints = [
      minX, maxY,  // Top-left
      maxX, maxY,  // Top-right
      minX, minY,  // Bottom-left
      maxX, minY   // Bottom-right
    ];

    // UX (owner ruling 2026-09-02): an exported Survey Marker must look the
    // way it does on screen in ANY viewer. /SurveyMarker is an app-private
    // subtype no viewer knows, so bake an appearance stream: a dashed blue
    // outline until an entity is assigned (needsEntity), the marker's colour
    // at its own alpha, multiplied, after.
    const dashedOutline = fabricObj.stroke && fabricObj.stroke !== 'transparent' && Number(fabricObj.strokeWidth) > 0;
    const alphaMatch = typeof fabricObj.fill === 'string'
      ? fabricObj.fill.match(/rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/i)
      : null;
    const fillAlpha = Math.max(0, Math.min(1, alphaMatch ? Number(alphaMatch[1]) : 1));
    let appearanceContent;
    let resources = {};
    if (dashedOutline) {
      const stroke = hexToRGB(fabricObj.stroke);
      const strokeWidth = Number(fabricObj.strokeWidth) || 2;
      const dash = Array.isArray(fabricObj.strokeDashArray) && fabricObj.strokeDashArray.length
        ? fabricObj.strokeDashArray.map((n) => pdfNumberText(n)).join(' ')
        : '5 5';
      const inset = strokeWidth / 2;
      appearanceContent = [
        'q',
        `${pdfNumberText(stroke.red)} ${pdfNumberText(stroke.green)} ${pdfNumberText(stroke.blue)} RG`,
        `${pdfNumberText(strokeWidth)} w`,
        `[${dash}] 0 d`,
        `${pdfNumberText(inset)} ${pdfNumberText(inset)} ${pdfNumberText(Math.max(0, width - strokeWidth))} ${pdfNumberText(Math.max(0, height - strokeWidth))} re`,
        'S',
        'Q',
      ].join('\n');
    } else {
      resources = { ExtGState: { GS0: { Type: 'ExtGState', ca: fillAlpha, CA: fillAlpha, BM: 'Multiply' } } };
      appearanceContent = [
        'q',
        '/GS0 gs',
        `${pdfNumberText(color.red)} ${pdfNumberText(color.green)} ${pdfNumberText(color.blue)} rg`,
        `0 0 ${pdfNumberText(width)} ${pdfNumberText(height)} re`,
        'f',
        'Q',
      ].join('\n');
    }
    const appearance = pdfDoc.context.flateStream(`${appearanceContent}\n`, {
      Type: 'XObject',
      Subtype: 'Form',
      FormType: 1,
      BBox: [0, 0, width, height],
      Resources: resources,
    });
    const appearanceRef = pdfDoc.context.register(appearance);

    const annotationDict = {
      Type: 'Annot',
      Subtype: 'SurveyMarker',
      Rect: [minX, minY, maxX, maxY],
      QuadPoints: quadPoints.map(n => PDFNumber.of(n)),
      C: dashedOutline
        ? (() => { const c = hexToRGB(fabricObj.stroke); return [c.red, c.green, c.blue]; })()
        : [color.red, color.green, color.blue],
      CA: dashedOutline ? 1 : fillAlpha,
      F: 4,
      AP: pdfDoc.context.obj({ N: appearanceRef }),
      Contents: pdfTextString(typeof fabricObj.markerLabel === 'string' ? fabricObj.markerLabel : ''),
      P: page.ref,
    };

    applyAppAnnotationMetadataToDict(annotationDict, options);

    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating highlight annotation:', e);
    return null;
  }
};

/**
 * Create Polygon annotation with optional cloud border effect
 */
const createPolygonAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const color = hexToRGB(fabricObj.stroke || '#000000');
    const fillColor = visibleFillRGB(fabricObj);

    // Extract points from Fabric.js polygon
    const points = fabricObj.points || [];
    if (points.length < 3) {
      return null;
    }

    const left = fabricObj.left || 0;
    const top = fabricObj.top || 0;

    // Convert points to PDF coordinates (flip Y)
    const vertices = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    points.forEach(point => {
      const x = left + point.x;
      const y = pageHeight - (top + point.y);
      vertices.push(x, y);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    });

    const annotationDict = {
      Type: 'Annot',
      Subtype: 'Polygon',
      Rect: [minX, minY, maxX, maxY],
      Vertices: vertices.map(n => PDFNumber.of(n)),
      C: [color.red, color.green, color.blue],
      Border: [0, 0, fabricObj.strokeWidth || 1],
      Contents: pdfTextString(measureContentsOf(fabricObj)),
      ...nativeMeasureEntriesOf(fabricObj, 'Polygon'),
      P: page.ref,
    };

    // Add fill color if present
    if (fillColor && fabricObj.fill !== 'transparent') {
      annotationDict.IC = [fillColor.red, fillColor.green, fillColor.blue];
    }

    // Add cloud border effect if specified
    if (applyCloudBorderEffectToDict(pdfDoc, annotationDict, fabricObj)) {
      annotationDict.IT = PDFName.of('PolygonCloud');
      // Scallops painted by the engine; /Vertices and /Rect come from the
      // same resolved geometry (scale/offset/tilt folded in).
      applyCloudAppearanceToDict(pdfDoc, annotationDict, fabricObj, pageHeight);
    } else if (fabricObj.cloudBorder || fabricObj.borderEffect === 'cloudy') {
      annotationDict.BE = pdfDoc.context.obj({
        S: PDFName.of('C'), // Cloudy
        I: PDFNumber.of(fabricObj.cloudIntensity || 2),
      });
      annotationDict.IT = PDFName.of('PolygonCloud');
    } else {
      // Plain polygon: the flattener's own outline/fill. /Vertices stays the
      // authority for geometry, so no /RD - only /Rect grows to the padded
      // appearance box (a sharp corner's miter spike included).
      applyPlainShapeAppearanceToDict(pdfDoc, annotationDict, fabricObj, pageHeight, {
        fonts: options.flattenFonts,
      });
    }

    applyAppAnnotationMetadataToDict(annotationDict, options);

    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating polygon annotation:', e);
    return null;
  }
};

const createPolyLineAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const color = hexToRGB(fabricObj.stroke || '#000000');
    // A curved polyline writes its smooth curve as fine vertices, so a viewer
    // that draws from /Vertices (and the XFDF copy) shows no corners.
    const points = (polySplineStep(fabricObj) ? smoothPolylinePoints(fabricObj) : fabricObj.points) || [];
    if (points.length < 2) {
      return null;
    }

    const left = fabricObj.left || 0;
    const top = fabricObj.top || 0;
    const vertices = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

    points.forEach(point => {
      const x = left + point.x;
      const y = pageHeight - (top + point.y);
      vertices.push(x, y);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    });

    const annotationDict = {
      Type: 'Annot',
      Subtype: 'PolyLine',
      Rect: [minX, minY, maxX, maxY],
      Vertices: vertices.map(n => PDFNumber.of(n)),
      C: [color.red, color.green, color.blue],
      Border: [0, 0, fabricObj.strokeWidth || 1],
      Contents: pdfTextString(measureContentsOf(fabricObj)),
      ...nativeMeasureEntriesOf(fabricObj, 'PolyLine'),
      P: page.ref,
    };
    // A cloud polyline exports as /PolyLine + /BE cloudy; it draws rounded end
    // tails rather than arrowheads, so it writes no /LE (matching the screen).
    if (applyCloudBorderEffectToDict(pdfDoc, annotationDict, fabricObj)) {
      applyCloudAppearanceToDict(pdfDoc, annotationDict, fabricObj, pageHeight);
    } else {
      // Endings + interior colour round-trip for polylines too (imported
      // polylines with /LE used to re-export bare).
      applyLineEndingsToDict(annotationDict, fabricObj);
      applyLineEndingInteriorColor(annotationDict, fabricObj, color);
      // Plain polyline: the flattener's own body + endings, so a viewer that
      // does not synthesise /LE heads still shows them.
      applyPlainShapeAppearanceToDict(pdfDoc, annotationDict, fabricObj, pageHeight, {
        fonts: options.flattenFonts,
      });
    }

    applyAppAnnotationMetadataToDict(annotationDict, options);

    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating polyline annotation:', e);
    return null;
  }
};

// Interior colour on export (PDF 32000 §12.5.6.7): a filled triangle needs
// /IC or other viewers draw ClosedArrow hollow; an imported Circle / Diamond /
// Square that came in filled keeps its own interior colour. Hollow-only lines
// write no /IC (ruled 2026-09-04: never swing the defect the other way).
const applyLineEndingInteriorColor = (annotationDict, fabricObj, strokeColor) => {
  const { startStyle, endStyle, interiorColor } = resolveLineEndingStyles(fabricObj);
  const filledHead = (style) => style === ARROWHEAD_STYLES.SOLID_TRIANGLE || style === ARROWHEAD_STYLES.R_CLOSED_ARROW;
  if (filledHead(startStyle) || filledHead(endStyle)) {
    annotationDict.IC = [strokeColor.red, strokeColor.green, strokeColor.blue];
    return;
  }
  if (interiorColor) {
    const ic = hexToRGB(interiorColor);
    if (ic) annotationDict.IC = [ic.red, ic.green, ic.blue];
  }
};

const applyLineEndingsToDict = (annotationDict, fabricObj) => {
  const { startStyle, endStyle } = resolveLineEndingStyles(fabricObj);
  const le1 = ARROWHEAD_STYLE_TO_PDF_LINE_ENDING[startStyle] || 'None';
  const le2 = ARROWHEAD_STYLE_TO_PDF_LINE_ENDING[endStyle] || 'None';
  if (le1 !== 'None' || le2 !== 'None') annotationDict.LE = [PDFName.of(le1), PDFName.of(le2)];
};

/**
 * Create Line annotation with optional callout
 */
const createLineAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const color = hexToRGB(fabricObj.stroke || '#000000');

    // Center-relative storage + `angle` resolved exactly as the screen does
    // (see resolveLineWorldGeometry).
    const { x1, y1, x2, y2 } = resolveLineWorldGeometry(fabricObj);

    // Calculate bounds (flip Y for PDF coordinate system)
    const minX = Math.min(x1, x2);
    const minY = Math.min(pageHeight - y1, pageHeight - y2);
    const maxX = Math.max(x1, x2);
    const maxY = Math.max(pageHeight - y1, pageHeight - y2);

    const annotationDict = {
      Type: 'Annot',
      Subtype: 'Line',
      Rect: [minX, minY, maxX, maxY],
      L: [x1, pageHeight - y1, x2, pageHeight - y2],
      C: [color.red, color.green, color.blue],
      Border: [0, 0, fabricObj.strokeWidth || 1],
      Contents: pdfTextString(measureContentsOf(fabricObj)),
      ...nativeMeasureEntriesOf(fabricObj, 'Line'),
      P: page.ref,
    };

    if (options.calloutMetadataJson) {
      annotationDict.NM = pdfTextString(options.name || `${options.calloutMetadata?.id || 'callout'}-${options.calloutMetadata?.part || 'line'}`);
      annotationDict.Subj = pdfTextString(PDF_CALLOUT_SUBJECT);
      annotationDict[PDF_CALLOUT_METADATA_KEY] = pdfTextString(options.calloutMetadataJson);
    } else {
      applyAppAnnotationMetadataToDict(annotationDict, options);
    }

    // Line endings: explicit lineEnding1/2 win; otherwise resolve them the way
    // the screen does (data.arrowheadStyle / startArrowheadStyle / tool arrow /
    // imported pdfLineEndings) so an app-drawn arrow round-trips as a standard
    // /LE pair and other viewers show the same heads. (Before 2026-09-02 an
    // app arrow exported with no /LE at all.)
    if (fabricObj.lineEnding1 || fabricObj.lineEnding2) {
      const le1 = fabricObj.lineEnding1 || 'None';
      const le2 = fabricObj.lineEnding2 || 'None';
      annotationDict.LE = [PDFName.of(le1), PDFName.of(le2)];
    } else {
      const { startStyle, endStyle } = resolveLineEndingStyles(fabricObj);
      const le1 = ARROWHEAD_STYLE_TO_PDF_LINE_ENDING[startStyle] || 'None';
      const le2 = ARROWHEAD_STYLE_TO_PDF_LINE_ENDING[endStyle] || 'None';
      if (le1 !== 'None' || le2 !== 'None') annotationDict.LE = [PDFName.of(le1), PDFName.of(le2)];
    }
    applyLineEndingInteriorColor(annotationDict, fabricObj, color);

    // UX (2026-07-17, callout line style): dashed/dotted strokes export as a
    // /BS border-style dict (/S /D + /D dash array) so external viewers draw
    // the same dash pattern the app renders. Solid lines omit /BS entirely —
    // byte-identical to the pre-fix export.
    const dash = describedDashArray(fabricObj);
    if (dash) {
      annotationDict.BS = {
        Type: 'Border',
        W: fabricObj.strokeWidth || 1,
        S: PDFName.of('D'),
        D: dash,
      };
    }

    // Plain line / arrow: the flattener's own body, curve and head styles, so
    // Quick Look shows the arrow instead of nothing and no viewer has to guess
    // a head shape. Callout leader lines are left alone - a callout is a
    // composite whose parts are reassembled from its own metadata.
    if (!options.calloutMetadataJson && !options.isCalloutPart) {
      applyPlainShapeAppearanceToDict(pdfDoc, annotationDict, fabricObj, pageHeight, {
        fonts: options.flattenFonts,
        pageSize: typeof page?.getSize === 'function' ? page.getSize() : null,
      });
    }

    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating line annotation:', e);
    return null;
  }
};

// ---------------------------------------------------------------------------
// /DA and /DR for a Unicode /FreeText (2026-09-15).
//
// THE BUG CLASS. A /FreeText whose /DA names `/Helv` and whose text is Japanese
// is mozilla/pdf.js#20117 exactly: the standard-14 Helvetica is WinAnsi, it has
// no glyph for a single character of the string, and a viewer that regenerates
// the appearance from /DA draws nothing at all. The app already ships an /AP —
// which is what every viewer actually paints, and is the fix that matters — but
// a viewer that decides to REGENERATE (Acrobat after an edit, a form-filling
// tool, /NeedAppearances set by something downstream) falls back to /DA, and
// then the font it names has to exist and has to cover the text.
//
// WHAT ACROBAT / BLUEBEAM / FOXIT DO, and what this does:
//   1. the /AP /N form's own /Resources /Font already holds the embedded subset
//      (pdf-lib puts it there when the flattener draws with it) — unchanged;
//   2. the annotation gets its OWN /DR naming that same font object under a
//      stable, collision-proof key, and /DA names that key;
//   3. the same entry is mirrored into the AcroForm /DR, which is where
//      PDF 32000-1 §12.5.6.6 says a /FreeText's /DA font shall be found.
// pdfjs-dist@6.1.200's worker merges exactly those three levels
// (Dict.merge({dictArray: [localResources, appearanceResources,
// acroFormResources], mergeSubDicts: true})), so no conforming viewer can fail
// to resolve the name.
//
// /NeedAppearances is deliberately NOT set: it is deprecated in PDF 2.0 and it
// tells viewers to THROW AWAY the /AP this export worked to get right.
//
// An all-Latin text box is untouched — it keeps the `/Helv` (or
// `/Helvetica-Bold`, …) it has always had, no /DR is written, and no AcroForm
// is created. This only fires when a fallback font really draws the text.
// ---------------------------------------------------------------------------

// Prefixed so mirroring into the /DR of a PDF that ALREADY has a form can
// never shadow one of the host document's own font names.
const UNICODE_DA_FONT_PREFIX = 'SurveyUni';
const unicodeDaNamesByDoc = new WeakMap(); // PDFDocument -> Map<PDFRef-tag, name>

/**
 * The document's AcroForm /DR /Font dictionary, created (along with an empty
 * AcroForm) when it does not exist yet. An AcroForm carrying `/Fields []` adds
 * no form UI in any viewer — it is only the resource shelf the spec points
 * /FreeText /DA at.
 */
const acroFormDefaultResourceFonts = (pdfDoc) => {
  const catalog = pdfDoc.catalog;
  const acroFormKey = PDFName.of('AcroForm');
  let acroForm = pdfDoc.context.lookupMaybe(catalog.get(acroFormKey), PDFDict);
  if (!acroForm) {
    const ref = pdfDoc.context.register(pdfDoc.context.obj({ Fields: [] }));
    catalog.set(acroFormKey, ref);
    acroForm = pdfDoc.context.lookupMaybe(ref, PDFDict);
  }
  if (!acroForm) return null;
  const drKey = PDFName.of('DR');
  let resources = pdfDoc.context.lookupMaybe(acroForm.get(drKey), PDFDict);
  if (!resources) {
    const ref = pdfDoc.context.register(pdfDoc.context.obj({}));
    acroForm.set(drKey, ref);
    resources = pdfDoc.context.lookupMaybe(ref, PDFDict);
  }
  if (!resources) return null;
  const fontKey = PDFName.of('Font');
  let fonts = pdfDoc.context.lookupMaybe(resources.get(fontKey), PDFDict);
  if (!fonts) {
    const ref = pdfDoc.context.register(pdfDoc.context.obj({}));
    resources.set(fontKey, ref);
    fonts = pdfDoc.context.lookupMaybe(ref, PDFDict);
  }
  return fonts;
};

/**
 * Give `pdfFont` a stable /DA name for this document and make sure both the
 * AcroForm /DR and a fresh per-annotation /DR resolve it. Returns the name, or
 * null when the document will not take one (which leaves /DA as it was).
 */
const registerUnicodeDaFont = (pdfDoc, pdfFont) => {
  const ref = pdfFont?.ref;
  if (!ref) return null;
  try {
    let names = unicodeDaNamesByDoc.get(pdfDoc);
    if (!names) {
      names = new Map();
      unicodeDaNamesByDoc.set(pdfDoc, names);
    }
    const tag = String(ref);
    if (names.has(tag)) return names.get(tag);
    const fonts = acroFormDefaultResourceFonts(pdfDoc);
    if (!fonts) return null;
    // Never overwrite a key the host document already owns.
    let index = names.size;
    let name = `${UNICODE_DA_FONT_PREFIX}${index}`;
    while (fonts.get(PDFName.of(name))) {
      index += 1;
      name = `${UNICODE_DA_FONT_PREFIX}${index}`;
    }
    fonts.set(PDFName.of(name), ref);
    names.set(tag, name);
    return name;
  } catch (error) {
    console.warn('Unicode /DA font could not be registered; leaving the standard-14 /DA:', error);
    return null;
  }
};

/**
 * The single font that COVERS the most of this text box's characters — /DA can
 * name exactly one, so the honest choice is the one a regenerating viewer could
 * draw the most of the string with.
 *
 * Coverage, not "which font drew it": a line of "Beam — Осмотр" is drawn as
 * Helvetica + Noto Sans runs, but Noto Sans covers EVERY character of it and
 * Helvetica covers only half, so /DA should name Noto Sans and a regenerating
 * viewer loses nothing. A Latin line with one CJK word is the other way round:
 * Droid Sans Fallback carries no Latin at all, so Helvetica still covers more
 * and /DA keeps `/Helv`.
 *
 * Returns null when the standard font wins — the overwhelmingly common case,
 * and the one whose output must not change. Ties go to the standard font for
 * the same reason.
 */
const dominantUnicodeFontForText = (fabricObj, fonts) => {
  const fallbacks = Array.isArray(fonts?.unicodeFallbacks) ? fonts.unicodeFallbacks : [];
  if (!fallbacks.length) return null;
  let layout = null;
  try { layout = layoutFlattenedText(fabricObj, fonts); } catch { return null; }
  if (!layout?.lines?.length) return null;
  const characters = [];
  for (const line of layout.lines) {
    for (const run of line.runs) {
      // A rasterised emoji is an image, not a glyph in any font, so it must not
      // vote for which font /DA names.
      if (run.emojiImage) continue;
      characters.push(...run.text);
    }
  }
  if (!characters.length) return null;
  const covered = (font) => characters.reduce(
    (total, character) => total + (fontCoversCodePoint(font, character.codePointAt(0)) ? 1 : 0),
    0,
  );
  let best = null;
  let bestCount = covered(layout.font);
  for (const record of fallbacks) {
    const count = covered(record);
    if (count > bestCount) { best = record.pdfFont; bestCount = count; }
  }
  return best;
};

/**
 * Point `annotationDict`'s /DA at an embedded Unicode font (and give the
 * annotation the /DR that resolves it) when a fallback font is what actually
 * draws this text. Returns true when the /DA was rewritten.
 */
const applyUnicodeDaToFreeTextDict = (pdfDoc, annotationDict, fabricObj, fonts, fontSize, colorOperator) => {
  const pdfFont = dominantUnicodeFontForText(fabricObj, fonts);
  if (!pdfFont) return false;
  const name = registerUnicodeDaFont(pdfDoc, pdfFont);
  if (!name) return false;
  try {
    annotationDict.DA = pdfTextString(`${colorOperator} /${name} ${fontSize} Tf`);
    // The annotation's own resource shelf. pdf-lib writes plain objects here;
    // the ref is shared with the AcroForm /DR, so this costs one dictionary,
    // not a second copy of the font.
    annotationDict.DR = { Font: { [name]: pdfFont.ref } };
    return true;
  } catch (error) {
    console.warn('Unicode /DA could not be applied to the FreeText:', error);
    return false;
  }
};

/**
 * Create FreeText annotation (text box)
 */
export const createFreeTextAnnotation = (pdfDoc, page, fabricObj, pageHeight, options = {}) => {
  try {
    const color = hexToRGB(fabricObj.fill || '#000000');

    const left = fabricObj.left || 0;
    const top = fabricObj.top || 0;
    const width = fabricObj.width || 100;
    const height = fabricObj.height || 20;
    const text = fabricObj.text || '';
    const fontSize = fabricObj.fontSize || 12;

    // Calculate bounds (flip Y for PDF coordinate system)
    const minX = left;
    const minY = pageHeight - (top + height);
    const maxX = left + width;
    const maxY = pageHeight - top;

    // UX 2026-07-17 (text style export): the /DA string carries the GLYPH
    // color + font, so exported text keeps the color/bold/italic the user
    // picked on screen (previously hard-coded to black regular Helvetica).
    // Callers map callout {bold, italic} → fabric-native fontWeight/fontStyle
    // before reaching here. Underline/strikethrough CANNOT be expressed in a
    // /DA string (no PDF text-decoration operator) — they survive via the app
    // metadata round-trip and are drawn as real lines in the print-flatten
    // path (drawFlattenedText); Acrobat renders this annotation without them.
    const isBold = fabricObj.fontWeight === 'bold' || Number(fabricObj.fontWeight) >= 600;
    const isItalic = fabricObj.fontStyle === 'italic' || fabricObj.fontStyle === 'oblique';
    const daFont = isBold && isItalic
      ? 'Helvetica-BoldOblique'
      : isBold
        ? 'Helvetica-Bold'
        : isItalic
          ? 'Helvetica-Oblique'
          : 'Helv';
    const daColor = `${pdfNumberText(color.red)} ${pdfNumberText(color.green)} ${pdfNumberText(color.blue)} rg`;
    const da = `${daColor} /${daFont} ${fontSize} Tf`;

    // UX 2026-07-17: /C on a FreeText annotation is the BACKGROUND/border
    // color per the PDF spec — NOT the glyph color (that lives in /DA above).
    // Only write it when the annotation really has a background (callout text
    // boxes pass style.backgroundColor); plain text annotations omit it so
    // the exported box stays transparent, matching the screen.
    const background = fabricObj.backgroundColor && fabricObj.backgroundColor !== 'transparent'
      ? hexToRGB(fabricObj.backgroundColor)
      : null;

    const annotationDict = {
      Type: 'Annot',
      Subtype: 'FreeText',
      Rect: [minX, minY, maxX, maxY],
      Contents: pdfTextString(text),
      DA: pdfTextString(da),
      ...(background ? { C: [background.red, background.green, background.blue] } : {}),
      Border: [0, 0, 0], // No border for text boxes
      P: page.ref,
    };
    // w43: a clouded text box border carries the same /BE the cloud shapes
    // write (/S /C /I <bump>), so a reader that understands border effects
    // knows it is a cloud; the /AP below paints the house crowns.
    const textCloud = options.isCalloutPart ? null : textboxCloudIntensity(fabricObj);
    if (textCloud != null) {
      annotationDict.BE = pdfDoc.context.obj({ S: PDFName.of('C'), I: PDFNumber.of(textCloud) });
    }

    if (options.calloutMetadataJson) {
      annotationDict.NM = pdfTextString(options.name || `${options.calloutMetadata?.id || 'callout'}-${options.calloutMetadata?.part || 'text'}`);
      annotationDict.Subj = pdfTextString(PDF_CALLOUT_SUBJECT);
      annotationDict[PDF_CALLOUT_METADATA_KEY] = pdfTextString(options.calloutMetadataJson);
    } else {
      applyAppAnnotationMetadataToDict(annotationDict, options);
      // Plain text box: the flattener's own glyphs, box, underline and
      // strikethrough. A /DA string alone left Quick Look blank, and no viewer
      // can express the decorations. /RD carries the inset back to the text
      // box so a metadata-less re-import still gets the box the user drew.
      // A TILTED text box gets the same appearance drawn upright with the
      // tilt in the form's /Matrix (2026-09-10); before that it exported as a
      // bare /FreeText and every viewer showed it upright.
      if (!options.isCalloutPart) {
        applyPlainShapeAppearanceToDict(pdfDoc, annotationDict, fabricObj, pageHeight, {
          writeRectangleDifferences: true,
          fonts: options.flattenFonts,
        });
      }
    }

    // The /AP above is what every viewer paints. This is the belt-and-braces
    // for the ones that REGENERATE it: when a Unicode fallback font is what
    // actually draws this text, /DA names that embedded font instead of the
    // WinAnsi `/Helv` it could not use, and the /DR that resolves the name is
    // written on the annotation and mirrored into the AcroForm. All-Latin text
    // is untouched.
    applyUnicodeDaToFreeTextDict(
      pdfDoc, annotationDict, fabricObj, options.flattenFonts, fontSize, daColor,
    );

    return pdfDoc.context.register(pdfDoc.context.obj(annotationDict));
  } catch (e) {
    console.error('Error creating freetext annotation:', e);
    return null;
  }
};

// UX (callout arrowhead export): map the app's 6 arrowhead styles onto the
// closest PDF /LE line-ending names so external viewers (Acrobat, Preview)
// draw a matching head on the exported callout leader line. This is the exact
// inverse of PageAnnotationLayer's PDF_LINE_ENDING_TO_ARROW_STYLE import map,
// keeping export→re-import stable. Documented degradations (PDF /LE has no
// richer vocabulary): OPEN_TRIANGLE → OpenArrow (PDF has no unfilled *closed*
// triangle ending; OpenArrow is what the importer maps back to OPEN_TRIANGLE)
// and V_SHAPE → OpenArrow (PDF 32000 §12.5.6.7 defines OpenArrow as "two
// short lines meeting at an acute angle" — exactly the V. It used to export as
// Slash; since 2026-09-03 Slash is drawn as a true slash, so a V exported as
// Slash would come back as the wrong shape — ruled: the file must never ask
// for a different shape than the one drawn). DIAMOND / SLASH export as
// themselves. The app's own re-import never reads /LE for callouts — style
// rides verbatim inside the callout metadata blob — so /LE is purely for
// third-party viewer fidelity.
const ARROWHEAD_STYLE_TO_PDF_LINE_ENDING = {
  [ARROWHEAD_STYLES.NONE]: 'None',
  [ARROWHEAD_STYLES.SOLID_TRIANGLE]: 'ClosedArrow',
  // Spec / Acrobat (ruled 2026-09-04): the hollow triangle is a ClosedArrow
  // with no interior colour; the filled one is a ClosedArrow with /IC.
  [ARROWHEAD_STYLES.OPEN_TRIANGLE]: 'ClosedArrow',
  [ARROWHEAD_STYLES.OPEN_CIRCLE]: 'Circle',
  [ARROWHEAD_STYLES.V_SHAPE]: 'OpenArrow',
  [ARROWHEAD_STYLES.HORIZONTAL_LINE]: 'Butt',
  [ARROWHEAD_STYLES.DIAMOND]: 'Diamond',
  [ARROWHEAD_STYLES.SLASH]: 'Slash',
  [ARROWHEAD_STYLES.SQUARE]: 'Square',
  // Nightly 'line-endings' (Drawboard's grid): the two reverse heads.
  [ARROWHEAD_STYLES.R_OPEN_ARROW]: 'ROpenArrow',
  [ARROWHEAD_STYLES.R_CLOSED_ARROW]: 'RClosedArrow',
};

// Default matches defaultCalloutStyle (Callout/types.js) and the SVG/canvas
// renderers: absent style → solid triangle, so legacy callouts keep their
// historical ClosedArrow export byte-for-byte.
const resolveCalloutArrowheadStyle = (style) => (
  style?.arrowheadStyle ?? ARROWHEAD_STYLES.SOLID_TRIANGLE
);

const createCalloutAnnotations = (pdfDoc, page, calloutObj, pageHeight, options = {}) => {
  const refs = [];
  const style = calloutObj?.style || {};
  const stroke = style.borderColor || style.lineColor || '#1e293b';
  const strokeWidth = Math.max(1, Number(style.lineThickness || 2));
  const arrowTip = calloutObj?.arrowTip;
  const knee = calloutObj?.knee;
  const textBox = calloutObj?.textBox;

  if (!arrowTip || !knee || !textBox) return refs;

  // 2026-09-10 (callouts had no /AP): a callout is a COMPOSITE the app draws
  // as one piece, so its three exported parts get the three slices of that one
  // drawing - the same ones the flattened print paints (calloutFlattenParts).
  // Until today every part shipped with no appearance at all: Acrobat drew a
  // bare line and an empty text box, and macOS Preview / Quick Look - which
  // paints ONLY what an /AP says - showed nothing whatsoever where the print
  // drew a leader, an arrowhead and a labelled box.
  const fonts = options.fonts || null;
  const parts = calloutFlattenParts(calloutObj, fonts) || [];
  const partsByName = new Map(parts.map((entry) => [entry.part, entry]));
  const attachPartAppearance = (ref, part) => {
    if (!ref || !part) return;
    // No page-frame matrix here on purpose: a callout part goes on through
    // remapAnnotationRefToPageFrame with every other writer's dict, and that
    // pass composes the /AP /Matrix and maps /Rect.
    applyFlattenedAppearanceToRef(
      pdfDoc,
      ref,
      pageHeight,
      part.bounds,
      (scratch) => part.draw(scratch, pageHeight, fonts || {}),
      { baseBounds: part.base || null },
    );
  };

  const originalCallout = calloutObj.originalCallout || calloutObj;
  const pageNumber = calloutObj.pageNumber || originalCallout.pageNumber || null;
  const buildCalloutOptions = (part) => {
    const calloutMetadataJson = serializePdfCalloutMetadata(originalCallout, pageNumber, part);
    // `isCalloutPart` is stamped even when the metadata blob could not be
    // built: a callout is a COMPOSITE that the flatten path draws as one piece
    // (drawFlattenedCallout), so its leader lines and text box must not pick up
    // the per-shape /AP the plain writers add - the appearance box pad would
    // also push a leader that starts on the page edge off the page.
    if (!calloutMetadataJson) return { isCalloutPart: true };
    const calloutMetadata = JSON.parse(calloutMetadataJson);
    return {
      isCalloutPart: true,
      calloutMetadataJson,
      calloutMetadata,
      name: `${calloutMetadata.id}-${part}`,
    };
  };

  // UX (2026-07-17, callout line style): style.lineStyle maps to the shared
  // dash arrays (dashed [6,4] / dotted [2,4]) and rides to the exported Line
  // pieces as /BS dash dicts (createLineAnnotation). Solid/absent → null →
  // no /BS, byte-identical to the legacy export. The app's own re-import
  // never reads /BS for callouts — style rides verbatim in the metadata blob
  // — so /BS is purely for third-party viewer fidelity (same contract as the
  // arrowhead /LE mapping above).
  const leaderDash = calloutLineDashArray(style.lineStyle);

  const line1Part = partsByName.get('line1');
  // /L is the segment the app actually draws: the box-edge point nearest the
  // knee, ending at the effective knee (calculateCalloutConnection), which is
  // what the print and the /AP below paint. It used to be a fixed left-middle
  // anchor, so the file described one line and drew another - and when the
  // rescue hides line1 entirely there is no line to describe, so no /Line part
  // is written rather than one no surface draws.
  const line1 = line1Part && !line1Part.hidden
    ? createLineAnnotation(pdfDoc, page, {
      type: 'line',
      x1: line1Part.geometry.x1,
      y1: line1Part.geometry.y1,
      x2: line1Part.geometry.x2,
      y2: line1Part.geometry.y2,
      stroke,
      strokeWidth,
      ...(leaderDash ? { strokeDashArray: leaderDash } : {}),
    }, pageHeight, buildCalloutOptions('line1'))
    : null;
  if (line1) {
    attachPartAppearance(line1, line1Part);
    refs.push(line1);
  }

  const line2 = createLineAnnotation(pdfDoc, page, {
    type: 'line',
    x1: knee.x,
    y1: knee.y,
    x2: arrowTip.x,
    y2: arrowTip.y,
    stroke,
    strokeWidth,
    ...(leaderDash ? { strokeDashArray: leaderDash } : {}),
    // UX: honor the callout's picked arrowhead style in external viewers via
    // the closest /LE name (see ARROWHEAD_STYLE_TO_PDF_LINE_ENDING above).
    lineEnding2: ARROWHEAD_STYLE_TO_PDF_LINE_ENDING[resolveCalloutArrowheadStyle(style)]
      || 'ClosedArrow',
  }, pageHeight, buildCalloutOptions('line2'));
  if (line2) {
    attachPartAppearance(line2, partsByName.get('line2'));
    refs.push(line2);
  }

  const textRef = createFreeTextAnnotation(pdfDoc, page, {
    type: 'textbox',
    left: textBox.left,
    top: textBox.top,
    width: textBox.width,
    height: textBox.height,
    text: calloutObj.text || '',
    fill: style.fontColor || '#1e293b',
    fontSize: style.fontSize || 14,
    // UX 2026-07-17: map callout {bold, italic} → fabric-native
    // fontWeight/fontStyle (ANNOTATION-CONTRACT.md addendum mapping) so the
    // exported FreeText /DA picks the matching Helvetica variant. Underline/
    // strikethrough have no /DA representation — see createFreeTextAnnotation.
    fontWeight: style.bold ? 'bold' : 'normal',
    fontStyle: style.italic ? 'italic' : 'normal',
    backgroundColor: style.fillColor || style.backgroundColor || null,
  }, pageHeight, buildCalloutOptions('text'));
  if (textRef) {
    attachPartAppearance(textRef, partsByName.get('text'));
    refs.push(textRef);
  }

  return refs;
};

const parsePdfAnnotationReference = (pdfAnnotationId) => {
  const match = String(pdfAnnotationId || '').trim().match(/^(\d+)R(\d*)$/i);
  if (!match) return null;
  const objectNumber = Number(match[1]);
  const generationNumber = match[2] ? Number(match[2]) : 0;
  if (
    !Number.isInteger(objectNumber)
    || objectNumber <= 0
    || !Number.isInteger(generationNumber)
    || generationNumber < 0
  ) {
    return null;
  }
  return { objectNumber, generationNumber };
};

const parsePdfJsSyntheticAnnotationId = (pdfAnnotationId) => {
  const match = String(pdfAnnotationId || '').trim().match(/^annot_p(\d+)_(\d+)$/i);
  if (!match) return null;
  const pageIndex = Number(match[1]);
  const directOccurrence = Number(match[2]);
  if (
    !Number.isInteger(pageIndex)
    || pageIndex < 0
    || !Number.isInteger(directOccurrence)
    || directOccurrence <= 0
  ) {
    return null;
  }
  return { pageIndex };
};

const PDF_NATIVE_ANNOTATION_IDENTITY_VERSION = 1;
const PDF_NATIVE_RECT_ROUNDING_FACTOR = 10_000;

const lookupPdfValue = (pdfDoc, value) => {
  try {
    return pdfDoc.context.lookup(value) || value;
  } catch {
    return value;
  }
};

const normalizePdfAnnotationSubtype = (value) => (
  String(value || '').trim().replace(/^\//, '').toLowerCase()
);

const normalizePdfNativeAnnotationText = (value) => (
  String(value || '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .trim()
);

const roundPdfNativeCoordinate = (value) => {
  const rounded = Math.round(Number(value) * PDF_NATIVE_RECT_ROUNDING_FACTOR)
    / PDF_NATIVE_RECT_ROUNDING_FACTOR;
  return Object.is(rounded, -0) ? 0 : rounded;
};

const normalizePdfNativeAnnotationRect = (rect) => {
  const values = Array.from(rect || []).slice(0, 4).map(Number);
  if (values.length !== 4 || values.some((value) => !Number.isFinite(value))) {
    return null;
  }
  return [
    roundPdfNativeCoordinate(Math.min(values[0], values[2])),
    roundPdfNativeCoordinate(Math.min(values[1], values[3])),
    roundPdfNativeCoordinate(Math.max(values[0], values[2])),
    roundPdfNativeCoordinate(Math.max(values[1], values[3])),
  ];
};

const normalizePdfNativeNumberArray = (values) => {
  if (values === null || values === undefined) return null;
  const normalized = Array.from(values).map((value) => roundPdfNativeCoordinate(value));
  return normalized.every(Number.isFinite) ? normalized : null;
};

const normalizePdfNativeNestedNumberArrays = (values) => {
  if (values === null || values === undefined) return null;
  const normalized = Array.from(values).map(normalizePdfNativeNumberArray);
  return normalized.every(Array.isArray) ? normalized : null;
};

const normalizePdfNativeAnnotationFlags = (value, fallback = 0) => {
  const numeric = value === null || value === undefined ? fallback : Number(value);
  return Number.isInteger(numeric) && numeric >= 0 ? numeric : null;
};

const readPdfNativeNumber = (pdfDoc, value) => {
  const resolved = lookupPdfValue(pdfDoc, value);
  try {
    if (typeof resolved?.asNumber === 'function') return resolved.asNumber();
    if (typeof resolved?.value === 'function') return resolved.value();
  } catch {
    return null;
  }
  const numeric = Number(resolved);
  return Number.isFinite(numeric) ? numeric : null;
};

const readPdfNativeNumberArray = (pdfDoc, value) => {
  const resolved = lookupPdfValue(pdfDoc, value);
  if (!resolved || typeof resolved.asArray !== 'function') return null;
  const numbers = resolved.asArray().map((entry) => readPdfNativeNumber(pdfDoc, entry));
  return numbers.every(Number.isFinite) ? normalizePdfNativeNumberArray(numbers) : null;
};

const readPdfNativeNestedNumberArrays = (pdfDoc, value) => {
  const resolved = lookupPdfValue(pdfDoc, value);
  if (!resolved || typeof resolved.asArray !== 'function') return null;
  const arrays = resolved.asArray().map((entry) => readPdfNativeNumberArray(pdfDoc, entry));
  return arrays.every(Array.isArray) ? arrays : null;
};

const exportAnnotationRefHasValidGeometry = (pdfDoc, page, ref) => {
  const dict = lookupPdfValue(pdfDoc, ref);
  if (!(dict instanceof PDFDict)) return false;
  // The SAME normalised CropBox ∩ MediaBox frame the writers author in (see
  // getTextMarkupPageGeometry). Reading the raw /CropBox here meant a legally
  // reversed box (negative width/height) failed EVERY annotation and silently
  // emptied the export.
  const crop = getTextMarkupPageGeometry(page, 0);
  const bounds = {
    minX: Number(crop.x), minY: Number(crop.y),
    maxX: Number(crop.x) + Number(crop.width),
    maxY: Number(crop.y) + Number(crop.height),
  };
  // 2026-09-10 (hull spill): this guard exists to catch the WILD geometry a
  // broken transform produces, not to drop a shape the user deliberately drew
  // over the edge. A shape can legitimately hang off the page - a 45-degree
  // polygon cloud whose corner crosses y = 0, a rectangle dragged half off -
  // and the flattened print draws exactly that, clipped by the page. Dropping
  // it from the /AP export made print and export disagree about whether the
  // annotation existed at all.
  //
  // 2026-09-10 (oversize overlap): the first version of that fix ALSO required
  // the geometry to stay within one page dimension of the page. That is a size
  // limit dressed up as a placement check, and it dropped shapes the user
  // really drew: a cloud anchored on a Letter page but 1400pt wide, or a
  // 300pt cloud resized 6x on its own handles, are both anchored ON the page
  // and both drawn by the flattened print - yet the export threw them away,
  // so print and export disagreed again for exactly the reason the first fix
  // was written to stop.
  //
  // 2026-09-10 (crown spill): judging the BASE geometry left the mirror of the
  // hull-spill bug open. A revision cloud's INK is not its base geometry - the
  // crowns bulge one crown depth plus the stroke's outer half OUTSIDE the base
  // rectangle (~13pt at Bump 2, stroke 2.5). A cloud whose base sits 2pt off a
  // page edge therefore still paints a visible band of scallops ON the page,
  // the flattened print draws that band, and the base-rect guard threw the
  // annotation out of /Annots: print and export disagreed about whether the
  // shape existed at all, on all four edges and for rect, polygon and ellipse
  // clouds alike. (The mirror of the hull-spill case above: there the base was
  // ON the page and the hull spilled off; here the base is OFF and the hull
  // spills on.)
  //
  // CONTRACT: an annotation is exported when its INK overlaps the page - the
  // same appearance the flattened print puts on the paper. /Rect IS that ink
  // box: it is the /AP /BBox mapped into page space, i.e. the base geometry
  // grown by the engine's crown depth and strokeWidth / 2 (see
  // buildCloudAppearance and applyPlainShapeAppearanceToDict), so /Rect is what
  // this guard judges - clouds and plain shapes alike, which is what keeps print
  // and export agreeing on what is on the page. Viewers clip what runs past
  // the edge; nothing is lost by writing it. Only an annotation whose INK is
  // ENTIRELY off the page (a line at x = -9000 on a 612pt page), non-finite,
  // or degenerate is rejected.
  const spanOverlapsPage = (min, max, low, high) => max >= low && min <= high;
  const boxOverlapsPage = (box) => (
    !!box
    && spanOverlapsPage(box.minX, box.maxX, bounds.minX, bounds.maxX)
    && spanOverlapsPage(box.minY, box.maxY, bounds.minY, bounds.maxY)
  );
  // Linear, not `Math.min(...values)`: an ink stroke or a many-vertex polygon
  // carries tens of thousands of coordinates and a spread passes one ARGUMENT
  // per element (see src/utils/arrayExtrema.js).
  const pointBounds = (values) => {
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (let index = 0; index + 1 < values.length; index += 2) {
      if (values[index] < minX) minX = values[index];
      if (values[index] > maxX) maxX = values[index];
      if (values[index + 1] < minY) minY = values[index + 1];
      if (values[index + 1] > maxY) maxY = values[index + 1];
    }
    return { minX, minY, maxX, maxY };
  };
  const rect = readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('Rect')));
  if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isFinite)) return false;
  if (rect[2] < rect[0] || rect[3] < rect[1]) return false;
  const inkBox = { minX: rect[0], minY: rect[1], maxX: rect[2], maxY: rect[3] };
  if (!boxOverlapsPage(inkBox)) return false;

  // The coordinate arrays stay in the guard, because a broken transform's WILD
  // geometry is exactly what shows up there - but they carry BASE points, so
  // they are judged against the page grown by the ink reach /Rect records (the
  // largest gap between the appearance box and those base points: a full crown
  // for a cloud, the stroke's outer half for a plain shape). Without that
  // inflation a polygon cloud whose crowns reach onto the page would clear the
  // /Rect test above and then be rejected by its own off-page /Vertices. They
  // are collected here and judged as one union below - see the multi-piece
  // note there for why never one array at a time.
  const coordinateArrays = [];
  for (const key of ['QuadPoints', 'Vertices', 'CL', 'L']) {
    const raw = dict.get(PDFName.of(key));
    if (raw === undefined) continue;
    const values = readPdfNativeNumberArray(pdfDoc, raw);
    if (!Array.isArray(values) || values.length % 2 !== 0) return false;
    // An empty coordinate array carries no geometry to judge; it passed before
    // this rule changed and still does.
    if (values.length) coordinateArrays.push(values);
  }
  const inkListRaw = dict.get(PDFName.of('InkList'));
  if (inkListRaw !== undefined) {
    const strokes = readPdfNativeNestedNumberArrays(pdfDoc, inkListRaw);
    if (!Array.isArray(strokes)) return false;
    for (const stroke of strokes) {
      if (!Array.isArray(stroke) || stroke.length % 2 !== 0) return false;
      if (stroke.length) coordinateArrays.push(stroke);
    }
  }
  const subtype = decodePdfDictText(pdfDoc, dict, 'Subtype');
  const line = readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('L')));
  if (subtype === 'Line') {
    if (!Array.isArray(line) || line.length !== 4) return false;
    if (Math.hypot(line[2] - line[0], line[3] - line[1]) <= 0.01) return false;
  }
  // 2026-09-10 (multi-piece ink drop): the coordinate arrays are judged ONE
  // PIECE AT A TIME, and the annotation is kept when ANY ONE piece overlaps
  // the page - never rejected on the first failing piece, and never judged by
  // the pieces' union.
  //
  // /InkList holds one array PER STROKE PIECE, and a single pen stroke is
  // routinely many pieces: the eraser splits one stroke into several subpaths
  // inside ONE annotation (paperInkEraser), and a DASHED pen stroke
  // materialises into one subpath per dash (materializeDashedInkPath - 27 for
  // a short stroke). /QuadPoints, /Vertices, /CL and /L each carry a single
  // piece. Rejecting the WHOLE annotation the moment ANY ONE of those arrays
  // failed meant that dragging an erased or dashed stroke until a single piece
  // left the page by 3pt exported ZERO /Annots, while the flattened print drew
  // every piece still on the paper - the silent loss of an entire everyday
  // stroke, on all four page edges and on rotated / offset page frames alike.
  //
  // 2026-09-10 (off-page union): the first version of that fix judged the
  // UNION of the pieces instead, and a union is not ink. Two pieces on
  // OPPOSITE sides of the page - one past the left edge, one past the right -
  // have a union that spans the whole page though NEITHER piece touches it, so
  // a stroke with no ink on the paper at all was exported: a page-wide,
  // invisible, selectable band that also shows in a reader's comments list,
  // while the flattened print of the same page drew nothing. Reachable by
  // scaling an erased two-piece stroke up until both surviving pieces leave
  // the page in opposite directions.
  //
  // CONTRACT (the same one /Rect is judged by above): keep the annotation when
  // ANY ONE piece's ink overlaps the page; drop it only when EVERY piece is
  // off the page, or the geometry is non-finite (the readers above reject
  // that) or degenerate. Each piece is inflated by the same ink reach, because
  // these arrays carry BASE points while /Rect is the appearance box - and the
  // reach is measured against the union, since /Rect is the box around ALL the
  // pieces grown by that reach.
  if (coordinateArrays.length) {
    const pieceBoxes = coordinateArrays.map(pointBounds);
    // A piece that never saw a finite point is not geometry at all.
    if (pieceBoxes.some((box) => (
      ![box.minX, box.minY, box.maxX, box.maxY].every(Number.isFinite)
    ))) return false;
    const unionBox = pieceBoxes.reduce((accumulated, box) => (accumulated ? {
      minX: Math.min(accumulated.minX, box.minX),
      minY: Math.min(accumulated.minY, box.minY),
      maxX: Math.max(accumulated.maxX, box.maxX),
      maxY: Math.max(accumulated.maxY, box.maxY),
    } : box), null);
    const inkReach = Math.max(
      0,
      unionBox.minX - inkBox.minX,
      unionBox.minY - inkBox.minY,
      inkBox.maxX - unionBox.maxX,
      inkBox.maxY - unionBox.maxY,
    );
    const pieceOverlapsPage = (box) => boxOverlapsPage({
      minX: box.minX - inkReach,
      minY: box.minY - inkReach,
      maxX: box.maxX + inkReach,
      maxY: box.maxY + inkReach,
    });
    if (!pieceBoxes.some(pieceOverlapsPage)) return false;
  }
  return true;
};

const decodePdfDictText = (pdfDoc, dict, key) => {
  try {
    return normalizePdfNativeAnnotationText(
      lookupPdfValue(pdfDoc, dict?.get?.(PDFName.of(key)))?.decodeText?.() || '',
    );
  } catch {
    return '';
  }
};

const buildPdfNativeAnnotationFingerprint = (pdfDoc, dict) => {
  if (!(dict instanceof PDFDict)) return null;
  const subtype = normalizePdfAnnotationSubtype(decodePdfDictText(pdfDoc, dict, 'Subtype'));
  const rect = normalizePdfNativeAnnotationRect(
    readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('Rect'))),
  );
  if (!subtype || !rect) return null;
  const rawFlags = dict.get(PDFName.of('F'));
  const flags = normalizePdfNativeAnnotationFlags(
    rawFlags === undefined ? 0 : readPdfNativeNumber(pdfDoc, rawFlags),
  );
  if (flags === null) return null;
  return {
    subtype,
    rect,
    flags,
    nm: decodePdfDictText(pdfDoc, dict, 'NM'),
    contents: decodePdfDictText(pdfDoc, dict, 'Contents'),
    title: decodePdfDictText(pdfDoc, dict, 'T'),
    subject: decodePdfDictText(pdfDoc, dict, 'Subj'),
    quadPoints:
      readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('QuadPoints'))) || [],
    inkList:
      readPdfNativeNestedNumberArrays(pdfDoc, dict.get(PDFName.of('InkList'))) || [],
    line: readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('L'))) || [],
    vertices:
      readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('Vertices'))) || [],
    calloutLine:
      readPdfNativeNumberArray(pdfDoc, dict.get(PDFName.of('CL'))) || [],
  };
};

const normalizePdfNativeAnnotationFingerprint = (fingerprint) => {
  if (!fingerprint || typeof fingerprint !== 'object') return null;
  const requiredKeys = [
    'subtype',
    'rect',
    'flags',
    'nm',
    'contents',
    'title',
    'subject',
    'quadPoints',
    'inkList',
    'line',
    'vertices',
    'calloutLine',
  ];
  if (requiredKeys.some((key) => !Object.prototype.hasOwnProperty.call(fingerprint, key))) {
    return null;
  }
  const subtype = normalizePdfAnnotationSubtype(fingerprint.subtype);
  const rect = normalizePdfNativeAnnotationRect(fingerprint.rect);
  const flags = normalizePdfNativeAnnotationFlags(fingerprint.flags);
  const quadPoints = normalizePdfNativeNumberArray(fingerprint.quadPoints);
  const inkList = normalizePdfNativeNestedNumberArrays(fingerprint.inkList);
  const line = normalizePdfNativeNumberArray(fingerprint.line);
  const vertices = normalizePdfNativeNumberArray(fingerprint.vertices);
  const calloutLine = normalizePdfNativeNumberArray(fingerprint.calloutLine);
  if (
    !subtype
    || !rect
    || flags === null
    || !quadPoints
    || !inkList
    || !line
    || !vertices
    || !calloutLine
  ) {
    return null;
  }
  return {
    subtype,
    rect,
    flags,
    nm: normalizePdfNativeAnnotationText(fingerprint.nm),
    contents: normalizePdfNativeAnnotationText(fingerprint.contents),
    title: normalizePdfNativeAnnotationText(fingerprint.title),
    subject: normalizePdfNativeAnnotationText(fingerprint.subject),
    quadPoints,
    inkList,
    line,
    vertices,
    calloutLine,
  };
};

const normalizePdfNativeAnnotationIdentity = (identity) => {
  if (!identity || Number(identity.v) !== PDF_NATIVE_ANNOTATION_IDENTITY_VERSION) {
    return null;
  }
  const pageNumber = Number(identity.pageNumber);
  const annotsIndex = Number(identity.annotsIndex);
  const fingerprint = normalizePdfNativeAnnotationFingerprint(identity.fingerprint);
  if (
    !Number.isInteger(pageNumber)
    || pageNumber <= 0
    || !Number.isInteger(annotsIndex)
    || annotsIndex < 0
    || !fingerprint
  ) {
    return null;
  }
  return {
    v: PDF_NATIVE_ANNOTATION_IDENTITY_VERSION,
    pageNumber,
    annotsIndex,
    fingerprint,
  };
};

const samePdfNativeAnnotationFingerprint = (left, right) => (
  JSON.stringify(left) === JSON.stringify(right)
);

const findMatchingNativePdfAnnotationIndices = (
  pdfDoc,
  annots,
  pdfAnnotationId,
  {
    pageIndex = null,
    pdfAnnotationType = null,
    pdfNativeAnnotationIdentity = null,
  } = {},
) => {
  if (!pdfDoc || !annots || !pdfAnnotationId || typeof annots.asArray !== 'function') {
    return [];
  }

  const annotationId = String(pdfAnnotationId).trim();
  const reference = parsePdfAnnotationReference(annotationId);
  const synthetic = parsePdfJsSyntheticAnnotationId(annotationId);
  const refs = annots.asArray();

  // pdf.js gives a direct dictionary (no indirect PDFRef and no /NM) a
  // runtime id such as `annot_p0_7`. Its suffix comes from a page-local
  // counter shared with images, masks, and patterns, so it is NOT a durable
  // annotation occurrence. Only an import-time native identity may remove a
  // direct dictionary; legacy synthetic ids fail closed.
  if (synthetic) {
    const identity = normalizePdfNativeAnnotationIdentity(pdfNativeAnnotationIdentity);
    if (
      !identity
      || Number(pageIndex) !== synthetic.pageIndex
      || identity.pageNumber !== Number(pageIndex) + 1
      || (
        pdfAnnotationType
        && normalizePdfAnnotationSubtype(pdfAnnotationType) !== identity.fingerprint.subtype
      )
    ) {
      return [];
    }
    const candidate = refs[identity.annotsIndex];
    if (!candidate || candidate instanceof PDFRef) return [];
    const dict = lookupPdfValue(pdfDoc, candidate);
    const fingerprint = buildPdfNativeAnnotationFingerprint(pdfDoc, dict);
    return samePdfNativeAnnotationFingerprint(fingerprint, identity.fingerprint)
      ? [identity.annotsIndex]
      : [];
  }

  // A callout Survey wrote is two or three annotations (leader lines and text
  // box) that share one callout id: they stand or fall together.
  if (reference === null && normalizePdfAnnotationSubtype(pdfAnnotationType) === 'surveyappcallout') {
    const parts = [];
    for (let index = refs.length - 1; index >= 0; index -= 1) {
      const dict = lookupPdfValue(pdfDoc, refs[index]);
      if (parsePdfCalloutMetadata(decodePdfDictText(pdfDoc, dict, PDF_CALLOUT_METADATA_KEY))?.id === annotationId) {
        parts.push(index);
      }
    }
    return parts;
  }

  const matches = [];
  for (let index = refs.length - 1; index >= 0; index -= 1) {
    const ref = refs[index];
    // Reading a name is slow and this runs for every mark against every
    // annotation of its page, so only look when the id is a name.
    const name = reference === null
      ? decodePdfDictText(pdfDoc, lookupPdfValue(pdfDoc, ref), 'NM')
      : '';
    const matchesReference = (
      reference !== null
      && ref instanceof PDFRef
      && ref.objectNumber === reference.objectNumber
      && ref.generationNumber === reference.generationNumber
    );
    // A syntactically valid pdf.js Ref id is an exact reference identity;
    // never let a coincidental /NM string broaden it to another dictionary.
    const matchesName = reference === null && name && name === annotationId;
    if (matchesReference || matchesName) {
      matches.push(index);
    }
  }
  // /NM is required to be page-unique by the PDF spec, but malformed files
  // exist. A legacy name-only tombstone cannot safely choose among duplicates.
  return reference === null && matches.length !== 1 ? [] : matches;
};

/**
 * A deleted mark is remembered by the page it was deleted on. Pages added,
 * moved or deleted since then put it on another page, so it is looked for on
 * all of them. -> the page index it is on now, null when it is nowhere to be
 * taken from (its page is gone, or it is a live mark that only moved with its
 * page), or undefined when that can't be told.
 */
const findDeletedNativePdfAnnotationPage = (pdfDoc, request, liveIds) => {
  const annotationId = String(request.pdfAnnotationId).trim();
  if (parsePdfJsSyntheticAnnotationId(annotationId)) return undefined;
  if (liveIds.has(annotationId)) return null;
  const pages = pdfDoc.getPages().flatMap((page, pageIndex) => (
    findMatchingNativePdfAnnotationIndices(pdfDoc, page.node.lookup(PDFName.of('Annots')), annotationId, {
      pageIndex, pdfAnnotationType: request.pdfAnnotationType,
    }).length ? [pageIndex] : []
  ));
  if (pages.length) return pages.length === 1 ? pages[0] : undefined;
  const reference = parsePdfAnnotationReference(annotationId);
  const gone = reference && !pdfDoc.context.lookup(PDFRef.of(reference.objectNumber, reference.generationNumber));
  return gone ? null : undefined;
};

const applyNativePdfAnnotationRemovalPlan = ({
  pdfDoc,
  requests,
  annotationsByPage = {},
  exportDiagnostics,
}) => {
  const removalsByPage = new Map();
  const liveIds = new Set(Object.values(annotationsByPage || {}).flatMap((entry) => (entry?.objects || [])
    .map((obj) => String(obj?.pdfAnnotationId || obj?.data?.pdfAnnotationId || '').trim()).filter(Boolean)));
  const fieldsForKind = (kind) => (
    kind === 'deleted'
      ? {
          removed: 'deletedImportedNativeCopiesRemoved',
          misses: 'deletedImportedNativeCopiesRemoveMisses',
        }
      : {
          removed: 'editedImportedNativeCopiesRemoved',
          misses: 'editedImportedNativeCopiesRemoveMisses',
        }
  );

  for (const request of requests || []) {
    const fields = fieldsForKind(request.kind);
    let pageIndex = Number(request.pageNumber) - 1;
    const onPage = (index) => Number.isInteger(index) && index >= 0 && index < pdfDoc.getPageCount();
    let annots = null;
    const find = () => {
      if (!onPage(pageIndex)) return [];
      annots = pdfDoc.getPage(pageIndex).node.lookup(PDFName.of('Annots'));
      return findMatchingNativePdfAnnotationIndices(
        pdfDoc,
        annots,
        request.pdfAnnotationId,
        {
          pageIndex,
          pdfAnnotationType: request.pdfAnnotationType,
          pdfNativeAnnotationIdentity: request.pdfNativeAnnotationIdentity,
        },
      );
    };
    let indices = find();
    if (indices.length === 0 && request.kind === 'deleted') {
      const now = findDeletedNativePdfAnnotationPage(pdfDoc, request, liveIds);
      if (now === null) continue;
      if (now !== undefined) {
        pageIndex = now;
        indices = find();
      }
    }
    if (indices.length === 0 && request.allowUniqueSubtypeFallback === true) {
      const subtype = normalizePdfAnnotationSubtype(request.pdfAnnotationType);
      const matches = [];
      const refs = typeof annots?.asArray === 'function' ? annots.asArray() : [];
      refs.forEach((ref, index) => {
        const dict = lookupPdfValue(pdfDoc, ref);
        const candidateSubtype = normalizePdfAnnotationSubtype(
          String(dict?.get?.(PDFName.of('Subtype')) || ''),
        );
        if (candidateSubtype === subtype) matches.push(index);
      });
      // Print may receive a pdf.js runtime id after state hydration. A lone
      // native annotation of the same subtype is still safe to replace; more
      // than one candidate fails closed.
      if (matches.length === 1) indices = matches;
    }
    if (indices.length === 0) {
      exportDiagnostics[fields.misses] += 1;
      continue;
    }
    let pagePlan = removalsByPage.get(pageIndex);
    if (!pagePlan) {
      pagePlan = { annots, indices: new Map() };
      removalsByPage.set(pageIndex, pagePlan);
    }
    let newlyScheduled = 0;
    for (const index of indices) {
      if (!pagePlan.indices.has(index)) {
        pagePlan.indices.set(index, request.kind);
        newlyScheduled += 1;
      }
    }
    exportDiagnostics[fields.removed] += newlyScheduled;
  }

  for (const { annots, indices } of removalsByPage.values()) {
    // Popups and replies point back to their parent. Leaving either link
    // intact keeps the removed contents reachable in the exported PDF.
    const removed = new Set([...indices.keys()].map(index => annots.get(index)));
    for (let index = annots.size() - 1; index >= 0; index -= 1) {
      const entry = pdfDoc.context.lookup(annots.get(index));
      if (indices.has(index) || (entry instanceof PDFDict
        && entry.get(PDFName.of('Subtype')) === PDFName.of('Popup')
        && removed.has(entry.get(PDFName.of('Parent'))))) {
        annots.remove(index);
      } else if (entry instanceof PDFDict && removed.has(entry.get(PDFName.of('IRT')))) {
        // A surviving reply becomes a standalone comment.
        entry.delete(PDFName.of('IRT'));
        entry.delete(PDFName.of('RT'));
      }
    }
  }
};

/**
 * The PDF without the marks Survey reads out of it: the ones it shows as its
 * own (`annotationsByPage`, hidden layers too) and the ones deleted here. For a
 * job file, where each mark travels beside the PDF and would come in twice.
 * Links and form fields stay the PDF's. The same bytes when there are none.
 */
export async function withoutNativeCopies(bytes, { annotationsByPage = {}, deletedPdfAnnotations = [], surveyMarkers = {}, importMarker = null } = {}) {
  const requestOf = (kind, pageNumber, mark) => ({
    kind, pageNumber: Number(pageNumber),
    pdfAnnotationId: mark.pdfAnnotationId || mark.data?.pdfAnnotationId,
    pdfAnnotationType: mark.pdfAnnotationType || mark.data?.pdfAnnotationType,
    pdfNativeAnnotationIdentity: mark.data?.pdfNativeAnnotationIdentity || mark.pdfNativeAnnotationIdentity || null,
  });
  const requests = [
    ...Object.entries(annotationsByPage || {}).flatMap(([page, entry]) => (entry?.objects || [])
      .filter((mark) => isPdfImportedObject(mark) && !isFormFieldObject(mark))
      .map((mark) => requestOf('edited', page, mark)).filter(({ pdfAnnotationType }) => normalizePdfAnnotationSubtype(pdfAnnotationType) !== 'link')),
    ...(deletedPdfAnnotations || []).map((entry) => requestOf('deleted', entry.pageNumber, entry)),
  ].filter(({ pdfAnnotationId }) => pdfAnnotationId);
  if (!requests.length && !importMarker) return bytes;
  const pdfDoc = sizeEveryPage(await PDFDocument.load(bytes, { updateMetadata: false }));
  const copies = dropSurveyCopies(pdfDoc, { annotationsByPage, surveyMarkers, importMarker });
  const found = { editedImportedNativeCopiesRemoved: 0, editedImportedNativeCopiesRemoveMisses: 0, deletedImportedNativeCopiesRemoved: 0, deletedImportedNativeCopiesRemoveMisses: 0 };
  applyNativePdfAnnotationRemovalPlan({ pdfDoc, requests, annotationsByPage, exportDiagnostics: found });
  return copies || found.editedImportedNativeCopiesRemoved || found.deletedImportedNativeCopiesRemoved ? pdfDoc.save({ addDefaultPage: false, ...keepTagInSight(pdfDoc) }) : bytes;
}

const PDF_ANNOTATION_FLAG_INVISIBLE = 1;
const PDF_ANNOTATION_FLAG_HIDDEN = 2;
const PDF_ANNOTATION_FLAG_PRINT = 4;
const PDF_ANNOTATION_FLAG_NO_VIEW = 32;

// A mark Survey wrote itself. Until KAL-975 those went out with no /F at all.
const isSurveyAuthoredNativeAnnotation = (dict) => (
  [PDF_APP_ANNOTATION_METADATA_KEY, PDF_COUNTER_METADATA_KEY, PDF_CALLOUT_METADATA_KEY]
    .some((key) => dict?.get?.(PDFName.of(key)) !== undefined)
);

// Which Survey mark a dict in the file was written from, or null.
const surveyMarkIdOfDict = (pdfDoc, dict) => {
  const blob = (key) => decodePdfLibText(lookupPdfValue(pdfDoc, dict.get(PDFName.of(key))));
  const callout = parsePdfCalloutMetadata(blob(PDF_CALLOUT_METADATA_KEY));
  if (callout) return callout.id ? String(callout.id) : null;
  const metadata = parsePdfAppAnnotationMetadata(blob(PDF_APP_ANNOTATION_METADATA_KEY))
    || parsePdfCounterMetadata(blob(PDF_COUNTER_METADATA_KEY));
  return metadata?.id ? String(metadata.id) : null;
};

/**
 * A file Survey exported holds a copy of every mark. Once it is the document's
 * own file (uploaded as a new version, or back in place), Survey writes those
 * marks again on the next export, so the file's copies must go first, or each
 * mark goes out twice and a deleted one still goes out.
 *
 * `documentMarks` is the WHOLE document, hidden layers and other modules
 * included: `{ annotationsByPage, surveyMarkers, importMarker }`. A copy goes when its mark is one of Survey's own, or when the file's marks were
 * read in (`importMarker`) and no mark has its id: it was deleted. The copy of
 * a mark read in from this file stays: that one is the mark.
 */
const dropSurveyCopies = (pdfDoc, documentMarks) => {
  if (!documentMarks) return 0;
  const own = new Set();
  const fromFile = new Set(); // `<page>:<id>`; a duplicated page repeats the file's copy, and its mark is a new one
  const sort = (mark, page, id) => {
    if (!mark) return;
    const imported = isPdfImportedObject(mark) || isPdfImportedObject(mark.data);
    [id, mark.id, mark.annotationId, mark.data?.id].filter(Boolean)
      .forEach((value) => (imported ? fromFile.add(`${page}:${value}`) : own.add(String(value))));
    [mark.pdfAnnotationId, mark.data?.pdfAnnotationId].filter(Boolean).forEach((value) => fromFile.add(`${page}:${value}`));
  };
  Object.entries(documentMarks.annotationsByPage || {}).forEach(([page, entry]) => (entry?.objects || []).forEach((mark) => sort(mark, Number(page))));
  Object.entries(documentMarks.surveyMarkers || {}).forEach(([id, mark]) => sort(mark, Number(mark?.pageNumber), id));
  // A page of the file that could not be read holds marks nobody has seen.
  const readIn = Boolean(documentMarks.importMarker) && !documentMarks.importMarker.incompletePages?.length;
  let dropped = 0;
  pdfDoc.getPages().forEach((page, pageIndex) => {
    const annots = page.node.lookup(PDFName.of('Annots'));
    if (!(annots instanceof PDFArray)) return;
    const gone = new Set();
    annots.asArray().forEach((ref) => {
      const dict = lookupPdfValue(pdfDoc, ref);
      if (!(dict instanceof PDFDict) || !isSurveyAuthoredNativeAnnotation(dict)) return;
      const id = surveyMarkIdOfDict(pdfDoc, dict);
      if (!id) return;
      const rawId = ref instanceof PDFRef ? `${ref.objectNumber}R${ref.generationNumber || ''}` : null;
      if ([id, rawId].some((value) => value && fromFile.has(`${pageIndex + 1}:${value}`))) return;
      if (own.has(id) || readIn) gone.add(ref);
    });
    if (!gone.size) return;
    for (let index = annots.size() - 1; index >= 0; index -= 1) {
      const ref = annots.get(index);
      const dict = lookupPdfValue(pdfDoc, ref);
      const popupOfGone = dict instanceof PDFDict
        && dict.get(PDFName.of('Subtype')) === PDFName.of('Popup')
        && gone.has(dict.get(PDFName.of('Parent')));
      if (gone.has(ref) || popupOfGone) {
        annots.remove(index);
        if (!popupOfGone) dropped += 1;
      } else if (dict instanceof PDFDict && gone.has(dict.get(PDFName.of('IRT')))) {
        // A reply someone wrote in another app stays, as a comment of its own.
        dict.delete(PDFName.of('IRT'));
        dict.delete(PDFName.of('RT'));
      }
    }
  });
  return dropped;
};

// `onScreen`: Flattened export burns in what the page shows, so the Print flag
// does not count there. Paper does follow it.
const nativeAnnotationPrintsWithScreen = (pdfDoc, dict, onScreen = false) => {
  const rawFlags = dict?.get?.(PDFName.of('F'));
  const flags = rawFlags === undefined ? 0 : readPdfNativeNumber(pdfDoc, rawFlags);
  if (!Number.isInteger(flags)) return false;
  return (onScreen
    || Boolean(flags & PDF_ANNOTATION_FLAG_PRINT)
    || (rawFlags === undefined && isSurveyAuthoredNativeAnnotation(dict)))
    && !(flags & PDF_ANNOTATION_FLAG_INVISIBLE)
    && !(flags & PDF_ANNOTATION_FLAG_HIDDEN)
    && !(flags & PDF_ANNOTATION_FLAG_NO_VIEW);
};

const nativeAnnotationMatchesForObject = (pdfDoc, pageIndex, obj) => {
  const page = pdfDoc.getPage(pageIndex);
  const annots = page.node.lookup(PDFName.of('Annots'));
  const pdfAnnotationId = obj?.pdfAnnotationId || obj?.data?.fieldId || obj?.fieldId;
  if (!(annots instanceof PDFArray) || !pdfAnnotationId) return [];
  return findMatchingNativePdfAnnotationIndices(pdfDoc, annots, pdfAnnotationId, {
    pageIndex,
    pdfAnnotationType: obj?.pdfAnnotationType || obj?.data?.pdfAnnotationType || null,
    pdfNativeAnnotationIdentity:
      obj?.data?.pdfNativeAnnotationIdentity
      || obj?.pdfNativeAnnotationIdentity
      || null,
  });
};

const importedObjectAllowsPrint = (pdfDoc, pageIndex, obj, onScreen = false) => {
  if (!isPdfImportedObject(obj)) return true;
  const page = pdfDoc.getPage(pageIndex);
  const annots = page.node.lookup(PDFName.of('Annots'));
  if (!(annots instanceof PDFArray)) return true;
  const indices = nativeAnnotationMatchesForObject(pdfDoc, pageIndex, obj);
  if (indices.length === 0) return true;
  return indices.every((index) => {
    const dict = pdfDoc.context.lookupMaybe(annots.get(index), PDFDict);
    return dict instanceof PDFDict && nativeAnnotationPrintsWithScreen(pdfDoc, dict, onScreen);
  });
};

const isLinkOrRedact = (dict) => [PDFName.of('Link'), PDFName.of('Redact')].includes(dict.get(PDFName.of('Subtype')));

// Browser print starts with the source PDF. Keep only native dictionaries that
// still back a screen object and are allowed by /F. Every other native annot is
// absent from the app view, so leaving it for pdf.js would leak hidden content.
// `flattenedExport` (a file, not paper): page links stay live, and whatever has
// no app-side copy is burned in too, so no mark is left that can be moved.
const stripNativeAnnotationsNotOnScreen = (pdfDoc, annotationsByPage, { flattenedExport = false } = {}) => {
  const diagnostics = { kept: 0, removed: 0, removedByFlags: 0 };
  pdfDoc.getPages().forEach((page, pageIndex) => {
    const annots = page.node.lookup(PDFName.of('Annots'));
    if (!(annots instanceof PDFArray)) return;
    const pageNumber = pageIndex + 1;
    const objects = annotationsByPage?.[pageNumber]?.objects
      || annotationsByPage?.[String(pageNumber)]?.objects
      || [];
    const keepIndices = new Set();
    for (const obj of objects) {
      // Form fields are drawn by flattenFormWidgetsForPrint before this runs.
      if (!isPdfImportedObject(obj) || isFormFieldObject(obj)) continue;
      for (const index of nativeAnnotationMatchesForObject(pdfDoc, pageIndex, obj)) {
        const dict = pdfDoc.context.lookupMaybe(annots.get(index), PDFDict);
        if (!(dict instanceof PDFDict) || !nativeAnnotationPrintsWithScreen(pdfDoc, dict, flattenedExport)) continue;
        if (flattenedExport && !isLinkOrRedact(dict) && bakeNormalAppearance(page, dict, 'Mark')) continue;
        keepIndices.add(index);
      }
    }
    for (let index = annots.size() - 1; index >= 0; index -= 1) {
      if (keepIndices.has(index)) {
        diagnostics.kept += 1;
        continue;
      }
      const dict = pdfDoc.context.lookupMaybe(annots.get(index), PDFDict);
      if (
        flattenedExport
        && dict instanceof PDFDict
        && dict.get(PDFName.of('Subtype')) === PDFName.of('Link')
        && nativeAnnotationPrintsWithScreen(pdfDoc, dict, true)
      ) {
        diagnostics.kept += 1;
        continue;
      }
      // Pending /Redact marks have no fabric object but ARE on screen (the
      // redaction mark layer draws their red outline); the export sanitiser
      // below turns them into the same hollow outline for paper. Keep them.
      if (
        dict instanceof PDFDict
        && dict.get(PDFName.of('Subtype')) === PDFName.of('Redact')
        && nativeAnnotationPrintsWithScreen(pdfDoc, dict, flattenedExport)
      ) {
        keepIndices.add(index);
        diagnostics.kept += 1;
        continue;
      }
      if (dict instanceof PDFDict && !nativeAnnotationPrintsWithScreen(pdfDoc, dict)) {
        diagnostics.removedByFlags += 1;
      }
      annots.remove(index);
      diagnostics.removed += 1;
    }
  });
  return diagnostics;
};

const reorderManagedAnnotationsToAppDrawOrder = (
  pdfDoc,
  annotationsByPage,
  attachedEntries,
) => {
  const refsByObject = new Map();
  const refsById = new Map();
  for (const { item, refs } of attachedEntries) {
    refsByObject.set(item.object, refs);
    const id = item.id || getObjectId(item.object);
    if (id) refsById.set(String(id), refs);
  }

  pdfDoc.getPages().forEach((page, pageIndex) => {
    const annots = page.node.lookup(PDFName.of('Annots'));
    if (!(annots instanceof PDFArray)) return;
    const objects = annotationsByPage?.[pageIndex + 1]?.objects
      || annotationsByPage?.[String(pageIndex + 1)]?.objects
      || [];
    const desired = [];
    for (const obj of objects) {
      let refs = refsByObject.get(obj) || refsById.get(String(getObjectId(obj) || '')) || [];
      if (isPdfImportedObject(obj) || isFormFieldObject(obj)) {
        refs = nativeAnnotationMatchesForObject(pdfDoc, pageIndex, obj)
          .map((index) => annots.get(index));
      }
      for (const ref of refs) if (!desired.includes(ref)) desired.push(ref);
    }
    if (desired.length < 2) return;
    const rank = new Map(desired.map((ref, index) => [ref, index]));
    const slots = annots.asArray()
      .map((ref, index) => ({ ref, index }))
      .filter(({ ref }) => rank.has(ref));
    if (slots.length < 2) return;
    const sorted = slots.map(({ ref }) => ref).sort((left, right) => rank.get(left) - rank.get(right));
    slots.forEach(({ index }, slotIndex) => annots.set(index, sorted[slotIndex]));
  });
};

const parsePdfDrawColor = (value, fallback = '#000000') => {
  if (value === null || value === undefined || value === '' || value === 'transparent') return null;
  const text = String(value || fallback).trim();
  const rgba = text.match(/^rgba?\(([^)]+)\)$/i);
  if (rgba) {
    const parts = rgba[1].split(',').map((part) => Number.parseFloat(part.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
      return {
        color: rgb(
          Math.max(0, Math.min(255, parts[0])) / 255,
          Math.max(0, Math.min(255, parts[1])) / 255,
          Math.max(0, Math.min(255, parts[2])) / 255,
        ),
        opacity: Number.isFinite(parts[3]) ? Math.max(0, Math.min(1, parts[3])) : 1,
      };
    }
  }
  return { color: hexToRGB(text || fallback), opacity: 1 };
};

const getObjNumber = (obj, key, fallback = 0) => {
  const value = Number(obj?.[key]);
  return Number.isFinite(value) ? value : fallback;
};

const getPdfY = (pageHeight, appY) => pageHeight - appY;

/**
 * WHERE A LINE / ARROW ACTUALLY IS, for the exporter and the flattener.
 *
 * 2026-09-10 — the writers used to read `obj.x1..y2` as absolute page
 * coordinates. That is only true for a PDF-IMPORTED line (left/top/width/
 * height all zero); a line the user draws in the app stores them CENTER-
 * RELATIVE, per fabric's calcLinePoints contract (buildLineCommitJSON), and
 * the renderer resolves them through getLineEndpoints. Reading the raw fields
 * put an app-drawn line's /L a whole half-diagonal away from the ink — far
 * enough that the export's own page-geometry guard threw it out, so a drawn
 * line or arrow reached the exported PDF as NOTHING at all (measured: a line
 * from (100,80) to (300,200) on a 400x300 page exported 0 annotations).
 *
 * `obj.angle` was ignored as well, though the screen rotates the whole line
 * about its curve-inclusive bbox centre (renderLine / drawLine, both via
 * computeLineBboxCenter). Resolving both here, off the SAME helpers the
 * renderer uses, is what keeps app SVG, /AP and flattened print on the same
 * two points. Objects that already carry absolute coordinates (imported
 * lines, and the synthetic `{type:'line', x1..y2}` pieces the callout
 * flattener builds) come back unchanged: their centre is (0, 0).
 *
 * @returns {{x1:number,y1:number,x2:number,y2:number,midpoint:{x,y}|null}}
 */
const resolveLineWorldGeometry = (obj) => {
  const endpoints = getLineEndpoints({
    left: getObjNumber(obj, 'left'),
    top: getObjNumber(obj, 'top'),
    width: getObjNumber(obj, 'width'),
    height: getObjNumber(obj, 'height'),
    x1: getObjNumber(obj, 'x1'),
    y1: getObjNumber(obj, 'y1'),
    x2: getObjNumber(obj, 'x2'),
    y2: getObjNumber(obj, 'y2'),
  });
  const rawMidpoint = obj?.data?.midpoint;
  const midpoint = rawMidpoint
    && Number.isFinite(Number(rawMidpoint.x))
    && Number.isFinite(Number(rawMidpoint.y))
    ? { x: Number(rawMidpoint.x), y: Number(rawMidpoint.y) }
    : null;
  const angle = Number(obj?.angle) || 0;
  if (!angle) return { ...endpoints, midpoint };
  const pivot = computeLineBboxCenter(endpoints, midpoint);
  const start = rotateAppPoint({ x: endpoints.x1, y: endpoints.y1 }, pivot, angle);
  const end = rotateAppPoint({ x: endpoints.x2, y: endpoints.y2 }, pivot, angle);
  return {
    x1: start.x,
    y1: start.y,
    x2: end.x,
    y2: end.y,
    midpoint: midpoint ? rotateAppPoint(midpoint, pivot, angle) : null,
  };
};

const resolvedPdfPaint = (value, fallback) => {
  const paint = parsePdfDrawColor(value, fallback);
  if (paint) return paint;
  return value === null || value === undefined || value === ''
    ? parsePdfDrawColor(fallback)
    : null;
};

const rotateAppPoint = (point, center, angleDeg) => {
  if (!angleDeg) return point;
  const angle = Number(angleDeg) * Math.PI / 180;
  const cos = Math.cos(angle); const sin = Math.sin(angle);
  const dx = point.x - center.x; const dy = point.y - center.y;
  return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
};

const withPrintPageTransform = (page, viewportHeight, draw) => {
  const geometry = getTextMarkupPageGeometry(page, viewportHeight);
  const origin = viewportPointToPdfPoint({ x: 0, y: 0 }, geometry);
  const xBasis = viewportPointToPdfPoint({ x: 1, y: 0 }, geometry);
  const yBasis = viewportPointToPdfPoint({ x: 0, y: 1 }, geometry);
  const dx = { x: xBasis.x - origin.x, y: xBasis.y - origin.y };
  const dy = { x: yBasis.x - origin.x, y: yBasis.y - origin.y };
  // Existing draw helpers author a virtual, viewport-sized PDF page where
  // app y-down is flipped around viewportHeight. Map that virtual y-up space
  // into the real rotated CropBox once for every annotation on the page.
  const e = origin.x + viewportHeight * dy.x;
  const f = origin.y + viewportHeight * dy.y;
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(dx.x, dx.y, -dy.x, -dy.y, e, f),
  );
  try { return draw(); } finally { page.pushOperators(popGraphicsState()); }
};

// ---------------------------------------------------------------------------
// /Annots page frame (2026-09-09).
//
// Every annotation writer above authors a VIRTUAL page: a viewport-sized,
// un-rotated, origin-at-zero page where app y-down is flipped around the
// app's page height (`pageHeight - y`). The app's page size is pdf.js'
// default viewport (CropBox-sized, /Rotate applied) and the importer maps
// /Rect and every coordinate array back through that same rotated viewport,
// so on a /Rotate 90/180/270 page or a page whose CropBox/MediaBox does not
// start at (0, 0) the virtual frame is NOT PDF user space: the exported
// annotation landed rotated and/or shifted by the box origin while the
// print/flatten path (withPrintPageTransform) was right. The single fix is
// the affine below - the same viewport -> user-space mapping the flattener
// and the text-markup adapters already use - applied ONCE to every dict the
// /Annots exporter registers: /Rect, /RD, /Vertices, /QuadPoints, /L, /CL,
// /InkList and the /AP form /Matrix (so the viewer's BBox -> /Rect fit stays
// a pure translation and the appearance turns with the page).
const PAGE_FRAME_IDENTITY_EPSILON = 1e-9;

const applyPdfMatrixToPoint = (matrix, x, y) => ({
  x: matrix[0] * x + matrix[2] * y + matrix[4],
  y: matrix[1] * x + matrix[3] * y + matrix[5],
});

// `first` then `second` (PDF row-vector convention: first x second).
const composePdfMatrices = (first, second) => [
  first[0] * second[0] + first[1] * second[2],
  first[0] * second[1] + first[1] * second[3],
  first[2] * second[0] + first[3] * second[2],
  first[2] * second[1] + first[3] * second[3],
  first[4] * second[0] + first[5] * second[2] + second[4],
  first[4] * second[1] + first[5] * second[3] + second[5],
];

/**
 * Affine [a b c d e f] taking the virtual (viewport-sized, y-up, origin 0)
 * page the annotation writers author into the page's real user space. Null
 * when the two frames coincide (unrotated page with a zero-origin box whose
 * height matches the app's), so the common case costs nothing.
 */
const getAnnotationPageFrameMatrix = (page, viewportHeight) => {
  const geometry = getTextMarkupPageGeometry(page, viewportHeight);
  const origin = viewportPointToPdfPoint({ x: 0, y: 0 }, geometry);
  const xBasis = viewportPointToPdfPoint({ x: 1, y: 0 }, geometry);
  const yBasis = viewportPointToPdfPoint({ x: 0, y: 1 }, geometry);
  const dx = { x: xBasis.x - origin.x, y: xBasis.y - origin.y };
  const dy = { x: yBasis.x - origin.x, y: yBasis.y - origin.y };
  const height = Number(viewportHeight) || 0;
  // Virtual (X, Y) = (u, H - v)  =>  P = origin + X * dx + (H - Y) * dy.
  const matrix = [
    dx.x, dx.y,
    -dy.x, -dy.y,
    origin.x + height * dy.x,
    origin.y + height * dy.y,
  ];
  const identity = [1, 0, 0, 1, 0, 0];
  const isIdentity = matrix.every((value, index) => Math.abs(value - identity[index]) <= PAGE_FRAME_IDENTITY_EPSILON);
  return isIdentity ? null : matrix;
};

const mapPdfRectThroughMatrix = (rect, matrix) => {
  const corners = [
    applyPdfMatrixToPoint(matrix, rect[0], rect[1]),
    applyPdfMatrixToPoint(matrix, rect[2], rect[1]),
    applyPdfMatrixToPoint(matrix, rect[2], rect[3]),
    applyPdfMatrixToPoint(matrix, rect[0], rect[3]),
  ];
  return [
    Math.min(...corners.map((point) => point.x)),
    Math.min(...corners.map((point) => point.y)),
    Math.max(...corners.map((point) => point.x)),
    Math.max(...corners.map((point) => point.y)),
  ];
};

const pdfNumberArray = (pdfDoc, values) => pdfDoc.context.obj(values.map((value) => PDFNumber.of(value)));

// Exact readers: the native-dedupe readers above round to a few decimals,
// which must not nudge a coordinate that is only changing frames.
const readPdfExactNumberArray = (pdfDoc, value) => {
  const resolved = lookupPdfValue(pdfDoc, value);
  if (!resolved || typeof resolved.asArray !== 'function') return null;
  const numbers = resolved.asArray().map((entry) => {
    const item = lookupPdfValue(pdfDoc, entry);
    return typeof item?.asNumber === 'function' ? item.asNumber() : Number(item);
  });
  return numbers.every(Number.isFinite) ? numbers : null;
};

const readPdfExactNestedNumberArrays = (pdfDoc, value) => {
  const resolved = lookupPdfValue(pdfDoc, value);
  if (!resolved || typeof resolved.asArray !== 'function') return null;
  const arrays = resolved.asArray().map((entry) => readPdfExactNumberArray(pdfDoc, entry));
  return arrays.every(Array.isArray) ? arrays : null;
};

const remapPdfPointArray = (pdfDoc, dict, key, matrix) => {
  const values = readPdfExactNumberArray(pdfDoc, dict.get(PDFName.of(key)));
  if (!Array.isArray(values) || values.length % 2 !== 0) return;
  const mapped = [];
  for (let index = 0; index + 1 < values.length; index += 2) {
    const point = applyPdfMatrixToPoint(matrix, values[index], values[index + 1]);
    mapped.push(point.x, point.y);
  }
  dict.set(PDFName.of(key), pdfNumberArray(pdfDoc, mapped));
};

const remapAppearanceStreamMatrix = (pdfDoc, streamRef, matrix, remappedStreams) => {
  const stream = lookupPdfValue(pdfDoc, streamRef);
  const dict = stream?.dict instanceof PDFDict ? stream.dict : null;
  if (!dict) return;
  if (remappedStreams.has(stream)) return; // shared between /N, /D, /R
  remappedStreams.add(stream);
  const existing = readPdfExactNumberArray(pdfDoc, dict.get(PDFName.of('Matrix')));
  const current = Array.isArray(existing) && existing.length === 6 ? existing : [1, 0, 0, 1, 0, 0];
  dict.set(PDFName.of('Matrix'), pdfNumberArray(pdfDoc, composePdfMatrices(current, matrix)));
};

const remapAppearanceDictMatrices = (pdfDoc, dict, matrix, remappedStreams) => {
  const ap = lookupPdfValue(pdfDoc, dict.get(PDFName.of('AP')));
  if (!(ap instanceof PDFDict)) return;
  for (const key of ['N', 'D', 'R']) {
    const entry = ap.get(PDFName.of(key));
    if (entry === undefined) continue;
    const resolved = lookupPdfValue(pdfDoc, entry);
    if (resolved instanceof PDFDict) {
      // Appearance sub-dictionary (one stream per appearance state).
      resolved.entries().forEach(([, stateRef]) => remapAppearanceStreamMatrix(pdfDoc, stateRef, matrix, remappedStreams));
    } else {
      remapAppearanceStreamMatrix(pdfDoc, entry, matrix, remappedStreams);
    }
  }
};

// A page whose unit is more than one point (/UserUnit) needs smaller numbers for
// the same line and the same letters: /Border, /BS /W and the size in /DA.
const scaleAnnotationSizes = (pdfDoc, dict, scale) => {
  if (Math.abs(scale - 1) <= PAGE_FRAME_IDENTITY_EPSILON) return;
  const border = readPdfExactNumberArray(pdfDoc, dict.get(PDFName.of('Border')));
  if (border?.length >= 3) dict.set(PDFName.of('Border'), pdfNumberArray(pdfDoc, border.map((value) => value * scale)));
  const style = lookupPdfValue(pdfDoc, dict.get(PDFName.of('BS')));
  const width = style instanceof PDFDict ? lookupPdfValue(pdfDoc, style.get(PDFName.of('W'))) : null;
  if (width instanceof PDFNumber) style.set(PDFName.of('W'), PDFNumber.of(width.asNumber() * scale));
  const da = lookupPdfValue(pdfDoc, dict.get(PDFName.of('DA')));
  if (typeof da?.decodeText === 'function') {
    dict.set(PDFName.of('DA'), pdfTextString(da.decodeText()
      .replace(/([\d.]+)(\s+Tf\b)/, (_, size, tail) => `${Number((Number(size) * scale).toFixed(4))}${tail}`)));
  }
};

/**
 * Move one freshly written annotation dict (and its appearance forms) from
 * the writers' virtual frame into the page's real user space. Idempotence is
 * the caller's job: call it exactly once per created ref.
 */
const remapAnnotationRefToPageFrame = (pdfDoc, ref, matrix, remappedStreams = new Set()) => {
  if (!matrix) return;
  const dict = lookupPdfValue(pdfDoc, ref);
  if (!(dict instanceof PDFDict)) return;
  const rect = readPdfExactNumberArray(pdfDoc, dict.get(PDFName.of('Rect')));
  if (Array.isArray(rect) && rect.length === 4) {
    const mappedRect = mapPdfRectThroughMatrix(rect, matrix);
    // /RD [left, top, right, bottom] is the inset from /Rect to the base
    // shape in user space, so it turns with the page: rebuild it from the
    // remapped base rectangle instead of permuting by hand.
    const rd = readPdfExactNumberArray(pdfDoc, dict.get(PDFName.of('RD')));
    if (Array.isArray(rd) && rd.length === 4) {
      const inner = mapPdfRectThroughMatrix(
        [rect[0] + rd[0], rect[1] + rd[3], rect[2] - rd[2], rect[3] - rd[1]],
        matrix,
      );
      dict.set(PDFName.of('RD'), pdfNumberArray(pdfDoc, [
        inner[0] - mappedRect[0],
        mappedRect[3] - inner[3],
        mappedRect[2] - inner[2],
        inner[1] - mappedRect[1],
      ].map((value) => Math.max(0, value))));
    }
    dict.set(PDFName.of('Rect'), pdfNumberArray(pdfDoc, mappedRect));
  }
  for (const key of ['Vertices', 'QuadPoints', 'L', 'CL']) {
    if (dict.get(PDFName.of(key)) !== undefined) remapPdfPointArray(pdfDoc, dict, key, matrix);
  }
  const inkList = lookupPdfValue(pdfDoc, dict.get(PDFName.of('InkList')));
  if (inkList instanceof PDFArray) {
    const strokes = readPdfExactNestedNumberArrays(pdfDoc, inkList);
    if (Array.isArray(strokes)) {
      dict.set(PDFName.of('InkList'), pdfDoc.context.obj(strokes.map((stroke) => {
        const mapped = [];
        for (let index = 0; index + 1 < stroke.length; index += 2) {
          const point = applyPdfMatrixToPoint(matrix, stroke[index], stroke[index + 1]);
          mapped.push(point.x, point.y);
        }
        return pdfNumberArray(pdfDoc, mapped);
      })));
    }
  }
  scaleAnnotationSizes(pdfDoc, dict, Math.hypot(matrix[0], matrix[1]));
  remapAppearanceDictMatrices(pdfDoc, dict, matrix, remappedStreams);
};

/**
 * Nightly 'link-tool': the /D array for a link to a page (/Fit) or to a box
 * on it (/FitR, the box in that page's real user space). Null when the page
 * is not in the file.
 */
const linkDestinationFor = (pdfDoc, pageSizes, pageNumber, box) => {
  const target = pdfDoc.getPages()[Number(pageNumber) - 1];
  if (!target) return null;
  if (!box) return [target.ref, PDFName.of('Fit')];
  const size = pageSizes?.[String(pageNumber)] || pageSizes?.[pageNumber];
  const viewportHeight = Number(size?.height) || target.getHeight();
  const virtualRect = [box.x, viewportHeight - (box.y + box.height), box.x + box.width, viewportHeight - box.y];
  const matrix = getAnnotationPageFrameMatrix(target, viewportHeight);
  const [l, b, r, t] = matrix ? mapPdfRectThroughMatrix(virtualRect, matrix) : virtualRect;
  return [target.ref, PDFName.of('FitR'), ...[l, b, r, t].map((n) => PDFNumber.of(Math.round(n * 100) / 100))];
};

/**
 * Give one ALREADY-REGISTERED annotation dict the /AP /N form that `draw`
 * paints, plus the /Rect that form's box maps to.
 *
 * 2026-09-10 - this exists for the two families the per-shape writers above
 * cannot give an appearance to:
 *
 *   * a CALLOUT, which is a composite the app draws as one piece
 *     (drawFlattenedCallout) and exports as three annotations, so each part
 *     needs the slice of that one drawing it owns rather than the plain-shape
 *     /AP a lone /Line or /FreeText would get;
 *   * a TEXT MARKUP (highlight, underline, strikeout, squiggly), whose dict is
 *     built by the native-export adapters and carried no appearance at all.
 *
 * Both used to ship with NO /AP, so macOS Preview / Quick Look - which paints
 * only what an appearance stream says - showed NOTHING where the flattened
 * print drew a leader, an arrowhead, a labelled box or a marked line of text.
 *
 * `pageFrameMatrix` is for a caller that is ALREADY in the page's user space
 * (the text-markup adapters): the form is authored in the writers' virtual
 * frame, so the matrix moves it and /Rect is the mapped box. A caller whose
 * dict still goes through remapAnnotationRefToPageFrame passes nothing and
 * lets that pass compose the matrix, exactly as it does for every other /AP.
 *
 * @returns {boolean} whether an appearance was attached
 */
const applyFlattenedAppearanceToRef = (pdfDoc, ref, pageHeight, bounds, draw, options = {}) => {
  try {
    const dict = lookupPdfValue(pdfDoc, ref);
    if (!(dict instanceof PDFDict)) return false;
    // Never overwrite an appearance a writer already chose (a marked-for-
    // redaction overlay, say).
    if (dict.get(PDFName.of('AP')) !== undefined) return false;
    const appearance = buildFlattenedAppearanceForm(pdfDoc, pageHeight, bounds, draw);
    if (!appearance) return false;
    const matrix = options.pageFrameMatrix || null;
    if (matrix && !appearanceFormSetMatrix(pdfDoc, appearance.ref, matrix)) return false;
    dict.set(PDFName.of('AP'), pdfDoc.context.obj({ N: appearance.ref }));
    // /Rect IS the transformed /BBox, so the viewer's BBox -> /Rect fit stays
    // the identity and the ink lands where the print puts it.
    dict.set(PDFName.of('Rect'), pdfNumberArray(
      pdfDoc,
      matrix ? mapPdfRectThroughMatrix(appearance.rect, matrix) : appearance.rect,
    ));
    // /RD [left, top, right, bottom] (PDF 32000-1 12.5.6.8): the inset from
    // the padded appearance box back to the shape the user actually drew, so
    // an /AP-grown /Rect never loses where the base box was. `baseBounds` is
    // in app space (y-down), the frame every writer here authors in.
    const base = options.baseBounds;
    if (base && [base.minX, base.minY, base.maxX, base.maxY].every(Number.isFinite) && !matrix) {
      const rect = appearance.rect;
      const baseRect = [base.minX, pageHeight - base.maxY, base.maxX, pageHeight - base.minY];
      dict.set(PDFName.of('RD'), pdfNumberArray(pdfDoc, [
        Math.max(0, baseRect[0] - rect[0]),
        Math.max(0, rect[3] - baseRect[3]),
        Math.max(0, rect[2] - baseRect[2]),
        Math.max(0, baseRect[1] - rect[1]),
      ]));
    }
    return true;
  } catch (error) {
    console.warn('Failed to attach a flattened appearance stream:', error);
    return false;
  }
};

const fabricPolygonWorldPoints = (obj) => {
  const points = Array.isArray(obj?.points) ? obj.points : [];
  if (!points.length) return [];
  const scaleX = Number(obj?.scaleX ?? 1) || 1;
  const scaleY = Number(obj?.scaleY ?? 1) || 1;
  const offsetX = Number(obj?.pathOffset?.x) || 0;
  const offsetY = Number(obj?.pathOffset?.y) || 0;
  // Linear bounds: a hand-drawn polygon / ink path can hold more points than a
  // Math.min spread can take (see arrayExtrema.js).
  const box = linearBoundsOfPoints(points, { coerce: true });
  const center = {
    x: scaleX * ((box.minX + box.maxX) / 2 - offsetX),
    y: scaleY * ((box.minY + box.maxY) / 2 - offsetY),
  };
  // A curved polyline prints its smooth curve, cut finely (polySpline.js);
  // the turn centre stays the stored points' box centre, as on screen.
  const drawn = polySplineStep(obj) ? smoothPolylinePoints(obj) : points;
  return drawn.map((point) => {
    const local = { x: ((Number(point?.x) || 0) - offsetX) * scaleX, y: ((Number(point?.y) || 0) - offsetY) * scaleY };
    const rotated = rotateAppPoint(local, center, Number(obj?.angle) || 0);
    return { x: (Number(obj?.left) || 0) + rotated.x, y: (Number(obj?.top) || 0) + rotated.y };
  });
};

// GOTCHA (drawSvgPath origin trap — see drawFlattenedArrowheadSpec): emits
// RAW app-space (y-down) coordinates; the drawSvgPath call site MUST pass
// origin {x: 0, y: pageHeight}. Pre-flipping with getPdfY here lands the
// whole stroke at negative device y (off-page) because drawSvgPath negates
// path y around its origin, which defaults to the page BOTTOM-left.
const fabricPathToSvgPath = (pathData) => {
  if (!Array.isArray(pathData) || pathData.length === 0) return '';
  const parts = [];
  pathData.forEach((cmd) => {
    const command = cmd?.[0];
    if (command === 'M' || command === 'L') {
      parts.push(`${command} ${Number(cmd[1]) || 0} ${Number(cmd[2]) || 0}`);
    } else if (command === 'Q') {
      parts.push(`Q ${Number(cmd[1]) || 0} ${Number(cmd[2]) || 0} ${Number(cmd[3]) || 0} ${Number(cmd[4]) || 0}`);
    } else if (command === 'C') {
      parts.push(`C ${Number(cmd[1]) || 0} ${Number(cmd[2]) || 0} ${Number(cmd[3]) || 0} ${Number(cmd[4]) || 0} ${Number(cmd[5]) || 0} ${Number(cmd[6]) || 0}`);
    } else if (command === 'Z' || command === 'z') {
      // Closed subpaths matter for filled outline ink (multi-ring erased
      // geometry): dropping Z left rings open and the fill/stroke wrong.
      parts.push('Z');
    }
  });
  return parts.join(' ');
};

// Filled outline ink (native paper pen strokes and eraser-carved ink) paints
// on screen as a fill region with NO stroke — see renderPathToSvgAttrs. The
// print flattener must paint the same way. pdf-lib's drawSvgPath cannot
// express an even-odd fill (needed for erased ink's holes), so emit the raw
// operators mirroring drawSvgPath's origin/scale handling exactly.
const fabricPathToOperators = (pathData) => {
  const ops = [];
  const num = (value) => Number(value) || 0;
  (Array.isArray(pathData) ? pathData : []).forEach((cmd) => {
    const command = cmd?.[0];
    if (command === 'M') ops.push(moveTo(num(cmd[1]), num(cmd[2])));
    else if (command === 'L') ops.push(lineTo(num(cmd[1]), num(cmd[2])));
    else if (command === 'Q') ops.push(appendQuadraticCurve(num(cmd[1]), num(cmd[2]), num(cmd[3]), num(cmd[4])));
    else if (command === 'C') ops.push(appendBezierCurve(num(cmd[1]), num(cmd[2]), num(cmd[3]), num(cmd[4]), num(cmd[5]), num(cmd[6])));
    else if (command === 'Z' || command === 'z') ops.push(closePathOperator());
  });
  return trueQuadratics(ops);
};

const drawFilledOutlineInk = (page, pathData, pageHeight, attrs) => {
  const paint = parsePdfDrawColor(attrs.fill, '#000000');
  if (!paint) return 0;
  const pathOperators = fabricPathToOperators(pathData);
  if (!pathOperators.length) return 0;
  // The screen paints imported translucent ink (a wide multiply highlighter)
  // with the object's opacity and multiply blend; print must too, or a pale
  // wash on screen prints as a solid saturated bar (found on the desktop
  // print check, 2026-09-02; the web route did the same).
  // Imported ink carries its transparency in the fill's rgba alpha (paint.opacity),
  // app ink in the object's opacity; both must reach the paper.
  const opacity = Math.max(0, Math.min(1, Number(attrs.opacity ?? attrs.fillOpacity ?? 1) * (paint.opacity ?? 1)));
  const blendMode = attrs.blendMode === 'Multiply' ? BlendMode.Multiply : undefined;
  const graphicsStateKey = typeof page.maybeEmbedGraphicsState === 'function'
    ? page.maybeEmbedGraphicsState({ opacity, ...(blendMode ? { blendMode } : {}) })
    : undefined;
  const fillRuleOperator = attrs.fillRule === 'evenodd'
    ? PDFOperator.of(PDFOperatorNames.FillEvenOdd)
    : fillOperator();
  const { red, green, blue } = paint.color;
  const operators = [
    pushGraphicsState(),
    ...(graphicsStateKey ? [setGraphicsState(graphicsStateKey)] : []),
    translateOperator(0, pageHeight),
    scaleOperator(1, -1),
    setFillingRgbColor(red, green, blue),
  ];
  appendAllInto(operators, pathOperators);
  operators.push(fillRuleOperator, popGraphicsState());
  pushPdfOperators(page, operators);
  return 1;
};

const drawArrowHead = (page, { x1, y1, x2, y2, pageHeight, color, width }) => {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const size = Math.max(6, width * 4);
  const tipX = x2;
  const tipY = getPdfY(pageHeight, y2);
  const leftX = x2 - size * Math.cos(angle - Math.PI / 7);
  const leftY = getPdfY(pageHeight, y2 - size * Math.sin(angle - Math.PI / 7));
  const rightX = x2 - size * Math.cos(angle + Math.PI / 7);
  const rightY = getPdfY(pageHeight, y2 - size * Math.sin(angle + Math.PI / 7));
  page.drawLine({ start: { x: tipX, y: tipY }, end: { x: leftX, y: leftY }, color, thickness: width });
  page.drawLine({ start: { x: tipX, y: tipY }, end: { x: rightX, y: rightY }, color, thickness: width });
};

// UX (print flatten callout arrowhead): pdf-lib twin of paintArrowheadSpec
// (annotationCanvasPainter, canvas) and renderArrowheadFromSpec
// (svgAnnotationRenderers, SVG) — consumes the SAME buildArrowheadRenderSpec
// output, so the printed head is geometrically identical to the on-screen one
// for all 6 styles. Head size + coordinates are in page units, so the head
// scales with the page exactly like the rest of the annotation (locked zoom
// convention 2026-07-14).
// GOTCHA (verified by rasterizing a probe PDF, 2026-07-17): page.drawSvgPath
// negates path y (scale(1,-1)) relative to its origin, and the origin
// defaults to (0,0) at the page's BOTTOM-left — so passing pre-flipped
// getPdfY coordinates lands the path off-page. Filled/stroked triangle paths
// therefore draw with origin {x:0, y:pageHeight} and RAW app-space (y-down)
// coordinates; line/circle primitives use the normal getPdfY flip.
function drawFlattenedArrowheadSpec(page, spec, pageHeight) {
  if (!spec || spec.kind === 'none') return;
  const stroke = parsePdfDrawColor(spec.color || '#000000', '#000000');
  if (spec.kind === 'shapes') {
    // Drawboard's heads (Nightly 'line-endings'): one path per shape, mitre
    // joins (the PDF default) and butt caps, filled heads painted only.
    for (const shape of spec.shapes || []) {
      const fill = shape.fill && shape.fill !== 'none' ? parsePdfDrawColor(shape.fill, null) : null;
      const outlined = shape.stroke && shape.stroke !== 'none' && shape.strokeWidth > 0;
      const paint = {
        ...(fill ? { color: fill.color, opacity: fill.opacity } : {}),
        ...(outlined ? { borderColor: stroke.color, borderOpacity: stroke.opacity, borderWidth: shape.strokeWidth, borderLineCap: LineCapStyle.Butt } : { borderWidth: 0 }),
      };
      if (shape.type === 'circle') {
        page.drawCircle({ x: shape.cx, y: getPdfY(pageHeight, shape.cy), size: shape.r, ...paint });
      } else {
        drawSvgPathLinear(page, arrowheadShapePathD(shape), { x: 0, y: pageHeight, ...paint });
      }
    }
    return;
  }
  if (spec.kind === 'solidTriangle' || spec.kind === 'openTriangle') {
    // Same local triangle + rotation the shared spec's SVG transform encodes.
    const { headSize } = spec;
    const angleRad = ((spec.angleDeg || 0) * Math.PI) / 180;
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    const local = [
      [-headSize / 3, -headSize / 2],
      [(headSize * 2) / 3, 0],
      [-headSize / 3, headSize / 2],
    ];
    const pts = local.map(([lx, ly]) => [
      spec.tipX + (lx * cos) - (ly * sin),
      spec.tipY + (lx * sin) + (ly * cos),
    ]);
    const d = `M ${pts[0][0]} ${pts[0][1]} L ${pts[1][0]} ${pts[1][1]} L ${pts[2][0]} ${pts[2][1]} Z`;
    if (spec.kind === 'solidTriangle') {
      drawSvgPathLinear(page, d, {
        x: 0,
        y: pageHeight,
        color: stroke.color,
        opacity: stroke.opacity,
        borderWidth: 0,
      });
    } else {
      drawSvgPathLinear(page, d, {
        x: 0,
        y: pageHeight,
        borderColor: stroke.color,
        borderOpacity: stroke.opacity,
        borderWidth: spec.polygon.strokeWidth,
      });
    }
  } else if (spec.kind === 'openCircle') {
    const circleFill = spec.circle.fill && spec.circle.fill !== 'none' ? parsePdfDrawColor(spec.circle.fill, null) : null;
    page.drawCircle({
      x: spec.circle.cx,
      y: getPdfY(pageHeight, spec.circle.cy),
      size: spec.circle.r,
      borderColor: stroke.color,
      borderOpacity: stroke.opacity,
      borderWidth: spec.circle.strokeWidth,
      ...(circleFill ? { color: circleFill.color, opacity: circleFill.opacity } : {}),
    });
  } else if (spec.kind === 'vShape') {
    const pts = String(spec.polyline.points).split(' ').map((pair) => pair.split(',').map(Number));
    for (let i = 1; i < pts.length; i += 1) {
      page.drawLine({
        start: { x: pts[i - 1][0], y: getPdfY(pageHeight, pts[i - 1][1]) },
        end: { x: pts[i][0], y: getPdfY(pageHeight, pts[i][1]) },
        color: stroke.color,
        opacity: stroke.opacity,
        thickness: spec.polyline.strokeWidth,
      });
    }
  } else if (spec.kind === 'diamond' || spec.kind === 'square') {
    const angleRad = ((spec.angleDeg || 0) * Math.PI) / 180;
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    const pts = String(spec.polygon.points).split(' ').map((pair) => pair.split(',').map(Number))
      .map(([lx, ly]) => [spec.tipX + (lx * cos) - (ly * sin), spec.tipY + (lx * sin) + (ly * cos)]);
    const d = `M ${pts.map(([x, y]) => `${x} ${y}`).join(' L ')} Z`;
    const polyFill = spec.polygon.fill && spec.polygon.fill !== 'none' ? parsePdfDrawColor(spec.polygon.fill, null) : null;
    drawSvgPathLinear(page, d, {
      x: 0,
      y: pageHeight,
      borderColor: stroke.color,
      borderOpacity: stroke.opacity,
      borderWidth: spec.polygon.strokeWidth,
      ...(polyFill ? { color: polyFill.color, opacity: polyFill.opacity } : {}),
    });
  } else if (spec.kind === 'horizontalLine' || spec.kind === 'slash') {
    page.drawLine({
      start: { x: spec.line.x1, y: getPdfY(pageHeight, spec.line.y1) },
      end: { x: spec.line.x2, y: getPdfY(pageHeight, spec.line.y2) },
      color: stroke.color,
      opacity: stroke.opacity,
      thickness: spec.line.strokeWidth,
    });
  }
}

// Nightly 'measure-plus': a dimension line (a Length with data.measure.dim)
// in WORLD space. The layout is worked out in the mark's own unturned frame,
// exactly as the screen does it (dimensionMarkLayout: a dragged caption's
// offset and its elbow live in that frame), then every point is turned by the
// mark's angle about the clicked points' middle. Shared by the flattened
// print, the /AP writer and the /AP box (plainAppearanceGeometry).
const rotateAbout = (p, c, rad) => {
  const cos = Math.cos(rad); const sin = Math.sin(rad);
  const dx = p.x - c.x; const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
};
const dimensionWorldLayout = (obj, options = {}) => {
  if (!isDimensionMeasure(obj)) return null;
  const world = resolveLineWorldGeometry(obj);
  if (world.midpoint) return null; // a bent line keeps its plain look
  const angleDeg = Number(obj?.angle) || 0;
  const rad = (angleDeg * Math.PI) / 180;
  const c = { x: (world.x1 + world.x2) / 2, y: (world.y1 + world.y2) / 2 };
  const a = rotateAbout({ x: world.x1, y: world.y1 }, c, -rad);
  const b = rotateAbout({ x: world.x2, y: world.y2 }, c, -rad);
  const regularFont = options?.fonts?.regular || null;
  const measureText = regularFont
    ? (text, size) => {
      try { return regularFont.widthOfTextAtSize(dimensionCaptionPrintText(text), size); } catch { return 0; }
    }
    : undefined;
  const layout = dimensionMarkLayout(obj, { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, {
    pageSize: options?.pageSize || null,
    measureText,
  });
  if (!layout?.geo) return null;
  const turn = (p) => rotateAbout(p, c, rad);
  const { geo } = layout;
  return {
    ...layout,
    extensions: geo.extensions.map((pair) => pair.map(turn)),
    segments: geo.segments.map((pair) => pair.map(turn)),
    chevrons: geo.chevrons.map((points) => points.map(turn)),
    elbow: geo.elbow ? geo.elbow.map(turn) : null,
    caption: { ...turn(geo.caption), angle: geo.caption.angle + angleDeg },
  };
};

// The caption box's four corners in world space (for the /AP box).
const dimensionCaptionCorners = (dim) => {
  if (!dim?.lines?.length) return [];
  const hw = dim.captionWidth / 2 + DIMENSION_CAPTION_BG_PAD_PT; const hh = dim.captionHeight / 2 + DIMENSION_CAPTION_BG_PAD_PT;
  const rad = (dim.caption.angle * Math.PI) / 180;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => rotateAbout(
    { x: dim.caption.x + x, y: dim.caption.y + y }, dim.caption, rad,
  ));
};

// Helvetica (WinAnsi) has no prime marks; the plain ' and " read the same.
const dimensionCaptionPrintText = (text) => String(text ?? '').replace(/′/g, "'").replace(/″/g, '"');

// Nightly 'measure-plus': a measurement prints its reading as the screen
// shows it - the pill (at its 100% zoom size, 12 pt) and, on a Polylength or
// Perimeter, each side's caption. A dimension line draws its own caption.
// Pill colours are the screen's (svgAnnotationLayer renderMeasureLabel).
const MEASURE_PILL_FILL = '#ffffff';
const MEASURE_PILL_EDGE = '#d1d5db';
const MEASURE_PILL_TEXT = '#1f2937';
// The flag check, as an object so a Node test (no Nightly build there) can
// turn it on.
export const measureReadingsPrintGate = { on: () => isFeatureOn('measure-plus') };
const measurePrintReadings = (obj) => {
  if (!obj?.data?.measure || obj.visible === false || isDimensionMeasure(obj)) return null;
  if (!getMeasureKind(obj) || !measureReadingsPrintGate.on()) return null;
  const pageScale = obj.data.measure.scale || null;
  let label = null;
  try { label = buildMeasureLabel(obj, pageScale); } catch { label = null; }
  const totalAt = label ? polylengthTotalPlace(obj, pageScale) : null;
  if (totalAt) label = { ...label, ...totalAt };
  const pill = label ? layoutMeasureLabel(label, 1) : null;
  let captions = [];
  try { captions = measureSegmentCaptions(obj, obj.data.measure.ownScale ? obj.data.measure.scale : pageScale); } catch { captions = []; }
  if (!pill && !captions.length) return null;
  return { pill, captions };
};

// A turned box's corners (centre cx, cy; size w x h; angle in degrees).
const turnedBoxCorners = (cx, cy, w, h, angle) => {
  const rad = ((Number(angle) || 0) * Math.PI) / 180;
  const c = { x: cx, y: cy };
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
    .map(([x, y]) => rotateAbout({ x: cx + x, y: cy + y }, c, rad));
};

const measureCaptionHalo = (c) => c.fontPt * 0.2;
const measureCaptionBox = (c) => ({
  w: String(c.text).length * c.fontPt * 0.6 + 2 * measureCaptionHalo(c),
  h: c.fontPt * 1.2 + 2 * measureCaptionHalo(c),
});

function measureReadingCorners(obj) {
  const readings = measurePrintReadings(obj);
  if (!readings) return [];
  const out = [];
  if (readings.pill) {
    const { cx, cy, width, height, angle } = readings.pill;
    out.push(...turnedBoxCorners(cx, cy, width, height, angle));
  }
  readings.captions.forEach((c) => {
    const box = measureCaptionBox(c);
    out.push(...turnedBoxCorners(c.x, c.y, box.w, box.h, c.angle));
  });
  return out;
}

// One run of text centred on (cx, cy), turned by `angle`.
const drawCentredMeasureText = (page, pageHeight, text, { cx, cy, angle, size, font, color, opacity = 1, dx = 0, dy = 0 }) => {
  const shown = dimensionCaptionPrintText(text);
  let textWidth;
  try { textWidth = font.widthOfTextAtSize(shown, size); } catch { return false; }
  const centre = { x: cx, y: cy };
  const origin = rotateAbout({ x: cx - textWidth / 2 + dx, y: cy + size * 0.35 + dy }, centre, ((Number(angle) || 0) * Math.PI) / 180);
  try {
    page.drawText(shown, {
      x: origin.x,
      y: getPdfY(pageHeight, origin.y),
      size,
      font,
      color,
      opacity,
      rotate: degrees(-(Number(angle) || 0)),
    });
    return true;
  } catch {
    return false; // a character Helvetica can't draw: the reading stays in /Contents
  }
};

function drawFlattenedMeasureReadings(page, obj, pageHeight, fonts, offset = { x: 0, y: 0 }) {
  const readings = measurePrintReadings(obj);
  if (!readings) return 0;
  const ox = Number(offset?.x) || 0;
  const oy = Number(offset?.y) || 0;
  let drawn = 0;
  const font = fonts?.bold || fonts?.regular || null;
  const pill = readings.pill;
  if (pill) {
    // The pill: a rounded box (corners sampled) under the reading.
    const r = Math.max(0, Math.min(pill.radius, pill.width / 2, pill.height / 2));
    const hw = pill.width / 2; const hh = pill.height / 2;
    const pts = [];
    const arc = (cx, cy, from) => {
      for (let i = 0; i <= 6; i += 1) {
        const a = ((from + (90 * i) / 6) * Math.PI) / 180;
        pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
      }
    };
    arc(hw - r, hh - r, 0);
    arc(-hw + r, hh - r, 90);
    arc(-hw + r, -hh + r, 180);
    arc(hw - r, -hh + r, 270);
    const centre = { x: pill.cx + ox, y: pill.cy + oy };
    const rad = (pill.angle * Math.PI) / 180;
    const d = `${pts.map((p, i) => {
      const q = rotateAbout({ x: centre.x + p.x, y: centre.y + p.y }, centre, rad);
      return `${i ? 'L' : 'M'} ${q.x} ${q.y}`;
    }).join(' ')} Z`;
    const fill = parsePdfDrawColor(MEASURE_PILL_FILL, MEASURE_PILL_FILL);
    const edge = parsePdfDrawColor(MEASURE_PILL_EDGE, MEASURE_PILL_EDGE);
    drawSvgPathLinear(page, d, {
      x: 0,
      y: pageHeight,
      color: fill.color,
      opacity: 0.95,
      borderColor: edge.color,
      borderWidth: pill.fontSize / 12,
    });
    drawn += 1;
    if (font) {
      const ink = parsePdfDrawColor(MEASURE_PILL_TEXT, MEASURE_PILL_TEXT);
      pill.lines.forEach((line, i) => {
        const lineMid = (i - (pill.lines.length - 1) / 2) * pill.lineHeight;
        const along = rotateAbout({ x: centre.x, y: centre.y + lineMid }, centre, rad);
        if (drawCentredMeasureText(page, pageHeight, line, {
          cx: along.x, cy: along.y, angle: pill.angle, size: pill.fontSize, font, color: ink.color,
        })) drawn += 1;
      });
    }
  }
  const regular = fonts?.regular || null;
  if (regular && readings.captions.length) {
    // Side captions: the mark's colour on a white halo, as on screen.
    const ink = parsePdfDrawColor(obj?.stroke || '#000000', '#000000') || parsePdfDrawColor('#000000');
    const white = parsePdfDrawColor('#ffffff', '#ffffff');
    readings.captions.forEach((c) => {
      const base = { cx: c.x + ox, cy: c.y + oy, angle: c.angle, size: c.fontPt, font: regular };
      const h = measureCaptionHalo(c);
      [[-h, 0], [h, 0], [0, -h], [0, h], [-h * 0.7, -h * 0.7], [h * 0.7, -h * 0.7], [-h * 0.7, h * 0.7], [h * 0.7, h * 0.7]]
        .forEach(([dx, dy]) => drawCentredMeasureText(page, pageHeight, c.text, { ...base, color: white.color, dx, dy }));
      if (drawCentredMeasureText(page, pageHeight, c.text, { ...base, color: ink.color, opacity: ink.opacity ?? 1 })) drawn += 1;
    });
  }
  return drawn;
}

const drawFlattenedDimensionLine = (page, obj, pageHeight, dim, fonts) => {
  const stroke = parsePdfDrawColor(obj?.stroke || '#000000', '#000000') || parsePdfDrawColor('#000000');
  const width = Math.max(0.5, Number(obj?.strokeWidth) || 1);
  const dash = drawnDashArray(obj);
  const stroke2 = (from, to, thickness, lineCap, dashed) => page.drawLine({
    start: { x: from.x, y: getPdfY(pageHeight, from.y) },
    end: { x: to.x, y: getPdfY(pageHeight, to.y) },
    color: stroke.color,
    thickness,
    opacity: stroke.opacity,
    lineCap,
    ...(dashed ? { dashArray: dash, dashPhase: 0 } : {}),
  });
  const polyline = (points, thickness, lineCap, dashed = false) => {
    for (let i = 1; i < points.length; i += 1) stroke2(points[i - 1], points[i], thickness, lineCap, dashed);
  };
  dim.extensions.forEach((pair) => polyline(pair, DIMENSION_EXTENSION_PT, LineCapStyle.Butt));
  if (dim.elbow) polyline(dim.elbow, DIMENSION_EXTENSION_PT, LineCapStyle.Butt);
  dim.segments.forEach((pair) => polyline(pair, width, isDots(dash) ? LineCapStyle.Round : LineCapStyle.Butt, Boolean(dash)));
  dim.chevrons.forEach((points) => polyline(points, width, LineCapStyle.Round));
  if (!dim.lines.length) return;
  const rad = (dim.caption.angle * Math.PI) / 180;
  if (dim.style.bg) {
    const bg = parsePdfDrawColor(dim.style.bg, '#FFFFFF');
    const hw = dim.captionWidth / 2 + DIMENSION_CAPTION_BG_PAD_PT;
    const hh = dim.captionHeight / 2 + DIMENSION_CAPTION_BG_PAD_PT / 2;
    const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]
      .map(([x, y]) => rotateAbout({ x: dim.caption.x + x, y: dim.caption.y + y }, dim.caption, rad));
    const d = `${corners.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ')} Z`;
    drawSvgPathLinear(page, d, { x: 0, y: pageHeight, color: bg.color, opacity: (bg.opacity ?? 1) * dim.style.bgOpacity, borderWidth: 0 });
  }
  const font = fonts?.regular;
  if (!font) return;
  const textColor = dim.style.color ? (parsePdfDrawColor(dim.style.color, '#000000') || stroke) : stroke;
  const size = dim.fontPt;
  dim.lines.forEach((raw, i) => {
    const text = dimensionCaptionPrintText(raw);
    let textWidth;
    try { textWidth = font.widthOfTextAtSize(text, size); } catch { return; }
    // Centred on the caption point like the screen's middle baseline: the
    // glyphs' baseline sits about a third of an em below each line's middle.
    const lineMid = (i - (dim.lines.length - 1) / 2) * dim.lineHeight;
    const origin = rotateAbout(
      { x: dim.caption.x - textWidth / 2, y: dim.caption.y + lineMid + size * 0.35 },
      dim.caption,
      rad,
    );
    try {
      page.drawText(text, {
        x: origin.x,
        y: getPdfY(pageHeight, origin.y),
        size,
        font,
        color: textColor.color,
        opacity: textColor.opacity,
        rotate: degrees(-dim.caption.angle),
      });
    } catch { /* a character Helvetica can't draw: the reading stays in /Contents */ }
  });
};

const drawFlattenedLine = (page, obj, pageHeight, fonts = null, pageSize = null) => {
  const effectivePageSize = pageSize || (typeof page?.getSize === 'function' ? page.getSize() : null);
  const dim = dimensionWorldLayout(obj, { fonts, pageSize: effectivePageSize });
  if (dim) {
    drawFlattenedDimensionLine(page, obj, pageHeight, dim, fonts);
    return;
  }
  const stroke = parsePdfDrawColor(obj?.stroke || '#000000', '#000000') || parsePdfDrawColor('#000000');
  const width = Math.max(0.5, Number(obj?.strokeWidth) || 1);
  // Same resolution as the screen and the /AP writer (see
  // resolveLineWorldGeometry): center-relative storage plus `angle`.
  const { x1, y1, x2, y2, midpoint: resolvedMidpoint } = resolveLineWorldGeometry(obj);
  // UX (2026-07-17, line style): honor a stored strokeDashArray so dashed /
  // dotted lines (and callout leader pieces, which pass the shared callout
  // dash) print with their on-screen pattern instead of flattening solid.
  const dash = drawnDashArray(obj);
  // Triangle heads: pull the line body back by headSize/3 so its tail does
  // not poke through the head (same rule as buildLineRenderSpec on screen).
  // Shaft insets, round caps and bent bodies follow the screen exactly
  // (buildLineRenderSpec → lineEndingBodyInset / buildCurvedLineBody).
  const endingStyles = resolveLineEndingStyles(obj);
  const midpoint = resolvedMidpoint;
  const midpointOffset = midpoint
    ? (() => {
        // distance from the chord — the screen treats ≤ 1px as straight
        const dxm = x2 - x1; const dym = y2 - y1; const len2 = dxm * dxm + dym * dym;
        if (len2 === 0) return 0;
        const t = Math.max(0, Math.min(1, ((midpoint.x - x1) * dxm + (midpoint.y - y1) * dym) / len2));
        return Math.hypot(midpoint.x - (x1 + t * dxm), midpoint.y - (y1 + t * dym));
      })()
    : 0;
  const isCurved = midpointOffset > 1;
  const length = isCurved
    ? curvedLineLength({ x: x1, y: y1 }, { x: x2, y: y2 }, { x: Number(midpoint.x), y: Number(midpoint.y) })
    : Math.hypot(x2 - x1, y2 - y1);
  const startInset = lineEndingBodyInset(endingStyles.startStyle, width, endingStyles.geometry, length);
  const endInset = lineEndingBodyInset(endingStyles.endStyle, width, endingStyles.geometry, length);
  let startAngleDeg;
  let endAngleDeg;
  if (isCurved) {
    const body = buildCurvedLineBody({ x: x1, y: y1 }, { x: x2, y: y2 }, { x: Number(midpoint.x), y: Number(midpoint.y) }, startInset, endInset);
    startAngleDeg = body.startAngleDeg;
    endAngleDeg = body.endAngleDeg;
    drawSvgPathLinear(page, body.d, {
      x: 0,
      y: pageHeight,
      borderColor: stroke.color,
      borderOpacity: stroke.opacity,
      borderWidth: width,
      borderLineCap: LineCapStyle.Round,
      ...(dash ? { borderDashArray: dash, borderDashPhase: 0 } : {}),
    });
  } else {
    const bodyAngle = Math.atan2(y2 - y1, x2 - x1);
    startAngleDeg = ((bodyAngle + Math.PI) * 180) / Math.PI;
    endAngleDeg = (bodyAngle * 180) / Math.PI;
    const bodyStart = { x: x1 + startInset * Math.cos(bodyAngle), y: y1 + startInset * Math.sin(bodyAngle) };
    const bodyEnd = { x: x2 - endInset * Math.cos(bodyAngle), y: y2 - endInset * Math.sin(bodyAngle) };
    page.drawLine({
      start: { x: bodyStart.x, y: getPdfY(pageHeight, bodyStart.y) },
      end: { x: bodyEnd.x, y: getPdfY(pageHeight, bodyEnd.y) },
      color: stroke.color,
      thickness: width,
      opacity: stroke.opacity,
      lineCap: LineCapStyle.Round,
      ...(dash ? { dashArray: dash, dashPhase: 0 } : {}),
    });
  }
  // Line endings print exactly as the screen resolves them (owner request
  // 2026-09-02: imported arrows printed as plain lines). Both ends, every
  // /LE style the screen knows: Open/ClosedArrow → triangles, Circle → open
  // circle, Butt/Square → bar, Diamond → diamond, Slash → slash (same
  // shared resolver as the screen, so print matches the screen).
  // Each head sits on the tangent at its own end (bent lines differ per end).
  const strokeHex = typeof obj?.stroke === 'string' ? obj.stroke : '#000000';
  const headOptions = { fill: endingStyles.interiorColor, geometry: endingStyles.geometry, length };
  drawFlattenedArrowheadSpec(page, buildArrowheadRenderSpec(endingStyles.endStyle, x2, y2, endAngleDeg, strokeHex, width, headOptions), pageHeight);
  drawFlattenedArrowheadSpec(page, buildArrowheadRenderSpec(endingStyles.startStyle, x1, y1, startAngleDeg, strokeHex, width, headOptions), pageHeight);
};

// Polyline endings: same styles, placed on the first and last segments in
// world space (imported polylines are unscaled), as the screen's renderPolyline.
const drawFlattenedPolylineEndings = (page, obj, pageHeight) => {
  const points = fabricPolygonWorldPoints(obj);
  if (points.length < 2) return;
  const { startStyle, endStyle, interiorColor, geometry } = resolveLineEndingStyles(obj);
  if (startStyle === ARROWHEAD_STYLES.NONE && endStyle === ARROWHEAD_STYLES.NONE) return;
  const headOptions = { fill: interiorColor, geometry, length: pathLength(points) };
  const width = Math.max(0.5, Number(obj?.strokeWidth) || 1);
  const strokeHex = typeof obj?.stroke === 'string' ? obj.stroke : '#000000';
  const first = points[0]; const second = points[1];
  const last = points[points.length - 1]; const beforeLast = points[points.length - 2];
  const startAngle = (Math.atan2(first.y - second.y, first.x - second.x) * 180) / Math.PI;
  const endAngle = (Math.atan2(last.y - beforeLast.y, last.x - beforeLast.x) * 180) / Math.PI;
  drawFlattenedArrowheadSpec(page, buildArrowheadRenderSpec(startStyle, first.x, first.y, startAngle, strokeHex, width, headOptions), pageHeight);
  drawFlattenedArrowheadSpec(page, buildArrowheadRenderSpec(endStyle, last.x, last.y, endAngle, strokeHex, width, headOptions), pageHeight);
};

// UX 2026-07-17 (print text style): pick the embedded Helvetica variant that
// matches what the user sees on screen. Understands both fabric-native fields
// (fontWeight/fontStyle on freetext objects) and the callout booleans
// (bold/italic) so both shapes print with their chosen weight/slant.
const pickFlattenedTextFont = (obj, fonts) => {
  if (!fonts || typeof fonts !== 'object' || !fonts.regular) return fonts;
  const family = String(obj?.fontFamily || '').toLowerCase();
  const familyFonts = /times|serif/.test(family)
    ? {
        regular: fonts.timesRegular,
        bold: fonts.timesBold,
        oblique: fonts.timesItalic,
        boldOblique: fonts.timesBoldItalic,
      }
    : /courier|mono/.test(family)
      ? {
          regular: fonts.courierRegular,
          bold: fonts.courierBold,
          oblique: fonts.courierOblique,
          boldOblique: fonts.courierBoldOblique,
        }
      : fonts;
  const isBold = obj?.fontWeight === 'bold' || Number(obj?.fontWeight) >= 600 || obj?.bold === true;
  const isItalic = obj?.fontStyle === 'italic' || obj?.fontStyle === 'oblique' || obj?.italic === true;
  if (isBold && isItalic) return familyFonts.boldOblique || familyFonts.bold || familyFonts.regular || fonts.regular;
  if (isBold) return familyFonts.bold || familyFonts.regular || fonts.regular;
  if (isItalic) return familyFonts.oblique || familyFonts.regular || fonts.regular;
  return familyFonts.regular || fonts.regular;
};

/**
 * Lay out a text box's glyphs the way drawFlattenedText paints them: the
 * wrapped, clipped, aligned lines in app space (y-down) BEFORE any `angle`
 * tilt, each with the font runs it draws, where it starts, how wide it
 * measures and the baseline it sits on.
 *
 * 2026-09-10 (/AP /BBox clipped overflowing glyphs): extracted so the
 * appearance box can be measured from the SAME layout the draw uses. Wrapping,
 * clipping and alignment live here and nowhere else, so the /BBox and the ink
 * inside it cannot disagree - which is exactly how a glyph wider than its box
 * came to be painted outside a /BBox that had only been padded by a guess.
 */
const layoutFlattenedText = (obj, fonts) => {
  const left = getObjNumber(obj, 'left');
  const top = getObjNumber(obj, 'top');
  const width = Math.max(1, getObjNumber(obj, 'width', 200));
  const height = Math.max(1, getObjNumber(obj, 'height', Number(obj?.fontSize) || 14));
  const fontSize = Math.max(4, Number(obj?.fontSize) || 12);
  const font = pickFlattenedTextFont(obj, fonts);
  // 2026-09-10 (Unicode text): every measurement and every draw below goes
  // through the fallback CHAIN, not one font. A character Helvetica can encode
  // is still drawn by Helvetica — an all-Latin box produces the exact same
  // operators it always did — but a CJK or emoji character now picks up the
  // embedded fallback instead of throwing `WinAnsi cannot encode …` and losing
  // the whole annotation. `fonts.unicodeFallbacks` is empty unless this export
  // actually carries such a character.
  const fallbacks = Array.isArray(fonts?.unicodeFallbacks) ? fonts.unicodeFallbacks : [];
  // A character no font in the chain can draw (Cyrillic, Greek, Arabic, Indic —
  // see src/assets/fonts/README.md) is left out of the drawn run rather than
  // printed as a tofu box. It still ships verbatim in /Contents, so nothing is
  // lost from the file; the caller says so once per text box so support can
  // see it.
  const droppedCodePoints = new Set();
  // The emoji store is keyed by grapheme AND raster size, so the run splitter
  // needs the size this box draws at to find the right image.
  const emojiStore = fonts?.emojiRasters || null;
  const splitRuns = (value) => buildTextFontRuns(value, font, fallbacks, { emojiStore, fontSize });
  // 2026-09-15 (false "left out of the drawn text" warning): measuring is a
  // THROWAWAY PROBE. The wrapper asks about candidate lines it may never keep,
  // including the ones it is asking about precisely in order to reject them.
  // Feeding those probes into `droppedCodePoints` reported characters as
  // uncovered by every font when the export went on to draw them perfectly —
  // every multi-code-point emoji warned, because a cluster PREFIX is what a
  // probe measures. Only the runs that are actually DRAWN report now, and they
  // are built exactly once, per kept line, at the bottom of this function.
  // The size the letters are drawn at: the box's own, but for the squeeze below.
  let drawnSize = fontSize;
  const measure = (value) => widthOfTextRunsAtSize(splitRuns(value).runs, drawnSize);
  const runsOfDrawnLine = (value) => {
    const { runs, dropped } = splitRuns(value);
    dropped.forEach((codePoint) => droppedCodePoints.add(codePoint));
    return runs;
  };

  const padding = 6;
  // A callout's text has no inset above or below (renderCallout).
  const isCalloutText = obj?.isCalloutText === true;
  const paddingY = isCalloutText ? 0 : padding;
  const innerWidth = Math.max(1, width - padding * 2);
  const lineHeight = fontSize * (Number(obj?.lineHeight) || 1.16) * 1.13;
  const fits = (value) => {
    try { return measure(value) <= innerWidth; } catch { return true; }
  };

  // 2026-09-15 (a multi-code-point emoji on a wrap boundary vanished): the wrap
  // walks GRAPHEME CLUSTERS, never code points. `buildTextFontRuns` splits by
  // cluster and looks each emoji cluster up in the raster store by its EXACT
  // string, so a cluster prefix — one regional indicator of 🇯🇵, the base of a
  // 👷🏽‍♀️ ZWJ sequence — has no raster, and the monochrome emoji font is
  // deliberately not embedded once the colour rasteriser has run, so there was
  // nothing to fall through to either: the prefix measured as ZERO width, the
  // break was noticed only on the cluster's LAST code point, and the wrapper
  // then started the new line with that code point alone while the rest of the
  // cluster stayed stranded on the line before. Neither half had a raster, so
  // neither half drew: ten 🇯🇵 in a 120pt box painted six, and for regional
  // indicators the misalignment cascaded through every later flag. A cluster is
  // indivisible here now, so there is no prefix left to lose.
  const appendByCluster = (out, startLine, clusters) => {
    let line = startLine;
    for (const cluster of clusters) {
      if (line && !fits(line + cluster)) {
        out.push(line);
        line = cluster;
      } else {
        line += cluster;
      }
    }
    return line;
  };

  // UX: `splitByGrapheme` is fabric's own wrap switch, and every serialized
  // Textbox carries it (fabric's `Textbox.toObject` always emits it). Every
  // text object this app creates sets it TRUE — PageAnnotationLayer,
  // textEditCommit, calloutAnnotationBridge and calloutEditAdapter all do — and
  // fabric's own `_wrapLine` then breaks between grapheme clusters with no
  // regard for spaces. Matching that is the whole point: an exported line break
  // lands where the user watched it land on the canvas, and CJK and Thai, which
  // have no spaces to break at, keep the only wrap they can have. An object
  // that asks for fabric's OTHER mode gets fabric's word wrap instead: break at
  // the space before the word that overflows, and inside a word only when that
  // one word is wider than the box.
  const wrapsByWord = obj?.splitByGrapheme === false;
  const wrapParagraphByWord = (out, clusters) => {
    // Words, and the space runs between them, with every cluster intact.
    const tokens = [];
    clusters.forEach((cluster) => {
      const space = cluster === ' ' || cluster === '\t';
      // A CJK character is a word of its own, as in the screen's CSS wrap
      // (textWrapMode.js), so a line fills up before it breaks.
      const alone = !space && isNoSpaceCluster(cluster);
      const last = tokens[tokens.length - 1];
      if (last && !alone && !last.alone && last.space === space) last.clusters.push(cluster);
      else tokens.push({ space, alone, clusters: [cluster] });
    });
    let line = '';
    tokens.forEach((token) => {
      const text = token.clusters.join('');
      // A run of spaces never forces a break of its own: it rides on the line
      // it ends and is trimmed off if a break happens right after it, which is
      // what every text engine does with a trailing space.
      if (token.space) { line += text; return; }
      if (fits(line + text)) { line += text; return; }
      if (/\S/.test(line)) {
        out.push(line.replace(/[ \t]+$/, ''));
        line = '';
      }
      // A word wider than the whole box still has to go somewhere: break inside
      // it cluster by cluster, exactly the way grapheme wrapping would.
      line = appendByCluster(out, line, token.clusters);
    });
    return line;
  };

  const wrapAll = () => {
    const wrapped = [];
    String(obj?.text || '').split(/\r?\n/).forEach((paragraph) => {
      if (!paragraph) { wrapped.push(''); return; }
      const clusters = segmentGraphemes(paragraph);
      const tail = wrapsByWord
        ? wrapParagraphByWord(wrapped, clusters)
        : appendByCluster(wrapped, '', clusters);
      wrapped.push(tail);
    });
    return wrapped;
  };
  const maxLines = Math.max(1, Math.floor((height - paddingY * 2 + fontSize * 0.35) / lineHeight));
  let lines = wrapAll();
  // The box was made to fit its words in the screen's font. A stand-in font
  // (Greek, Cyrillic...) can be wider, wrap once more, and the last words then
  // fell below the box and were left out. So those are drawn a little smaller,
  // by no more than they need. Words in the box's own font never change.
  if (lines.length > maxLines && splitRuns(String(obj?.text || '')).runs.some((run) => run.font !== font || run.emojiImage)) {
    for (let share = 0.98; share > 0.74; share -= 0.02) {
      drawnSize = fontSize * share;
      const smaller = wrapAll();
      if (smaller.length <= maxLines) { lines = smaller; break; }
    }
    if (lines.length > maxLines) drawnSize = fontSize;
  }
  const visibleLines = lines.slice(0, maxLines);
  const blockHeight = visibleLines.length * lineHeight;
  // Top, middle and bottom as the screen places them (plainTextRowStyle and
  // calloutTextRowStyle in svgAnnotationRenderers): a text box's descender
  // strip is not free space; a callout shares its strip out above and below.
  const freeSpace = Math.max(0, height - paddingY * 2 + (isCalloutText ? fontSize * 0.35 : 0) - blockHeight);
  const edge = isCalloutText ? Math.min(padding, freeSpace / 2) : 0;
  const verticalOffset = obj?.verticalAlign === 'middle'
    ? freeSpace / 2
    : obj?.verticalAlign === 'bottom' ? freeSpace - edge : edge;
  // Where the browser puts the first baseline in a line: half the spare
  // leading, then the font's ascent (0.905em; descent 0.212em). For a text
  // box's 1.31em line that is the font size; a callout's lines are tighter.
  const firstBaseline = isCalloutText ? (lineHeight + fontSize * 0.693) / 2 : fontSize;
  return {
    left,
    top,
    width,
    height,
    font,
    fontSize: drawnSize,
    padding,
    innerWidth,
    lineHeight,
    droppedCodePoints,
    // The line wrapper never breaks a single character onto a line of its own
    // width: one glyph wider than `innerWidth` is still drawn, and it is drawn
    // OUTSIDE the frame the box would suggest. `lineWidth` records that real
    // extent so every consumer sees it.
    wantsUnderline: obj?.underline === true,
    wantsLinethrough: obj?.linethrough === true || obj?.strikethrough === true,
    lines: visibleLines.map((text, index) => {
      const runs = runsOfDrawnLine(text);
      let lineWidth = innerWidth;
      try { lineWidth = widthOfTextRunsAtSize(runs, drawnSize); } catch { /* use inner width */ }
      const textX = obj?.textAlign === 'center'
        ? left + padding + (innerWidth - lineWidth) / 2
        : obj?.textAlign === 'right' ? left + padding + innerWidth - lineWidth : left + padding;
      return {
        text,
        runs,
        lineWidth,
        textX,
        appBaseline: top + paddingY + verticalOffset + firstBaseline + index * lineHeight,
      };
    }),
  };
};

const drawFlattenedText = (page, obj, pageHeight, fonts) => {
  const fill = parsePdfDrawColor(obj?.fill || '#000000', '#000000') || parsePdfDrawColor('#000000');
  const left = getObjNumber(obj, 'left');
  const top = getObjNumber(obj, 'top');
  const width = Math.max(1, getObjNumber(obj, 'width', 200));
  const height = Math.max(1, getObjNumber(obj, 'height', Number(obj?.fontSize) || 14));
  const angle = Number(obj?.angle) || 0;
  const pdfAngle = -angle;
  const objectOpacity = Number.isFinite(Number(obj?.opacity))
    ? Math.max(0, Math.min(1, Number(obj.opacity)))
    : 1;
  const background = resolvedPdfPaint(obj?.backgroundColor, 'transparent');
  const border = resolvedPdfPaint(obj?.stroke, 'transparent');
  const borderWidth = border ? Math.max(0, Number(obj?.strokeWidth) || 0) : 0;
  const center = { x: left + width / 2, y: top + height / 2 };
  // w43: line style Cloud - the border (and the background, over the
  // scalloped region) prints through the shared cloud path as the house
  // rectangle cloud, exactly what renderText / drawText draw on screen.
  const cloudBorder = textboxCloudStandIn(obj, { left, top, width, height });
  const cloudPainted = !!cloudBorder && drawFlattenedCloud(page, cloudBorder, pageHeight);
  if (!cloudPainted && (background || borderWidth > 0)) {
    const common = {
      color: background?.color,
      opacity: background ? (background.opacity ?? 1) * objectOpacity : undefined,
      borderColor: borderWidth > 0 ? border?.color : undefined,
      borderWidth,
      borderOpacity: borderWidth > 0 ? (border?.opacity ?? 1) * objectOpacity : undefined,
      // Dashed / dotted line style, as the screen draws it (renderText).
      ...(borderWidth > 0 ? borderDashProps(drawnDashArray(obj)) : {}),
    };
    const drawBox = (box, paint) => {
      if (angle) {
        const points = [
          { x: box.x, y: box.y }, { x: box.x + box.width, y: box.y },
          { x: box.x + box.width, y: box.y + box.height }, { x: box.x, y: box.y + box.height },
        ].map((point) => rotateAppPoint(point, center, angle));
        drawSvgPathLinear(page, `${points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')} Z`, {
          x: 0, y: pageHeight, ...paint,
        });
      } else {
        page.drawRectangle({
          x: box.x, y: getPdfY(pageHeight, box.y + box.height), width: box.width, height: box.height, ...paint,
        });
      }
    };
    const outer = { x: left, y: top, width, height };
    // Owner Test 15 (2026-10-02, renderText twin): under a see-through border
    // the background stops at the border's inner edge.
    if (background?.color && borderWidth > 0 && shouldKnockOutShapeFill({
      fill: obj?.backgroundColor,
      stroke: obj?.stroke,
      strokeWidth: borderWidth,
      opacity: objectOpacity,
    })) {
      const inner = insetRectForFill(outer, borderWidth);
      if (inner.width > 0 && inner.height > 0) {
        drawBox(inner, { color: common.color, opacity: common.opacity, borderWidth: 0 });
      }
      drawBox(outer, {
        color: undefined,
        borderColor: common.borderColor,
        borderWidth,
        borderOpacity: common.borderOpacity,
        ...borderDashProps(common.borderDashArray),
      });
    } else {
      drawBox(outer, common);
    }
  }

  const layout = layoutFlattenedText(obj, fonts);
  const { font, fontSize, wantsUnderline, wantsLinethrough } = layout;
  const rotatePoint = (point) => angle ? rotateAppPoint(point, center, angle) : point;

  layout.lines.forEach(({ text, runs, lineWidth, textX, appBaseline }) => {
    // One draw per font run, advanced along the (possibly rotated) baseline.
    // A single-run line — every all-Latin line — is one drawText exactly as
    // before.
    let runAdvance = 0;
    // An empty line (or one whose every character is outside every font in the
    // chain) still emits the same empty text object it always did, so a text
    // box's appearance stream never goes from "present but blank" to absent.
    (runs.length ? runs : [{ text: '', font }]).forEach((run) => {
      // A COLOUR EMOJI is an image XObject, not a glyph: no PDF viewer renders
      // any OpenType colour table, so this is what Acrobat, Bluebeam and Foxit
      // do too. The square is one em wide (so the run advance, the wrap and
      // the /AP /BBox all still agree) and hangs EMOJI_BASELINE_DROP_EM below
      // the baseline. Its origin is the bottom-left corner, rotated exactly
      // the way a text run's baseline origin is, so a tilted box stays right.
      if (run.emojiImage) {
        const side = fontSize * (run.emojiAdvanceEm || EMOJI_ADVANCE_EM);
        const corner = rotatePoint({
          x: textX + runAdvance,
          y: appBaseline + fontSize * EMOJI_BASELINE_DROP_EM,
        });
        try {
          page.drawImage(run.emojiImage, {
            x: corner.x,
            y: getPdfY(pageHeight, corner.y),
            width: side,
            height: side,
            opacity: fill.opacity * objectOpacity,
            ...(angle ? { rotate: degrees(pdfAngle) } : {}),
          });
        } catch (error) {
          console.warn('[PDFExportText] emoji image could not be drawn:', run.text, error);
        }
        runAdvance += side;
        return;
      }
      const origin = rotatePoint({ x: textX + runAdvance, y: appBaseline });
      drawTextRun(page, run, {
        x: origin.x,
        y: getPdfY(pageHeight, origin.y),
        size: fontSize,
        color: fill.color,
        opacity: fill.opacity * objectOpacity,
        ...(angle ? { rotate: degrees(pdfAngle) } : {}),
      });
      runAdvance += widthOfTextRunsAtSize([run], fontSize);
    });
    if (!text || (!wantsUnderline && !wantsLinethrough)) return;
    const thickness = Math.max(0.5, fontSize / 14);
    const drawDecoration = (offset) => {
      const start = rotatePoint({ x: textX, y: appBaseline + offset });
      const end = rotatePoint({ x: textX + lineWidth, y: appBaseline + offset });
      page.drawLine({
        start: { x: start.x, y: getPdfY(pageHeight, start.y) },
        end: { x: end.x, y: getPdfY(pageHeight, end.y) },
        color: fill.color, thickness, opacity: fill.opacity * objectOpacity,
      });
    };
    if (wantsUnderline) drawDecoration(fontSize * 0.12);
    if (wantsLinethrough) drawDecoration(-fontSize * 0.28);
  });

  if (layout.droppedCodePoints.size > 0) {
    console.warn('[PDFExportText] no embedded font covers these characters; they were left out of the drawn text ' + JSON.stringify({
      id: obj?.id || obj?.data?.id || null,
      codePoints: [...layout.droppedCodePoints].map((codePoint) => `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`),
    }));
  }
};

/**
 * The face pdf-lib embedded behind a PDFFont: a fontkit `Font` for anything we
 * embedded from bytes (every Unicode fallback), or the AFM metrics record for
 * one of the standard 14. Null when pdf-lib's internals are not the shape we
 * expect, which sends every caller back to its em-based estimate.
 */
const embeddedFontFace = (font) => {
  try {
    const face = font?.embedder?.font;
    return face && typeof face === 'object' ? face : null;
  } catch {
    return null;
  }
};

// Every AFM metric pdf-lib carries for the standard 14 - widths, FontBBox,
// ascender, descender - is in 1000ths of an em.
const AFM_UNITS_PER_EM = 1000;

/**
 * A safety margin, in points, on every side of the measured glyph box.
 *
 * Two things the measurement below cannot see live in this number. A FontBBox
 * bounds the face's own OUTLINES, but a reader that has no copy of a standard
 * 14 face substitutes a metric-compatible one whose tails can run a hair
 * deeper (pdf.js does exactly this, and Times New Roman 'gjpqy' at 50pt landed
 * ~0.35pt below the AFM bottom there). And a /BBox that ends exactly on the
 * ink clips the antialiased fringe the rasteriser paints just outside it. Both
 * are fractions of a point, so a flat half-point plus a hair of the em covers
 * them without ever pushing the box out past the padding an ordinary text box
 * already carries (fontSize * 0.35 + 1).
 */
const glyphInkSafetyPad = (fontSize) => Math.max(0.5, fontSize * 0.02);

/**
 * How far the ink of one laid-out run really reaches, in points, measured from
 * the run's pen origin (x) and its baseline (y):
 * `{ minX, maxX, ascent, descent }`, with `minX <= 0`, `maxX >= runWidth` and
 * ascent/descent positive distances above/below the baseline. Null when the
 * face cannot be measured, which leaves the caller on its em-based estimate.
 *
 * 2026-09-14 (italic overhang / descender undershoot): the caller used to take
 * a line's horizontal reach from the ADVANCE width and its vertical reach from
 * the font's NOMINAL ascender/descender. Both under-measure real glyphs, and
 * an /AP /BBox is a CLIP, so every renderer sliced the difference off while the
 * flattened print - which has no such box - drew the whole glyph:
 *
 *   - an oblique face's ink leans PAST its advance. Times-Italic's FontBBox
 *     reaches 1010/1000 em against a 833 'W' advance, so a 46pt 'W' in a 10pt
 *     box lost 2.5% of its ink off the slanted side; Helvetica-Oblique (1116
 *     against 944) lost 7.4% at 90pt - 12pt of the letter.
 *   - the nominal descender is shallower than the real tails. Courier says
 *     Descender -157/1000 em while its FontBBox bottom is -250, and 'gjpqy' at
 *     70pt in a 320x24 box came out shaved flat 2.3pt above the tails (6.5-7.7%
 *     of the ink).
 *
 * Two sources, in order of fidelity:
 *
 *   1. A fontkit-embedded face carries real outlines, so each glyph's own bbox
 *      is walked along the run at the positions pdf-lib itself lays out -
 *      exact, italic overhang included, and never wider than the glyphs are.
 *   2. The standard 14 have no outlines here, only AFM metrics. Their FontBBox
 *      is the union of every glyph's box, so it BOUNDS the ink: no glyph paints
 *      left of its pen + llx, above ury, below lly, or right of its pen + urx.
 *      The last glyph is the rightmost reach, so the bound is applied there.
 *      That is the tightest bound the AFM data allows - it cannot say WHICH
 *      glyph reaches urx, so a narrow last glyph gets a generous allowance -
 *      and the overhang it describes is real: Courier's box reaches 715/1000
 *      em against a 600 advance, so even its upright 'm' and 'W' run past
 *      their own advance. A bigger box never clips; a smaller one does.
 *   3. If a face offers neither (it should not happen), an italic/oblique one
 *      still leans past its advance, so fall back to the documented margin -
 *      tan(ItalicAngle) x the em, floored at 0.3 x fontSize on the overhang
 *      side - rather than clipping at the advance.
 */
const glyphRunInkExtents = (font, text, fontSize, runWidth) => {
  const source = String(text ?? '');
  if (!source || !(fontSize > 0)) return null;
  const width = Number.isFinite(runWidth) && runWidth > 0 ? runWidth : 0;
  const face = embeddedFontFace(font);
  if (!face) return null;

  // 1. Real outlines.
  const unitsPerEm = Number(face.unitsPerEm);
  if (unitsPerEm > 0 && typeof face.layout === 'function') {
    let laid = null;
    try { laid = face.layout(source); } catch { laid = null; }
    const glyphs = Array.isArray(laid?.glyphs) ? laid.glyphs : [];
    if (glyphs.length) {
      const positions = Array.isArray(laid?.positions) ? laid.positions : [];
      const scale = fontSize / unitsPerEm;
      let pen = 0;
      let minX = 0;
      let maxX = 0;
      let ascent = 0;
      let descent = 0;
      let measured = false;
      glyphs.forEach((glyph, index) => {
        const position = positions[index] || {};
        const xOffset = Number(position.xOffset) || 0;
        const yOffset = Number(position.yOffset) || 0;
        let box = null;
        // A colour/bitmap glyph (emoji) can refuse to report a path box; the
        // face-wide box still bounds it.
        try { box = glyph?.bbox && Number.isFinite(glyph.bbox.minX) ? glyph.bbox : face.bbox; } catch { box = face.bbox; }
        if (box && Number.isFinite(box.minX) && Number.isFinite(box.maxX)
          && Number.isFinite(box.minY) && Number.isFinite(box.maxY)) {
          minX = Math.min(minX, (pen + xOffset + box.minX) * scale);
          maxX = Math.max(maxX, (pen + xOffset + box.maxX) * scale);
          ascent = Math.max(ascent, (yOffset + box.maxY) * scale);
          descent = Math.max(descent, -(yOffset + box.minY) * scale);
          measured = true;
        }
        const advance = Number(position.xAdvance);
        pen += Number.isFinite(advance) ? advance : (Number(glyph?.advanceWidth) || 0);
      });
      if (measured) {
        return {
          minX: Math.min(0, minX),
          maxX: Math.max(width, pen * scale, maxX),
          ascent: Math.max(0, ascent),
          descent: Math.max(0, descent),
        };
      }
    }
  }

  // 2. AFM metrics.
  const scale = fontSize / AFM_UNITS_PER_EM;
  const fontBBox = Array.isArray(face.FontBBox) ? face.FontBBox.map(Number) : null;
  let lastAdvance = 0;
  const characters = [...source];
  if (characters.length) {
    try { lastAdvance = font.widthOfTextAtSize(characters[characters.length - 1], fontSize); } catch { lastAdvance = 0; }
  }
  if (!Number.isFinite(lastAdvance) || lastAdvance < 0) lastAdvance = 0;
  if (fontBBox && fontBBox.length === 4 && fontBBox.every(Number.isFinite)) {
    const [llx, lly, urx, ury] = fontBBox;
    const ascent = Math.max(0, ury * scale);
    const descent = Math.max(0, -lly * scale);
    // A slanted standard-14 face needs more room than its own FontBBox says,
    // because a reader that has no copy of it substitutes a metric-compatible
    // one whose slant is its own: pdf.js's Times-BoldItalic stand-in paints
    // 0.09 em PAST the AFM box (a 46pt 'W' lost 2.2% of its ink to the clip
    // even with the box applied). So the overhang on a slanted face is floored
    // at the geometric lean - tan(ItalicAngle) x the ascent, the distance the
    // top of a glyph travels sideways - and at the documented 0.3 em margin,
    // which is what this code falls back to when no metric can be read at all.
    // Upright faces get no such floor, so an ordinary note is untouched.
    const italicAngle = Number(face.ItalicAngle);
    const lean = Number.isFinite(italicAngle) && italicAngle !== 0
      ? Math.abs(Math.tan((italicAngle * Math.PI) / 180))
      : 0;
    const slantPad = lean > 0 ? Math.max(lean * ascent, fontSize * 0.3) : 0;
    return {
      minX: Math.min(0, llx * scale, -slantPad),
      // The rightmost ink on the line is the LAST glyph's, painted from a pen
      // that sits one advance back from the end of the run.
      maxX: Math.max(width, width - lastAdvance + urx * scale, width + slantPad),
      ascent,
      descent,
    };
  }

  // 3. No box at all: keep an italic face's lean out of the clip.
  const italicAngle = Number(face.ItalicAngle);
  if (Number.isFinite(italicAngle) && italicAngle !== 0) {
    const lean = Math.abs(Math.tan((italicAngle * Math.PI) / 180));
    const overhang = Math.max(fontSize * 0.3, lean * fontSize);
    return { minX: -overhang, maxX: width + overhang, ascent: 0, descent: 0 };
  }
  return null;
};

/**
 * The app-space (y-down) box the GLYPHS drawFlattenedText paints actually
 * occupy, measured run by run in the run's own font, before any `angle` tilt.
 * Null when there is nothing to measure (no fonts, no text).
 *
 * 2026-09-10 (/AP /BBox clipped overflowing glyphs): the line wrapper breaks
 * per character, so a box narrower than ONE glyph plus its 12pt of padding
 * still draws that glyph - outside its frame. The appearance /BBox was padded
 * by a guess (fontSize * 0.35 + half the stroke + 1) that a wide glyph blows
 * straight through, and a /BBox is a CLIP: pdf.js, poppler and Quick Look each
 * cut the glyph at it while the flattened print, which has no such box, drew
 * the whole thing. A 28pt emoji in a 20pt box lost 13% of its ink; a
 * right-aligned CJK glyph, whose overflow runs LEFT, was cut on the left.
 * Measuring the laid-out runs is the only description of the ink that cannot
 * be wrong about it.
 */
const flattenedTextInkBounds = (obj, fonts) => {
  // Without a real embedded font there is nothing to measure, and the caller
  // will not attach an appearance at all.
  if (!fonts || typeof fonts !== 'object' || !fonts.regular) return null;
  let layout = null;
  try { layout = layoutFlattenedText(obj, fonts); } catch { return null; }
  if (!layout?.lines?.length) return null;
  const { fontSize } = layout;
  let box = null;
  const grow = (minX, minY, maxX, maxY) => {
    if (![minX, minY, maxX, maxY].every(Number.isFinite)) return;
    box = box ? {
      minX: Math.min(box.minX, minX),
      minY: Math.min(box.minY, minY),
      maxX: Math.max(box.maxX, maxX),
      maxY: Math.max(box.maxY, maxY),
    } : { minX, minY, maxX, maxY };
  };
  const safetyPad = glyphInkSafetyPad(fontSize);
  for (const line of layout.lines) {
    if (!line.runs.length && !line.text) continue;
    // Vertical reach from the FONTS that draw the line: a CJK or emoji
    // fallback rises and drops much further from the baseline than Helvetica.
    // `heightAtSize(size, { descender: false })` is the ascent; the difference
    // from the full height is the descent. That pair is the NOMINAL reach and
    // is kept only as a floor - real tails run deeper than it (Courier's by
    // 0.09 em) and a slanted face's ink runs past its advance, so every run is
    // also measured glyph by glyph. See glyphRunInkExtents.
    let ascent = 0;
    let descent = 0;
    let inkMinX = line.textX;
    let inkMaxX = line.textX + line.lineWidth;
    let runAdvance = 0;
    for (const run of line.runs) {
      // A rasterised emoji's ink IS its square: one em wide, reaching
      // EMOJI_BASELINE_DROP_EM below the baseline and the rest above it. No
      // font metric describes it, and measuring it through `run.font` (which
      // is only carried so the run shape stays uniform) would describe the
      // wrong thing entirely.
      if (run.emojiImage) {
        const side = fontSize * (run.emojiAdvanceEm || EMOJI_ADVANCE_EM);
        const drop = fontSize * EMOJI_BASELINE_DROP_EM;
        ascent = Math.max(ascent, side - drop);
        descent = Math.max(descent, drop);
        inkMinX = Math.min(inkMinX, line.textX + runAdvance);
        inkMaxX = Math.max(inkMaxX, line.textX + runAdvance + side);
        runAdvance += side;
        continue;
      }
      try {
        const above = run.font.heightAtSize(fontSize, { descender: false });
        const full = run.font.heightAtSize(fontSize);
        if (Number.isFinite(above)) ascent = Math.max(ascent, above);
        if (Number.isFinite(full) && Number.isFinite(above)) descent = Math.max(descent, full - above);
      } catch { /* fall back to the em-based estimate below */ }
      // The same per-run advance drawFlattenedText steps the pen by, so a run
      // starts here exactly where it is painted.
      let runWidth = 0;
      try { runWidth = widthOfTextRunsAtSize([run], fontSize); } catch { runWidth = 0; }
      const extents = glyphRunInkExtents(run.font, run.text, fontSize, runWidth);
      if (extents) {
        ascent = Math.max(ascent, extents.ascent);
        descent = Math.max(descent, extents.descent);
        inkMinX = Math.min(inkMinX, line.textX + runAdvance + extents.minX);
        inkMaxX = Math.max(inkMaxX, line.textX + runAdvance + extents.maxX);
      }
      runAdvance += Number.isFinite(runWidth) ? runWidth : 0;
    }
    if (!(ascent > 0)) ascent = fontSize;
    if (!(descent > 0)) descent = fontSize * 0.25;
    grow(
      inkMinX - safetyPad,
      line.appBaseline - ascent - safetyPad,
      inkMaxX + safetyPad,
      line.appBaseline + descent + safetyPad,
    );
    if (!line.text) continue;
    // The underline / strikethrough drawFlattenedText paints on the same span.
    const halfDecoration = Math.max(0.5, fontSize / 14) / 2;
    if (layout.wantsUnderline) {
      grow(line.textX, line.appBaseline + fontSize * 0.12 - halfDecoration,
        line.textX + line.lineWidth, line.appBaseline + fontSize * 0.12 + halfDecoration);
    }
    if (layout.wantsLinethrough) {
      grow(line.textX, line.appBaseline - fontSize * 0.28 - halfDecoration,
        line.textX + line.lineWidth, line.appBaseline - fontSize * 0.28 + halfDecoration);
    }
  }
  return box;
};

/**
 * `bounds` grown to hold the glyphs `obj` really paints. A box whose text fits
 * inside it - every ordinary text box - comes back with the SAME numbers it
 * went in with, so its appearance stream stays byte-identical.
 */
const boundsWithFlattenedTextInk = (bounds, obj, fonts) => {
  const ink = flattenedTextInkBounds(obj, fonts);
  if (!ink) return bounds;
  return {
    minX: Math.min(bounds.minX, ink.minX - PLAIN_APPEARANCE_EXTRA_PAD),
    minY: Math.min(bounds.minY, ink.minY - PLAIN_APPEARANCE_EXTRA_PAD),
    maxX: Math.max(bounds.maxX, ink.maxX + PLAIN_APPEARANCE_EXTRA_PAD),
    maxY: Math.max(bounds.maxY, ink.maxY + PLAIN_APPEARANCE_EXTRA_PAD),
  };
};

const drawFlattenedCounterLabel = (page, obj, pageHeight, font) => {
  const text = String(obj?.data?.displayNumber ?? obj?.data?.number ?? '');
  if (!text) return;
  const radius = Math.max(1, (Number(obj?.radius) || 10) * Math.abs(Number(obj?.scaleX) || 1));
  const left = getObjNumber(obj, 'left');
  const top = getObjNumber(obj, 'top');
  const labelLayout = getCounterLabelLayout(radius, text);
  let fontSize = labelLayout.fontSize;
  let textWidth = font.widthOfTextAtSize(text, fontSize);
  if (textWidth > labelLayout.maxWidth && textWidth > 0) {
    fontSize *= labelLayout.maxWidth / textWidth;
    textWidth = font.widthOfTextAtSize(text, fontSize);
  }
  const fill = parsePdfDrawColor(obj?.data?.numberColor || '#ffffff', '#ffffff') || parsePdfDrawColor('#ffffff');
  page.drawText(text, {
    x: left + radius - textWidth / 2,
    y: getPdfY(pageHeight, top + radius + fontSize / 2 - 2),
    size: fontSize,
    font,
    color: fill.color,
    opacity: fill.opacity,
  });
};

const drawFlattenedCounterPin = (page, obj, pageHeight, font) => {
  const radius = Math.max(1, (Number(obj?.radius) || 14) * Math.abs(Number(obj?.scaleX) || 1));
  const left = getObjNumber(obj, 'left');
  const top = getObjNumber(obj, 'top');
  const centerX = left + radius;
  const centerY = top + radius;
  const color = parsePdfDrawColor(obj?.fill || obj?.data?.color || '#ef4444', '#ef4444') || parsePdfDrawColor('#ef4444');
  const pointerAngleDeg = obj?.data?.pointerAngle ?? 225;
  const angleRad = (Number(pointerAngleDeg) * Math.PI) / 180;
  const dirX = Math.cos(angleRad);
  const dirY = Math.sin(angleRad);
  const tipExtension = radius * 0.5;
  const tipDistance = radius + tipExtension;
  const tipX = centerX + dirX * tipDistance;
  const tipY = centerY + dirY * tipDistance;
  const tangentHalfAngle = Math.acos(radius / tipDistance);
  const t1Angle = angleRad + tangentHalfAngle;
  const t2Angle = angleRad - tangentHalfAngle;
  const t1x = centerX + Math.cos(t1Angle) * radius;
  const t1y = centerY + Math.sin(t1Angle) * radius;
  const t2x = centerX + Math.cos(t2Angle) * radius;
  const t2y = centerY + Math.sin(t2Angle) * radius;
  // GOTCHA (drawSvgPath origin trap — see drawFlattenedArrowheadSpec):
  // origin {x: 0, y: pageHeight} + RAW app-space (y-down) coordinates; the
  // default origin (page bottom-left) negates y and lands the pin off-page.
  // In this y-down frame the arc sweep flag is 1, matching the on-screen pin
  // path in counterGeometry.js (a pre-flipped y-up frame would need sweep 0).
  const d = [
    `M ${tipX} ${tipY}`,
    `L ${t1x} ${t1y}`,
    `A ${radius} ${radius} 0 1 1 ${t2x} ${t2y}`,
    'Z',
  ].join(' ');

  drawSvgPathLinear(page, d, {
    x: 0,
    y: pageHeight,
    color: color.color,
    opacity: color.opacity ?? (Number.isFinite(Number(obj?.opacity)) ? Number(obj.opacity) : 1),
    borderWidth: 0,
  });
  drawFlattenedCounterLabel(page, obj, pageHeight, font);
  console.log('[PDFPrintFlatten] counter pin path flattened ' + JSON.stringify({
    id: obj?.id || obj?.data?.id || null,
    radius,
    pointerAngle: Number(pointerAngleDeg),
    displayNumber: obj?.data?.displayNumber ?? obj?.data?.number ?? null,
  }));
};

// UX 2026-09-09: printing/flattening ANY cloud shape (rect, ellipse/circle,
// polygon, open polyline) paints exactly what the export's /AP paints, because
// it IS the same form: buildCloudAppearance builds the appearance stream (fill
// region knocked out under the stroke band as plain geometry (see
// buildCloudAppearance / cloudStrokeBandRings),
// then the crowns stroked one run at a time with round caps/joins, alpha and
// blend baked into the ExtGState, tilt in /Matrix) and the flattener places
// that form on the page with a pure translation — the same BBox->Rect fit a
// viewer performs for the annotation. Print and export can therefore never
// disagree, and the flattened raster is pixel-identical to the /AP raster.
// Returns false when the object is not a cloud so the caller draws it plainly.
let flattenedCloudFormCounter = 0;
const drawFlattenedCloud = (page, obj, pageHeight) => {
  const geometry = resolveAnnotationCloudSpec(obj) ? resolveCloudAnnotationGeometry(obj) : null;
  if (!geometry) return false;
  const appearance = buildCloudAppearance(page.doc, obj, pageHeight, {
    geometry,
    strokeFallback: geometry.kind === 'polyline' ? '#000000' : 'transparent',
  });
  if (!appearance) return true; // a cloud with nothing to paint
  // The form's /BBox under its /Matrix has an axis-aligned page box whose
  // min corner must land on the appearance /Rect's min corner.
  const [, , width, height] = appearance.bbox;
  const [a, b, c, d] = appearance.matrix || [1, 0, 0, 1, 0, 0];
  const corners = [[0, 0], [width, 0], [width, height], [0, height]]
    .map(([x, y]) => ({ x: a * x + c * y, y: b * x + d * y }));
  const minX = Math.min(...corners.map((point) => point.x));
  const minY = Math.min(...corners.map((point) => point.y));
  flattenedCloudFormCounter += 1;
  const name = page.node.newXObject(`CloudAP${flattenedCloudFormCounter}`, appearance.ref);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(1, 0, 0, 1, appearance.rect[0] - minX, appearance.rect[1] - minY),
    drawObject(name),
    popGraphicsState(),
  );
  return true;
};

// Owner Test 15 (2026-10-02), the PDF twin of the screen's fill knockout
// (shapeFillKnockout.js): clip what is drawn next to everything EXCEPT the
// stroke band of `outline` (app-space, y-down points). One even-odd clip per
// round-capped segment capsule - clip paths intersect (PDF 32000-1 8.5.4), so
// clipping to each capsule's complement in turn is the complement of their
// union, with no polygon boolean (the cloud writer's 'pieces' mode). The
// caller fences it with q/Q so the stroke painted after is not clipped.
const pushStrokeBandKnockoutClip = (page, outline, { closed = true, halfWidth, pageHeight }) => {
  const rings = strokeBandCapsuleRings(outline, { closed, halfWidth });
  if (rings.length === 0) return false;
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const ring of rings) {
    for (const point of ring) {
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
    }
  }
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return false;
  minX -= 1; minY -= 1; maxX += 1; maxY += 1;
  const operators = [];
  for (const ring of rings) {
    operators.push(rectangleOperator(minX, pageHeight - maxY, maxX - minX, maxY - minY));
    ring.forEach((point, index) => {
      operators.push(index === 0
        ? moveTo(point.x, pageHeight - point.y)
        : lineTo(point.x, pageHeight - point.y));
    });
    operators.push(closePathOperator(), clipEvenOddOperator(), endPathOperator());
  }
  pushPdfOperators(page, operators);
  return true;
};

// Paint `drawFill` through the knockout clip of `outline`, fenced in q/Q.
// Returns false (nothing drawn) when no clip could be built.
const drawFillOutsideStrokeBand = (page, outline, options, drawFill) => {
  page.pushOperators(pushGraphicsState());
  const clipped = pushStrokeBandKnockoutClip(page, outline, options);
  if (clipped) drawFill();
  page.pushOperators(popGraphicsState());
  return clipped;
};

const drawFlattenedPolygon = (page, obj, pageHeight, closePath = true) => {
  if (drawFlattenedCloud(page, obj, pageHeight)) return true;
  const rawPoints = fabricPolygonWorldPoints(obj);
  if (rawPoints.length < (closePath ? 3 : 2)) return false;
  // Open polylines: pull the first / last point back so the body stops at the
  // edge of a hollow ending — identical to the screen renderer.
  const plEndings = closePath ? null : resolveLineEndingStyles(obj);
  // A finely cut curve is made of tiny pieces: trim it along its length.
  const insetPoints = !closePath && polySplineStep(obj) ? trimPointsByLength : insetOpenPolylinePoints;
  const plLength = closePath ? undefined : pathLength(rawPoints);
  const points = closePath ? rawPoints : insetPoints(
    rawPoints,
    lineEndingBodyInset(plEndings.startStyle, Number(obj?.strokeWidth) || 1, plEndings.geometry, plLength),
    lineEndingBodyInset(plEndings.endStyle, Number(obj?.strokeWidth) || 1, plEndings.geometry, plLength),
  );
  // GOTCHA (drawSvgPath origin trap — see drawFlattenedArrowheadSpec):
  // origin {x: 0, y: pageHeight} + RAW app-space (y-down) coordinates; the
  // default origin (page bottom-left) negates y and lands the shape off-page.
  // (Cloud polygons / polylines returned above through drawFlattenedCloud.)
  const d = points.map((point, index) => {
    const x = Number(point?.x) || 0;
    const y = Number(point?.y) || 0;
    return `${index === 0 ? 'M' : 'L'} ${x} ${y}`;
  }).join(' ') + (closePath ? ' Z' : '');
  const stroke = resolvedPdfPaint(obj?.stroke, '#000000');
  const fill = closePath ? resolvedPdfPaint(obj?.fill, 'transparent') : null;
  const strokeWidth = stroke ? Math.max(0, Number(obj?.strokeWidth) || 1) : 0;
  const blendMode = obj?.globalCompositeOperation === 'multiply' ? BlendMode.Multiply : undefined;
  // KAL-995: a dashed outline printed solid here. An open line's dashes end
  // round, a closed shape's square, as renderPolyline / renderPolygon draw them.
  const outlineDash = strokeWidth > 0 ? drawnDashArray(obj) : null;
  const dashProps = borderDashProps(outlineDash, closePath ? undefined : LineCapStyle.Round);
  // Owner Test 15: a see-through border never shows the fill under it - the
  // fill is clipped off the stroke band (round joins, like the screen).
  if (fill?.color && stroke && strokeWidth > 0 && shouldKnockOutShapeFill({
    fill: obj?.fill,
    stroke: obj?.stroke,
    strokeWidth,
    opacity: obj?.opacity,
  }) && drawFillOutsideStrokeBand(page, points, { closed: true, halfWidth: strokeWidth / 2, pageHeight }, () => {
    drawSvgPathLinear(page, d, {
      x: 0, y: pageHeight, color: fill.color, opacity: fill.opacity ?? 1, borderWidth: 0, blendMode,
    });
  })) {
    drawSvgPathLinear(page, d, {
      x: 0,
      y: pageHeight,
      color: undefined,
      borderColor: stroke.color,
      borderWidth: strokeWidth,
      borderOpacity: stroke.opacity,
      blendMode,
      ...dashProps,
    });
    return true;
  }
  drawSvgPathLinear(page, d, {
    x: 0,
    y: pageHeight,
    borderColor: stroke?.color,
    borderWidth: strokeWidth,
    color: fill?.color,
    opacity: fill?.opacity ?? 1,
    borderOpacity: stroke?.opacity,
    blendMode,
    ...dashProps,
  });
  return true;
};

// KAL-407: a library symbol prints and exports as vector line art from its
// own paths (utils/symbolLibrary.js), in the same box and rotation the screen
// draws it, so it stays crisp at any print size. Coordinates are app space
// (y down); drawSvgPath flips them about the origin {x: 0, y: pageHeight}.
const drawFlattenedSymbolStamp = (page, obj, pageHeight) => {
  const symbol = getSymbol(obj?.data?.symbolStamp?.id);
  const box = symbolStampBox(obj);
  if (!symbol || !(box.width > 0 && box.height > 0)) return 0;
  const paint = parsePdfDrawColor(obj.data.symbolStamp.color || '#000000') || parsePdfDrawColor('#000000');
  const opacity = Number.isFinite(Number(obj.opacity)) ? Math.max(0, Math.min(1, Number(obj.opacity))) : 1;
  const borderWidth = symbolStampStrokeWidth(symbol, box);
  for (const path of symbol.paths) {
    drawSvgPathLinear(page, transformSymbolPath(path.d, symbol.viewBox, box), {
      x: 0,
      y: pageHeight,
      borderColor: paint.color,
      borderWidth,
      borderLineCap: LineCapStyle.Round,
      borderOpacity: opacity,
      ...(path.fill ? { color: paint.color, opacity } : {}),
    });
  }
  return 1;
};

const drawFlattenedObject = (page, obj, pageHeight, fonts, offset = { x: 0, y: 0 }, stampImages = new Map(), pageSize = null, target = 'appearance') => {
  const drawn = drawFlattenedObjectInk(page, obj, pageHeight, fonts, offset, stampImages, pageSize, target);
  if (drawn && obj?.data?.hatch) drawFlattenedHatch(page, obj, pageHeight, offset);
  return drawn ? drawn + drawFlattenedMeasureReadings(page, obj, pageHeight, fonts, offset) : drawn;
};

// Nightly 'hatch-fill': the same line segments the page draws (hatchFill.js),
// so the print, the export's appearance stream and the screen all match.
const drawFlattenedHatch = (page, obj, pageHeight, offset = { x: 0, y: 0 }) => {
  const shifted = offset.x || offset.y
    ? { ...obj, left: (Number(obj.left) || 0) + offset.x, top: (Number(obj.top) || 0) + offset.y }
    : obj;
  const paint = hatchPaint(shifted);
  if (!paint) return 0;
  const color = parsePdfDrawColor(paint.color) || parsePdfDrawColor('#000000');
  const opacity = (color.opacity ?? 1) * paint.opacity;
  for (const s of paint.segments) {
    page.drawLine({
      start: { x: s.x1, y: pageHeight - s.y1 },
      end: { x: s.x2, y: pageHeight - s.y2 },
      thickness: paint.width,
      color: color.color,
      opacity,
    });
  }
  return paint.segments.length;
};

const drawFlattenedObjectInk = (page, obj, pageHeight, fonts, offset = { x: 0, y: 0 }, stampImages = new Map(), pageSize = null, target = 'appearance') => {
  if (!obj || typeof obj !== 'object') return 0;
  // Nightly 'link-tool': a link prints its border only (no fill).
  if (isLinkMark(obj)) {
    const printed = linkMarkForPrint(obj);
    if (!printed) return 1;
    obj = printed;
  }
  if (obj?.data?.type === 'text-markup' && Array.isArray(obj?.data?.quads)) {
    const color = parsePdfDrawColor(obj.fill, '#f4d35e')
      || parsePdfDrawColor(obj.stroke, '#f4d35e')
      || parsePdfDrawColor('#f4d35e');
    const opacity = Math.max(0.05, Math.min(1, Number(obj.opacity ?? 1)));
    const markupType = String(obj.data.markupType || obj.exportType || 'highlight').toLowerCase();
    // UX: print uses the authored imported stroke weight, just like the page.
    const authoredLineWidth = obj.data.lineWidthSource === 'pdf-border' && Number.isFinite(obj.data.lineWidth) ? Math.max(0, obj.data.lineWidth) : null;
    // Imported links have no app-side paint. Count the no-op as handled so the
    // native border can be removed without sending it through the underline path.
    if (markupType === 'link' && obj.isPdfImported) return 1;
    // An imported replacement suppresses its native appearance once drawn.
    // Keep a pending redaction hollow so the page underneath remains readable.
    const pending = markupType === 'redact' && obj.data.applied !== true;
    // Locally marked, unapplied areas stay out of print until applied.
    if (pending && !isPdfImportedObject(obj)) return 1;
    let count = 0;
    obj.data.quads.forEach((quad) => {
      // Lines are laid out as if the words were level, then turned with them.
      const turn = quadTurn(quad);
      const { left, right, top, bottom } = turnBox(quadPageBox(quad), quarterTurn(-turn));
      const at = (x, y) => {
        const point = turnPoint(x, y, turn);
        return { x: point.x, y: getPdfY(pageHeight, point.y) };
      };
      if (![left, right, top, bottom].every(Number.isFinite) || right <= left || bottom <= top) return;
      if (markupType === 'redact' || markupType === 'highlight') {
        const points = [
          { x: quad.x1, y: quad.y1 },
          { x: quad.x2, y: quad.y2 },
          { x: quad.x4, y: quad.y4 },
          { x: quad.x3, y: quad.y3 },
        ];
        const path = `${points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')} Z`;
        drawSvgPathLinear(page, path, {
          x: 0,
          y: pageHeight,
          ...(pending ? {
            borderColor: rgb(...PENDING_REDACTION_OUTLINE_PDF_RGB),
            borderWidth: Number.isFinite(obj.data.lineWidth) ? Math.max(0, obj.data.lineWidth) : 1.2,
          } : {
            color: markupType === 'redact' ? rgb(0, 0, 0) : color.color,
            opacity: markupType === 'redact' ? 1 : opacity,
            blendMode: markupType === 'highlight' ? BlendMode.Multiply : undefined,
          }),
        });
      } else if (markupType === 'squiggly') {
        const y = bottom - Math.max(0.6, (bottom - top) * 0.08);
        const step = Math.max(1.5, (bottom - top) * 0.2);
        for (let x = left; x < right; x += step) {
          const start = at(x, y);
          const nextPoint = {
            x: Math.min(right, x + step),
            y: y + (Math.floor((x - left) / step) % 2 === 0 ? -step * 0.35 : step * 0.35),
          };
          const end = at(nextPoint.x, nextPoint.y);
          page.drawLine({
            start,
            end,
            thickness: authoredLineWidth ?? Math.max(0.6, (bottom - top) * 0.06),
            color: color.color,
            opacity,
          });
        }
      } else {
        const y = markupType === 'strikeout' ? (top + bottom) / 2 : bottom - Math.max(0.6, (bottom - top) * 0.08);
        page.drawLine({
          start: at(left, y),
          end: at(right, y),
          thickness: authoredLineWidth ?? Math.max(0.6, (bottom - top) * 0.06),
          color: color.color,
          opacity,
        });
      }
      count += 1;
    });
    return count;
  }
  if (Array.isArray(obj.objects)) {
    const parentLeft = Number(obj.left) || 0;
    const parentTop = Number(obj.top) || 0;
    return obj.objects.reduce((sum, child) => {
      const shiftedChild = {
        ...child,
        left: (Number(child?.left) || 0) + parentLeft,
        top: (Number(child?.top) || 0) + parentTop,
        x1: child?.x1 !== undefined ? (Number(child.x1) || 0) + parentLeft : child?.x1,
        y1: child?.y1 !== undefined ? (Number(child.y1) || 0) + parentTop : child?.y1,
        x2: child?.x2 !== undefined ? (Number(child.x2) || 0) + parentLeft : child?.x2,
        y2: child?.y2 !== undefined ? (Number(child.y2) || 0) + parentTop : child?.y2,
      };
      // A child whose endpoints were just made ABSOLUTE must not also carry a
      // frame box: resolveLineWorldGeometry (2026-09-10) reads left/top/width/
      // height the way the renderer does, and for a fabric Line that means
      // adding the box centre to x1..y2. Zeroing the box keeps these children
      // exactly where they printed before that resolver existed - the same
      // rule legacyArrowGroupToLine follows on the export side.
      if (child?.x1 !== undefined) {
        shiftedChild.left = 0;
        shiftedChild.top = 0;
        shiftedChild.width = 0;
        shiftedChild.height = 0;
      }
      return sum + drawFlattenedObject(page, shiftedChild, pageHeight, fonts, offset, stampImages, null, target);
    }, 0);
  }
  const type = String(obj.type || '').toLowerCase();
  const shifted = offset.x || offset.y
    ? { ...obj, left: (Number(obj.left) || 0) + offset.x, top: (Number(obj.top) || 0) + offset.y }
    : obj;
  const stroke = resolvedPdfPaint(shifted?.stroke, '#000000');
  const fill = resolvedPdfPaint(shifted?.fill, 'transparent');
  const left = getObjNumber(shifted, 'left');
  const top = getObjNumber(shifted, 'top');
  const scaleX = Math.abs(Number(shifted?.scaleX ?? 1) || 1);
  const scaleY = Math.abs(Number(shifted?.scaleY ?? 1) || 1);
  const width = Math.max(0, getObjNumber(shifted, 'width') * scaleX);
  const height = Math.max(0, getObjNumber(shifted, 'height') * scaleY);
  const strokeWidth = stroke ? Math.max(0, Number(shifted?.strokeWidth) || 1) : 0;

  if (isSymbolStamp(shifted)) return drawFlattenedSymbolStamp(page, shifted, pageHeight);
  if (isPdfStampProxy(shifted)) {
    const image = stampImages.get(shifted.src || shifted.dataUrl);
    if (!image || width <= 0 || height <= 0) return 0;
    const angle = shifted?.data?.pdfStampAppearanceRotationBaked === true
      ? 0
      : Number(shifted.angle) || 0;
    const pdfAngle = -angle;
    const centerX = left + width / 2;
    const centerY = getPdfY(pageHeight, top + height / 2);
    const radians = pdfAngle * Math.PI / 180;
    const originDx = -width / 2;
    const originDy = -height / 2;
    const imageX = centerX + originDx * Math.cos(radians) - originDy * Math.sin(radians);
    const imageY = centerY + originDx * Math.sin(radians) + originDy * Math.cos(radians);
    page.drawImage(image, {
      x: imageX,
      y: imageY,
      width,
      height,
      opacity: Number.isFinite(Number(shifted.opacity))
        ? Math.max(0, Math.min(1, Number(shifted.opacity)))
        : 1,
      ...(angle ? { rotate: degrees(pdfAngle) } : {}),
    });
    return 1;
  }

  if ((type === 'circle' || type === 'ellipse') && shifted?.data?.type === 'counter') {
    drawFlattenedCounterPin(page, shifted, pageHeight, fonts.bold);
    return 1;
  }

  if (type === 'path') {
    const transform = createInkPageTransform(shifted, shifted.path);
    const smoothed = resolveSmoothVariablePenExport(shifted);
    const transformedPath = transformInkPath(smoothed ? smoothed.path : shifted.path, transform);
    const path = fabricPathToSvgPath(transformedPath);
    if (!path) return 0;
    // Paint decisions come from the SAME derivation the screen uses so print
    // matches the app exactly: filled outline ink (pen strokes, erased ink,
    // imported filled Ink) fills with the ink colour and no stroke; anything
    // else is a genuinely stroked path.
    const pathAttrs = renderPathToSvgAttrs(shifted);
    if (pathAttrs.filledOutline || (pathAttrs.strokeWidth === 0 && pathAttrs.fill && pathAttrs.fill !== 'none')) {
      return drawFilledOutlineInk(page, transformedPath, pageHeight, {
        ...pathAttrs,
        opacity: pathAttrs.opacity ?? pathAttrs.fillOpacity ?? shifted?.opacity,
        blendMode: shifted?.globalCompositeOperation === 'multiply' ? 'Multiply' : undefined,
      });
    }
    // GOTCHA (drawSvgPath origin trap — see drawFlattenedArrowheadSpec):
    // origin {x: 0, y: pageHeight} + RAW app-space (y-down) path coordinates.
    // The default origin (page bottom-left) negates y off-page.
    const objectOpacity = Number.isFinite(Number(shifted?.opacity))
      ? Math.max(0, Math.min(1, Number(shifted.opacity)))
      : 1;
    page.pushOperators(pushGraphicsState(), setLineJoin(1));
    drawSvgPathLinear(page, path, {
      x: 0,
      y: pageHeight,
      borderColor: stroke?.color,
      borderWidth: strokeWidth * transform.strokeScale,
      borderOpacity: (stroke?.opacity ?? 1) * objectOpacity,
      borderLineCap: String(shifted?.strokeLineCap || 'round').toLowerCase() === 'round'
        ? LineCapStyle.Round
        : undefined,
      blendMode: shifted?.globalCompositeOperation === 'multiply' ? BlendMode.Multiply : undefined,
    });
    page.pushOperators(popGraphicsState());
    return 1;
  }
  // The SVG and canvas renderers put legacy borders inside their bounds.
  // New shapes store their path centreline. Cloud outlines have their own geometry.
  // An editable PDF appearance also supplies the path on re-import. Insetting
  // that path would shrink the mark again on every save and reopen.
  const borderInset = target === 'print' && Number(shifted?.strokeWidth) > 0
    && shifted.globalCompositeOperation !== 'multiply'
    && shifted.data?.strokeRenderContract !== DRAWN_CENTERED_STROKE_CONTRACT
    ? strokeWidth / 2 : 0;
  if (type === 'rect') {
    if (isStickyNoteGlyphObject(shifted)) {
      const angle = Number(shifted?.angle) || 0;
      const center = { x: left + width / 2, y: top + height / 2 };
      const glyph = buildStickyNoteGlyphSpec({
        width,
        height,
        left: -width / 2,
        top: -height / 2,
      });
      const glyphFill = parsePdfDrawColor(shifted.fill || '#ffeb3b', '#ffeb3b');
      const glyphStroke = parsePdfDrawColor(stickyNoteOutlineColor(shifted.fill), '#5f5200');
      const glyphStrokeWidth = Math.max(1, Math.min(width, height) * 0.06);
      drawSvgPathLinear(page, glyph.bubblePath, {
        x: center.x,
        y: getPdfY(pageHeight, center.y),
        rotate: degrees(-angle),
        color: glyphFill?.color,
        opacity: glyphFill?.opacity ?? 1,
        borderColor: glyphStroke?.color,
        borderOpacity: glyphStroke?.opacity ?? 1,
        borderWidth: glyphStrokeWidth,
      });
      for (const line of glyph.textLines) {
        const start = rotateAppPoint({ x: center.x + line.x1, y: center.y + line.y1 }, center, angle);
        const end = rotateAppPoint({ x: center.x + line.x2, y: center.y + line.y2 }, center, angle);
        page.drawLine({
          start: { x: start.x, y: getPdfY(pageHeight, start.y) },
          end: { x: end.x, y: getPdfY(pageHeight, end.y) },
          thickness: glyphStrokeWidth,
          color: glyphStroke?.color,
          opacity: glyphStroke?.opacity ?? 1,
          lineCap: LineCapStyle.Round,
        });
      }
      return 1;
    }
    // UX (2026-07-17, line style): dashed/dotted rect borders (incl. the
    // callout text box, which flattens through this branch) print with their
    // on-screen dash pattern instead of flattening solid.
    const rectDash = drawnDashArray(shifted);
    const angle = Number(shifted?.angle) || 0;
    // Screen parity: a rect whose stroke is null/transparent has NO border
    // (the imported-highlight proxy is exactly that — it printed with a black
    // hairline because the paint fallback substituted #000). And the object's
    // own opacity multiplies the fill colour's alpha (a hex fill at 45%
    // object opacity is 45%, not opaque).
    const rawStroke = shifted?.stroke;
    const hasBorder = !(rawStroke === null || rawStroke === undefined || rawStroke === '' || rawStroke === 'transparent')
      && strokeWidth > 0;
    const objectOpacity = Number.isFinite(Number(shifted?.opacity)) ? Math.max(0, Math.min(1, Number(shifted.opacity))) : 1;
    const common = {
      borderColor: hasBorder ? stroke?.color : undefined,
      borderWidth: hasBorder ? strokeWidth : 0,
      color: fill?.color,
      opacity: fill ? (fill.opacity ?? 1) * objectOpacity : undefined,
      borderOpacity: hasBorder ? (stroke?.opacity ?? 1) * objectOpacity : undefined,
      blendMode: shifted?.globalCompositeOperation === 'multiply' ? BlendMode.Multiply : undefined,
    };
    // A cloud rect prints through the shared cloud path (drawFlattenedCloud
    // returns false for unusable geometry, e.g. a non-finite corner, so that
    // case falls through to the plain rectangle branches below).
    if (drawFlattenedCloud(page, shifted, pageHeight)) {
      return 1;
    }
    const off = hasBorder ? borderInset : 0;
    const x = left + off;
    const y = top + off;
    const w = Math.max(0, width - off * 2);
    const h = Math.max(0, height - off * 2);
    // Owner Test 15 (2026-10-02): a see-through border never shows the fill
    // under its inner half - the fill is the box pulled in by half the
    // stroke width (shapeFillKnockout.js), painted first; the border is then
    // stroked alone, exactly where it always was.
    if (hasBorder && fill?.color && shouldKnockOutShapeFill({
      fill: shifted?.fill,
      stroke: rawStroke,
      strokeWidth,
      opacity: objectOpacity,
    })) {
      const inner = insetRectForFill({ x, y, width: w, height: h }, strokeWidth);
      const fillOnly = { color: common.color, opacity: common.opacity, borderWidth: 0, blendMode: common.blendMode };
      const strokeOnly = {
        color: undefined,
        borderColor: common.borderColor,
        borderWidth: common.borderWidth,
        borderOpacity: common.borderOpacity,
        blendMode: common.blendMode,
      };
      if (angle) {
        const center = { x: x + w / 2, y: y + h / 2 };
        const pathOf = (box) => {
          const points = [
            { x: box.x, y: box.y }, { x: box.x + box.width, y: box.y },
            { x: box.x + box.width, y: box.y + box.height }, { x: box.x, y: box.y + box.height },
          ].map((point) => rotateAppPoint(point, center, angle));
          return `${points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')} Z`;
        };
        if (inner.width > 0 && inner.height > 0) {
          drawSvgPathLinear(page, pathOf(inner), { x: 0, y: pageHeight, ...fillOnly });
        }
        drawSvgPathLinear(page, pathOf({ x, y, width: w, height: h }), { x: 0, y: pageHeight, ...strokeOnly });
      } else {
        if (inner.width > 0 && inner.height > 0) {
          page.drawRectangle({
            x: inner.x, y: getPdfY(pageHeight, inner.y + inner.height), width: inner.width, height: inner.height, ...fillOnly,
          });
        }
        page.drawRectangle({
          x, y: getPdfY(pageHeight, y + h), width: w, height: h, ...strokeOnly,
          ...borderDashProps(rectDash),
        });
      }
      return 1;
    }
    if (angle) {
      const center = { x: x + w / 2, y: y + h / 2 };
      const points = [
        { x, y }, { x: x + w, y },
        { x: x + w, y: y + h }, { x, y: y + h },
      ].map((point) => rotateAppPoint(point, center, angle));
      const d = `${points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')} Z`;
      drawSvgPathLinear(page, d, { x: 0, y: pageHeight, ...common });
    } else {
      page.drawRectangle({
        x, y: getPdfY(pageHeight, y + h), width: w, height: h, ...common,
        ...borderDashProps(rectDash),
      });
    }
    return 1;
  }
  if (type === 'circle' || type === 'ellipse') {
    const radius = Number(shifted?.radius) || Math.max(width, height) / 2 || 10;
    const rx = (Number(shifted?.rx) || radius) * scaleX;
    const ry = (Number(shifted?.ry) || radius) * scaleY;
    const cx = left + rx; const cy = top + ry;
    const xRadius = Math.max(0, rx - borderInset);
    const yRadius = Math.max(0, ry - borderInset);
    const angle = Number(shifted?.angle) || 0;
    const drawnEllipseDash = drawnDashArray(shifted);
    const ellipseDash = borderDashProps(drawnEllipseDash);
    const common = { ...ellipseDash, borderColor: stroke?.color, borderWidth: strokeWidth, color: fill?.color, opacity: fill?.opacity ?? 1, borderOpacity: stroke?.opacity, blendMode: shifted?.globalCompositeOperation === 'multiply' ? BlendMode.Multiply : undefined };
    // UX 2026-09-09: an ellipse/circle carrying the Cloud style prints its
    // scalloped edge, exactly like a cloud rect - same shared resolver, same
    // outline and scalloped fill the screen shows.
    if (drawFlattenedCloud(page, shifted, pageHeight)) return 1;
    // Owner Test 15 (2026-10-02): a see-through border never shows the fill
    // under its inner half - the fill is clipped off the stroke band, then
    // the border is stroked alone, where it always was.
    if (fill?.color && stroke && strokeWidth > 0 && shouldKnockOutShapeFill({
      fill: shifted?.fill,
      stroke: shifted?.stroke,
      strokeWidth,
      opacity: shifted?.opacity,
    })) {
      // A tilted ellipse is stroked as the 48-gon below, so its band is
      // that 48-gon's; an upright one is a true ellipse, finely sampled.
      const outline = sampleEllipsePoints({ cx, cy, rx: xRadius, ry: yRadius }, angle ? 48 : 0)
        .map((point) => rotateAppPoint(point, { x: cx, y: cy }, angle));
      const fillOnly = { color: common.color, opacity: common.opacity, borderWidth: 0, blendMode: common.blendMode };
      const strokeOnly = {
        color: undefined,
        borderColor: common.borderColor,
        borderWidth: common.borderWidth,
        borderOpacity: common.borderOpacity,
        blendMode: common.blendMode,
        ...ellipseDash,
      };
      const drawEllipseWith = (paint) => {
        if (angle) {
          const points = Array.from({ length: 48 }, (_, index) => {
            const theta = index * Math.PI * 2 / 48;
            return rotateAppPoint({ x: cx + Math.cos(theta) * xRadius, y: cy + Math.sin(theta) * yRadius }, { x: cx, y: cy }, angle);
          });
          const d = `${points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')} Z`;
          drawSvgPathLinear(page, d, { x: 0, y: pageHeight, ...paint });
        } else {
          page.drawEllipse({ x: cx, y: getPdfY(pageHeight, cy), xScale: xRadius, yScale: yRadius, ...paint });
        }
      };
      if (drawFillOutsideStrokeBand(page, outline, { closed: true, halfWidth: strokeWidth / 2, pageHeight }, () => drawEllipseWith(fillOnly))) {
        drawEllipseWith(strokeOnly);
        return 1;
      }
    }
    if (angle) {
      const points = Array.from({ length: 48 }, (_, index) => {
        const theta = index * Math.PI * 2 / 48;
        return rotateAppPoint({ x: cx + Math.cos(theta) * xRadius, y: cy + Math.sin(theta) * yRadius }, { x: cx, y: cy }, angle);
      });
      const d = `${points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')} Z`;
      drawSvgPathLinear(page, d, { x: 0, y: pageHeight, ...common });
    } else {
      page.drawEllipse({ x: cx, y: getPdfY(pageHeight, cy), xScale: xRadius, yScale: yRadius, ...common });
    }
    return 1;
  }
  if (type === 'line') {
    drawFlattenedLine(page, shifted, pageHeight, fonts, pageSize);
    return 1;
  }
  if (type === 'polygon') return drawFlattenedPolygon(page, shifted, pageHeight, true) ? 1 : 0;
  if (type === 'polyline') {
    if (!drawFlattenedPolygon(page, shifted, pageHeight, false)) return 0;
    // A cloud polyline ends in the engine's rounded tails, not an arrowhead -
    // renderPolyline returns before its ending specs for the same reason.
    if (!resolveAnnotationCloudSpec(shifted)) drawFlattenedPolylineEndings(page, shifted, pageHeight);
    return 1;
  }
  if (type === 'textbox' || type === 'text' || type === 'i-text') {
    // UX 2026-07-17: pass the whole fonts map so bold/italic text prints in
    // the matching Helvetica variant instead of always regular.
    drawFlattenedText(page, shifted, pageHeight, fonts);
    return 1;
  }
  return 0;
};

const drawUniformHighlightMask = (page, objects, pageHeight) => {
  const first = objects?.[0];
  const quads = (objects || []).flatMap((obj) => (Array.isArray(obj?.data?.quads) ? obj.data.quads : []));
  if (!first || quads.length === 0) return 0;
  const color = parsePdfDrawColor(first.fill || first.stroke || '#f4d35e', '#f4d35e');
  const opacity = Math.max(0.05, Math.min(1, Number(first.opacity ?? 1)));
  const path = quads.map((quad) => {
    const points = [
      { x: quad.x1, y: quad.y1 },
      { x: quad.x2, y: quad.y2 },
      { x: quad.x4, y: quad.y4 },
      { x: quad.x3, y: quad.y3 },
    ];
    if (!points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))) return '';
    return `${points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')} Z`;
  }).filter(Boolean).join(' ');
  if (!path) return 0;
  drawSvgPathLinear(page, path, {
    x: 0,
    y: pageHeight,
    color: color.color,
    opacity,
    blendMode: BlendMode.Multiply,
  });
  return 1;
};

/**
 * The three pieces the app draws for a callout - the leader from the text box
 * to the knee, the leader from the knee to the arrow with its head, and the
 * text box with its border, fill and glyphs - each as the ink it paints and
 * the app-space (y-down) box that ink fits inside.
 *
 * ONE description of the callout's ink, used by BOTH surfaces: the flattened
 * print (drawFlattenedCallout, right below) paints the three in order, and the
 * /Annots writer (createCalloutAnnotations) gives each exported part its own
 * /AP /N built from the SAME draw. That is what makes the composite of the
 * three appearance streams the print, piece for piece - and it cannot drift,
 * because there is only one description to change.
 *
 * @returns {Array<{part: string, hidden: boolean, bounds: object, draw: Function}>|null}
 */
const calloutFlattenParts = (calloutObj, fonts = null) => {
  if (!calloutObj) return null;
  const style = calloutObj.style || {};
  // The whole callout takes its opacity (renderCallout's <g opacity>).
  const calloutOpacity = Math.max(0.2, Math.min(1, Number(style.borderOpacity ?? 1)));
  const solidStroke = style.borderColor || style.lineColor || '#1e293b';
  const stroke = calloutOpacity < 1 ? colorWithAlpha(solidStroke, calloutOpacity) : solidStroke;
  const strokeWidth = Math.max(1, Number(style.lineThickness || 2));
  const arrowTip = calloutObj.arrowTip;
  const knee = calloutObj.knee;
  const textBox = calloutObj.textBox;
  if (!arrowTip || !knee || !textBox) return null;
  // UX (2026-07-17, callout line style): style.lineStyle dashes line1/line2
  // AND the box border in print, mirroring the SVG renderer / canvas painter;
  // the arrowhead stays solid (same as the arrow tool). Absent → solid.
  const leaderDash = calloutLineDashArray(style.lineStyle);
  const leaderDashProps = leaderDash ? { strokeDashArray: leaderDash } : {};
  // The box the page shows is taller than the stored one by its descender
  // room, so the leader meets the bottom edge where the screen draws it.
  const screenFontSize = Number(style.fontSize || 12) || 12;
  const boxHeight = textBox.height + screenFontSize * CALLOUT_DESCENDER_RATIO;
  const boxBorderWidth = Math.max(1, strokeWidth * 0.7);
  const boxFill = style.fillColor
    ? colorWithAlpha(style.fillColor, Math.max(0.08, Math.min(1, Number(style.fillOpacity ?? 0.4))))
    : (style.backgroundColor || 'transparent');
  // Print anchors line 1 exactly where the screen does: the box-edge point
  // nearest the knee (calculateCalloutConnection), with the same bad-geometry
  // rescue — not a fixed left-middle anchor, which flattened the knee away.
  const connection = calculateCalloutConnection(
    textBox.left, textBox.top, textBox.width, boxHeight, knee, arrowTip, 0,
  );
  const line1Start = connection.line1Start;
  const effectiveKnee = connection.effectiveKnee || knee;
  const line1Object = { type: 'line', x1: line1Start.x, y1: line1Start.y, x2: effectiveKnee.x, y2: effectiveKnee.y, stroke, strokeWidth, ...leaderDashProps };
  // UX (print flatten callout arrowhead): honor style.arrowheadStyle via the
  // shared arrow-tool spec — same default (solid triangle) and same line2
  // shortening the SVG renderer / canvas painter use, so print matches the
  // screen for every head style. Replaces the old hard-coded ClosedArrow.
  const arrowheadStyle = resolveCalloutArrowheadStyle(style);
  const arrowAngleDeg = (
    Math.atan2(arrowTip.y - knee.y, arrowTip.x - knee.x) * 180
  ) / Math.PI;
  const arrowheadSpec = buildArrowheadRenderSpec(
    arrowheadStyle, arrowTip.x, arrowTip.y, arrowAngleDeg, stroke, strokeWidth,
    { length: Math.hypot(arrowTip.x - knee.x, arrowTip.y - knee.y) },
  );
  let line2EndX = arrowTip.x;
  let line2EndY = arrowTip.y;
  if (arrowheadStyle === ARROWHEAD_STYLES.SOLID_TRIANGLE
    || arrowheadStyle === ARROWHEAD_STYLES.OPEN_TRIANGLE) {
    // Shorten line2 into the back of the head so the tail doesn't poke
    // through the point — same formula as the SVG/canvas surfaces.
    const { headSize } = arrowheadSpec;
    const angleRad = (arrowAngleDeg * Math.PI) / 180;
    line2EndX = arrowTip.x - (headSize / 3) * Math.cos(angleRad);
    line2EndY = arrowTip.y - (headSize / 3) * Math.sin(angleRad);
  }
  // The leader into the arrow starts at the RAW knee, which is what this
  // surface has always drawn. (The screen surfaces start it at
  // connection.line2Start; the two only differ in the knee-inside-the-box
  // rescue, and that print/screen difference is deliberately left alone here -
  // it is a separate defect, and the /AP below reproduces the PRINT so export
  // and print cannot disagree about a callout.)
  const line2Object = { type: 'line', x1: knee.x, y1: knee.y, x2: line2EndX, y2: line2EndY, stroke, strokeWidth, ...leaderDashProps };
  const boxObject = {
    type: 'rect',
    left: textBox.left,
    top: textBox.top,
    width: textBox.width,
    height: boxHeight,
    stroke: solidStroke,
    strokeWidth: boxBorderWidth,
    ...(leaderDash ? { strokeDashArray: growDash(leaderDash, strokeWidth) } : {}),
    fill: boxFill,
    opacity: calloutOpacity,
  };
  // w43: line style Cloud clouds ONLY the text box (the leaders above get no
  // dash for 'cloud' and stay straight). The cloud is built from exactly the
  // box the SCREEN clouds - renderCallout / drawCallout: the visible box with
  // its fontSize*0.35 descender room, a 0.7x border, the fill at its own
  // opacity and the callout's border opacity - so print and export fit the
  // same crowns the page shows. null when the callout is not clouded.
  const boxCloud = calloutCloudIntensity(calloutObj) == null ? null : calloutBoxCloudStandIn(calloutObj, {
    x: textBox.left,
    y: textBox.top,
    width: textBox.width,
    height: boxHeight,
  }, {
    stroke: solidStroke,
    strokeWidth: boxBorderWidth,
    fill: boxFill,
    opacity: calloutOpacity,
  });
  const fontSize = style.fontSize || 14;
  // The text is laid out the way the screen lays it out (renderCallout): the
  // 6pt side inset, no inset above or below, centred in the box plus its
  // descender room, the callout's own line step and wrap mode. It was inset
  // 4pt more on every side and stepped like a plain text box, so a callout
  // that wraps on screen came out as one line cut mid-word (Survey #2629).
  const textObject = {
    type: 'textbox',
    left: textBox.left,
    top: textBox.top,
    width: Math.max(1, textBox.width),
    height: Math.max(1, textBox.height),
    isCalloutText: true,
    verticalAlign: style.verticalAlign || 'middle',
    lineHeight: Number(style.lineHeight) || 1,
    splitByGrapheme: style.wrapWords !== true,
    text: calloutObj.text || '',
    fill: style.fontColor || '#1e293b',
    opacity: calloutOpacity,
    fontSize,
    // UX 2026-07-17: thread the callout text-style booleans through so the
    // printed callout text matches the on-screen bold/italic/underline/
    // strikethrough styling (mapped inside drawFlattenedText).
    bold: style.bold === true,
    italic: style.italic === true,
    underline: style.underline === true,
    strikethrough: style.strikethrough === true,
  };
  // Ink boxes in app space (y-down). A leader pads by the stroke's outer half;
  // the arrow part must also hold the head, which reaches max(8, 3w) past the
  // tip (buildArrowheadRenderSpec). The text part holds the box border and a
  // third of an em of descender room - the same allowance
  // plainAppearanceGeometry keeps for a plain text box.
  const leaderPad = strokeWidth / 2 + PLAIN_APPEARANCE_EXTRA_PAD;
  const headPad = Math.max(8, strokeWidth * 3) + strokeWidth + PLAIN_APPEARANCE_EXTRA_PAD;
  return [
    {
      part: 'line1',
      hidden: connection.shouldHideLine1 === true,
      geometry: { x1: line1Start.x, y1: line1Start.y, x2: effectiveKnee.x, y2: effectiveKnee.y },
      bounds: boundsOfPoints([{ x: line1Start.x, y: line1Start.y }, { x: effectiveKnee.x, y: effectiveKnee.y }], leaderPad),
      // drawFlattenedLine returns nothing; a leader always paints, so the
      // part reports the one piece it drew.
      draw: (page, pageHeight) => {
        drawFlattenedLine(page, line1Object, pageHeight);
        return 1;
      },
    },
    {
      part: 'line2',
      hidden: false,
      geometry: { x1: knee.x, y1: knee.y, x2: arrowTip.x, y2: arrowTip.y },
      bounds: boundsOfPoints([{ x: knee.x, y: knee.y }, { x: arrowTip.x, y: arrowTip.y }], headPad),
      draw: (page, pageHeight) => {
        drawFlattenedLine(page, line2Object, pageHeight);
        drawFlattenedArrowheadSpec(page, arrowheadSpec, pageHeight);
        return 1;
      },
    },
    {
      part: 'text',
      hidden: false,
      // The box the user drew, which /RD points back to from the padded
      // appearance box.
      base: {
        minX: textBox.left,
        minY: textBox.top,
        maxX: textBox.left + textBox.width,
        maxY: textBox.top + boxHeight,
      },
      // Grown to hold the glyphs the label really paints, exactly as a plain
      // text box's appearance box is - a callout narrow enough to clip one
      // wide glyph is the same defect (see flattenedTextInkBounds).
      bounds: unionAppBounds(boundsWithFlattenedTextInk(
        inflateAppBounds(
          {
            minX: textBox.left,
            minY: textBox.top,
            maxX: textBox.left + textBox.width,
            maxY: textBox.top + boxHeight,
          },
          strokeWidth / 2 + PLAIN_APPEARANCE_EXTRA_PAD + fontSize * 0.35 + 1,
        ),
        textObject,
        fonts,
      ), cloudStandInAppBounds(boxCloud)),
      draw: (page, pageHeight, fonts) => {
        const drawn = boxCloud && drawFlattenedCloud(page, boxCloud, pageHeight)
          ? 1
          : drawFlattenedObject(page, boxObject, pageHeight, fonts);
        drawFlattenedText(page, textObject, pageHeight, fonts);
        return drawn || 1;
      },
    },
  ];
};

// The four text-markup kinds that paint ink of their own. /Link paints
// nothing, and /Redact already carries the marked-for-redaction overlay its
// own writer attaches.
const TEXT_MARKUP_APPEARANCE_KINDS = new Set(['highlight', 'underline', 'strikeout', 'squiggly']);

/**
 * Give an exported text markup the /AP /N that draws exactly what the print
 * draws for it: the multiply-blended quads of a highlight, the line at the
 * baseline offset of an underline, the line through the middle of a strikeout,
 * the zigzag of a squiggly.
 *
 * 2026-09-10 - buildTextMarkupDict never built one, so a marked-up file opened
 * in macOS Preview / Quick Look showed NOTHING (they paint only appearance
 * streams), and readers that improvise from /QuadPoints drew their own idea of
 * the mark: poppler's underline came out 25% heavier than the app's and its
 * squiggly half again as dense.
 *
 * The markup adapters author the page's REAL user space, so the appearance -
 * which is drawn in the writers' virtual frame like every other /AP - carries
 * the page-frame matrix itself instead of going through
 * remapAnnotationRefToPageFrame.
 */
const applyTextMarkupAppearanceToRef = (pdfDoc, page, ref, fabricObj, pageHeight, markupKind) => {
  if (!TEXT_MARKUP_APPEARANCE_KINDS.has(markupKind)) return false;
  const quads = Array.isArray(fabricObj?.data?.quads) ? fabricObj.data.quads : [];
  if (!quads.length) return false;
  const authoredLineWidth = fabricObj?.data?.lineWidthSource === 'pdf-border'
    && Number.isFinite(fabricObj.data.lineWidth)
    ? Math.max(0, fabricObj.data.lineWidth)
    : null;
  let bounds = null;
  let pad = 0;
  for (const quad of quads) {
    const { left, right, top, bottom } = quadPageBox(quad);
    if (![left, right, top, bottom].every(Number.isFinite) || right <= left || bottom <= top) continue;
    const turn = quadTurn(quad);
    const lineHeight = turn === 90 || turn === 270 ? right - left : bottom - top;
    bounds = bounds ? {
      minX: Math.min(bounds.minX, left),
      minY: Math.min(bounds.minY, top),
      maxX: Math.max(bounds.maxX, right),
      maxY: Math.max(bounds.maxY, bottom),
    } : {
      minX: left, minY: top, maxX: right, maxY: bottom,
    };
    // How far this kind's ink can reach outside the quad: half the line's
    // thickness, and for a squiggly the amplitude of the zigzag on top of it
    // (the same numbers drawFlattenedObject uses for the markup below).
    const thickness = authoredLineWidth ?? Math.max(0.6, lineHeight * 0.06);
    const amplitude = markupKind === 'squiggly'
      ? Math.max(1.5, lineHeight * 0.2) * 0.35
      : 0;
    pad = Math.max(pad, thickness / 2 + amplitude);
  }
  if (!bounds) return false;
  return applyFlattenedAppearanceToRef(
    pdfDoc,
    ref,
    pageHeight,
    inflateAppBounds(bounds, pad + PLAIN_APPEARANCE_EXTRA_PAD),
    // The print's own markup drawer, on the same quads the dict's /QuadPoints
    // record - one description of the mark, drawn once.
    (scratch) => drawFlattenedObject(scratch, fabricObj, pageHeight, {}),
    { pageFrameMatrix: getAnnotationPageFrameMatrix(page, pageHeight) },
  );
};

const drawFlattenedCallout = (page, calloutObj, pageHeight, fonts) => {
  const parts = calloutFlattenParts(calloutObj);
  if (!parts) return 0;
  // The order the composite has always been painted in: leader to the knee,
  // leader to the arrow with its head, then the box and its text on top.
  parts.forEach((part) => {
    if (!part.hidden) part.draw(page, pageHeight, fonts);
  });
  return 1;
};

const decodedPdfText = (value) => {
  try {
    if (typeof value?.decodeText === 'function') return decodePdfLibText(value);
    if (typeof value?.asString === 'function') return String(value.asString()).replace(/^\//, '');
  } catch { /* malformed form value */ }
  return '';
};

const inheritedWidgetValue = (pdfDoc, widget, key) => {
  let node = widget;
  for (let guard = 0; node instanceof PDFDict && guard < 32; guard += 1) {
    const raw = node.get(PDFName.of(key));
    if (raw) return pdfDoc.context.lookup(raw);
    const parent = node.get(PDFName.of('Parent'));
    node = parent ? pdfDoc.context.lookupMaybe(parent, PDFDict) : null;
  }
  return null;
};

const widgetColor = (pdfDoc, widget, key) => {
  const appearance = pdfDoc.context.lookupMaybe(widget.get(PDFName.of('MK')), PDFDict);
  const components = appearance
    ? readPdfNativeNumberArray(pdfDoc, appearance.get(PDFName.of(key)))
    : null;
  if (components?.length === 1) return rgb(components[0], components[0], components[0]);
  if (components?.length === 3) return rgb(...components);
  if (components?.length === 4) {
    const [c, m, y, k] = components;
    return rgb(1 - Math.min(1, c + k), 1 - Math.min(1, m + k), 1 - Math.min(1, y + k));
  }
  return null;
};

const widgetBorderWidth = (pdfDoc, widget) => {
  const borderStyle = pdfDoc.context.lookupMaybe(widget.get(PDFName.of('BS')), PDFDict);
  const styleWidth = borderStyle
    ? readPdfNativeNumber(pdfDoc, borderStyle.get(PDFName.of('W')))
    : null;
  if (Number.isFinite(styleWidth)) return Math.max(0, styleWidth);
  const border = readPdfNativeNumberArray(pdfDoc, widget.get(PDFName.of('Border')));
  return Math.max(0, Number(border?.[2]) || 0);
};

const fieldDefaultFontSize = (pdfDoc, widget) => {
  const da = decodedPdfText(inheritedWidgetValue(pdfDoc, widget, 'DA'));
  const match = da.match(/(?:^|\s)(\d*\.?\d+)\s+Tf(?:\s|$)/);
  const size = Number(match?.[1]);
  return Number.isFinite(size) && size > 0 ? size : null;
};

const fieldFlags = (pdfDoc, widget) => {
  const value = inheritedWidgetValue(pdfDoc, widget, 'Ff');
  return Math.max(0, Math.trunc(readPdfNativeNumber(pdfDoc, value) || 0));
};

// `measureWidth` is a (value) => width closure so the caller can measure with
// the whole font fallback chain, not just one font — a field holding CJK must
// wrap on its real width instead of throwing out of the standard font.
const wrapFieldText = (text, measureWidth, maxWidth) => {
  const fits = (value) => {
    try { return measureWidth(value) <= maxWidth; } catch { return true; }
  };
  const splitLongWord = (word) => {
    const parts = [];
    let part = '';
    // Grapheme clusters, not code points — breaking a word mid-cluster loses
    // the emoji exactly the way the annotation-text wrapper used to (see the
    // cluster note in layoutFlattenedText).
    for (const cluster of segmentGraphemes(word)) {
      if (part && !fits(part + cluster)) {
        parts.push(part);
        part = cluster;
      } else {
        part += cluster;
      }
    }
    if (part) parts.push(part);
    return parts;
  };
  const lines = [];
  String(text || '').split(/\r\n?|\n/).forEach((paragraph) => {
    if (!paragraph) {
      lines.push('');
      return;
    }
    let line = '';
    paragraph.split(/\s+/).filter(Boolean).forEach((word) => {
      const parts = fits(word) ? [word] : splitLongWord(word);
      parts.forEach((part) => {
        const candidate = line ? `${line} ${part}` : part;
        if (line && !fits(candidate)) {
          lines.push(line);
          line = part;
        } else {
          line = candidate;
        }
      });
    });
    lines.push(line);
  });
  return lines;
};

// pdf-lib draws the look of any field that has none, was just answered, or
// says its look is out of date. Returns the widgets it could not draw (an
// answer in a script Helvetica lacks): those are drawn from their settings.
const refreshFormAppearances = (pdfDoc) => {
  const undrawn = new Set();
  let fields = [];
  let font = null;
  let stale = false;
  try {
    const form = pdfDoc.getForm();
    fields = form.getFields();
    font = form.getDefaultFont();
    stale = form.acroForm.dict.lookup(PDFName.of('NeedAppearances')) === PDFBool.True;
  } catch { /* a broken form still draws the looks it carries */ }
  fields.forEach((field) => {
    const answerable = field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFOptionList;
    try {
      if ((stale && answerable) || field.needsAppearancesUpdate()) drawAsShown(pdfDoc.getForm(), field, font);
    } catch {
      field.acroField.getWidgets().forEach((widget) => undrawn.add(widget.dict));
    }
  });
  return undrawn;
};

// Bake every form field that shows, answered or not. The field's own
// appearance is drawn (what PDF readers show: a radio stays a circle, a
// dropdown shows its choice). A field with none is drawn from /MK, /BS, /DA
// and the multiline flag. Drawn before the marks, which sit over the fields on
// screen; stripNativeAnnotationsNotOnScreen then drops the live widgets.
const flattenFormWidgetsForPrint = (pdfDoc, fonts, onScreen = false) => {
  const diagnostics = { widgetsFlattened: 0, checkboxesFlattened: 0, textFieldsFlattened: 0 };
  const black = rgb(17 / 255, 17 / 255, 17 / 255);
  const white = rgb(1, 1, 1);
  // A form value typed in Japanese used to throw `WinAnsi cannot encode …`
  // straight out of this function — which is NOT inside the per-annotation
  // fence — and killed the entire print. Field text now rides the same font
  // fallback chain the annotation flattener uses.
  // `size` is passed through because the emoji raster store is keyed by the
  // drawn size as well as the grapheme.
  const fieldRuns = (value, size) => buildTextFontRuns(
    value,
    fonts.regular,
    Array.isArray(fonts?.unicodeFallbacks) ? fonts.unicodeFallbacks : [],
    { emojiStore: fonts?.emojiRasters || null, fontSize: size },
  ).runs;

  const undrawn = refreshFormAppearances(pdfDoc);
  pdfDoc.getPages().forEach((page) => {
    const annots = page.node.lookup(PDFName.of('Annots'));
    if (!(annots instanceof PDFArray)) return;
    for (let index = 0; index < annots.size(); index += 1) {
      const raw = annots.get(index);
      const widget = pdfDoc.context.lookupMaybe(raw, PDFDict);
      if (!(widget instanceof PDFDict)) continue;
      if (decodedPdfText(pdfDoc.context.lookup(widget.get(PDFName.of('Subtype')))) !== 'Widget') continue;
      if (!nativeAnnotationPrintsWithScreen(pdfDoc, widget, onScreen)) continue;
      const fieldType = decodedPdfText(inheritedWidgetValue(pdfDoc, widget, 'FT'));
      if (!undrawn.has(widget) && bakeNormalAppearance(page, widget, 'Field')) {
        diagnostics.widgetsFlattened += 1;
        if (fieldType === 'Btn') diagnostics.checkboxesFlattened += 1;
        else if (fieldType === 'Tx') diagnostics.textFieldsFlattened += 1;
        continue;
      }
      const rect = readPdfNativeNumberArray(pdfDoc, widget.get(PDFName.of('Rect')));
      if (!rect) continue;
      const [x1, y1, x2, y2] = rect;
      const x = Math.min(x1, x2);
      const y = Math.min(y1, y2);
      const width = Math.abs(x2 - x1);
      const height = Math.abs(y2 - y1);
      if (!(width > 0 && height > 0)) continue;

      const backgroundColor = widgetColor(pdfDoc, widget, 'BG');
      const borderColor = widgetColor(pdfDoc, widget, 'BC');
      const borderWidth = widgetBorderWidth(pdfDoc, widget);
      const isRadio = fieldType === 'Btn' && Boolean(fieldFlags(pdfDoc, widget) & (1 << 15));
      const paint = {
        color: backgroundColor || undefined,
        borderColor: borderWidth > 0 ? (borderColor || black) : undefined,
        borderWidth,
      };
      const center = { x: x + width / 2, y: y + height / 2 };
      if (isRadio) {
        const size = Math.max(0.5, (Math.min(width, height) - borderWidth) / 2);
        if (paint.color || paint.borderColor) page.drawCircle({ ...center, size, ...paint });
      } else {
        page.drawRectangle({ x, y, width, height, ...paint });
      }

      const value = inheritedWidgetValue(pdfDoc, widget, 'V');
      if (fieldType === 'Btn') {
        const state = decodedPdfText(widget.get(PDFName.of('AS')) || value);
        if (isRadio && state && state !== 'Off') {
          page.drawCircle({ ...center, size: Math.min(width, height) * 0.25, color: black });
        } else if (state && state !== 'Off') {
          const pad = Math.max(1, Math.min(width, height) * 0.12);
          const checkColor = borderColor || black;
          page.drawRectangle({ x: x + pad, y: y + pad, width: width - 2 * pad, height: height - 2 * pad, color: checkColor });
          page.drawLine({
            start: { x: x + width * 0.23, y: y + height * 0.52 },
            end: { x: x + width * 0.43, y: y + height * 0.3 },
            color: white,
            thickness: Math.max(1.2, Math.min(width, height) * 0.12),
          });
          page.drawLine({
            start: { x: x + width * 0.43, y: y + height * 0.3 },
            end: { x: x + width * 0.78, y: y + height * 0.72 },
            color: white,
            thickness: Math.max(1.2, Math.min(width, height) * 0.12),
          });
        }
        diagnostics.checkboxesFlattened += 1;
      } else if (fieldType === 'Tx' || fieldType === 'Ch') {
        const text = decodedPdfText(value instanceof PDFArray ? value.lookup(0) : value);
        if (text) {
          const multiline = Boolean(fieldFlags(pdfDoc, widget) & (1 << 12));
          let size = fieldDefaultFontSize(pdfDoc, widget)
            || Math.max(4, Math.min(22, height * (multiline ? 0.22 : 0.72)));
          const innerWidth = Math.max(1, width - 4);
          if (!multiline && !fieldDefaultFontSize(pdfDoc, widget)) {
            try {
              const textWidth = widthOfTextRunsAtSize(fieldRuns(text, size), size);
              if (textWidth > innerWidth) size = Math.max(4, size * innerWidth / textWidth);
            } catch { /* keep the field-height size for unmeasurable text */ }
          }
          const lines = multiline
            ? wrapFieldText(text, (value) => widthOfTextRunsAtSize(fieldRuns(value, size), size), innerWidth)
            : [text.replace(/[\r\n]+/g, ' ')];
          const lineHeight = size * 1.2;
          const maxLines = Math.max(1, Math.floor((height - 4) / lineHeight));
          lines.slice(0, maxLines).forEach((line, lineIndex) => {
            let advance = 0;
            fieldRuns(line, size).forEach((run) => {
              const baselineY = multiline
                ? y + height - 2 - size - lineIndex * lineHeight
                : y + Math.max(1, (height - size) / 2);
              if (run.emojiImage) {
                const side = size * (run.emojiAdvanceEm || EMOJI_ADVANCE_EM);
                try {
                  page.drawImage(run.emojiImage, {
                    x: x + 2 + advance,
                    y: baselineY - size * EMOJI_BASELINE_DROP_EM,
                    width: side,
                    height: side,
                  });
                } catch { /* one field emoji, not the whole print */ }
                advance += side;
                return;
              }
              drawTextRun(page, run, {
                x: x + 2 + advance,
                y: baselineY,
                size,
                color: black,
              });
              advance += widthOfTextRunsAtSize([run], size);
            });
          });
        }
        diagnostics.textFieldsFlattened += 1;
      }
      diagnostics.widgetsFlattened += 1;
    }
  });
  return diagnostics;
};

// Form values are drawn by flattenFormWidgetsForPrint, so their characters
// count towards which fallback fonts the sheet needs. Read defensively: a
// malformed AcroForm must not stop the print before it starts.
const formWidgetTextSamples = (pdfDoc) => {
  const samples = [];
  try {
    pdfDoc.getPages().forEach((page) => {
      const annots = page.node.lookup(PDFName.of('Annots'));
      if (!(annots instanceof PDFArray)) return;
      for (let index = 0; index < annots.size(); index += 1) {
        const widget = pdfDoc.context.lookupMaybe(annots.get(index), PDFDict);
        if (!(widget instanceof PDFDict)) continue;
        if (decodedPdfText(pdfDoc.context.lookup(widget.get(PDFName.of('Subtype')))) !== 'Widget') continue;
        const value = decodedPdfText(inheritedWidgetValue(pdfDoc, widget, 'V'));
        if (value) samples.push(value);
      }
    });
  } catch { /* unreadable AcroForm — fall back to no extra fonts */ }
  return samples;
};

// Every string the print flattener will draw, so embedFlattenFonts knows which
// Unicode fallbacks (if any) this sheet needs.
const printableTextSamples = (payload) => {
  const items = [];
  Object.values(payload?.annotationsByPage || {}).forEach((pageData) => {
    (Array.isArray(pageData?.objects) ? pageData.objects : []).forEach((obj) => items.push({ object: obj }));
  });
  (Array.isArray(payload?.callouts) ? payload.callouts : []).forEach((callout) => items.push({ callout }));
  return collectDrawnTextSamples(items);
};

// The font set drawFlattenedText picks from. Shared by the print flattener and
// the plain-shape /AP builder (a text box's appearance IS the flattener's
// output), so both draw a bold / italic / Times / Courier run identically.
// UX 2026-07-17: the oblique variants exist so italic and bold-italic text
// keeps its on-screen slant (flatten used to force regular Helvetica).
//
// `texts` is every string this export will DRAW. Embedding is async and
// drawing is not, so the fallback fonts a text box needs have to be resolved
// up front; passing no texts (or only WinAnsi ones) embeds nothing extra and
// leaves the output byte-identical to before.
const embedFlattenFonts = async (pdfDoc, texts = []) => {
  const fonts = {
    regular: await pdfDoc.embedFont(StandardFonts.Helvetica),
    bold: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
    oblique: await pdfDoc.embedFont(StandardFonts.HelveticaOblique),
    boldOblique: await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique),
    timesRegular: await pdfDoc.embedFont(StandardFonts.TimesRoman),
    timesBold: await pdfDoc.embedFont(StandardFonts.TimesRomanBold),
    timesItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanItalic),
    timesBoldItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
    courierRegular: await pdfDoc.embedFont(StandardFonts.Courier),
    courierBold: await pdfDoc.embedFont(StandardFonts.CourierBold),
    courierOblique: await pdfDoc.embedFont(StandardFonts.CourierOblique),
    courierBoldOblique: await pdfDoc.embedFont(StandardFonts.CourierBoldOblique),
  };
  // COLOUR EMOJI FIRST, because the answer decides whether the monochrome
  // emoji font is needed at all. In a browser (web, the Electron renderer,
  // both Capacitor webviews — every runtime a user actually exports or prints
  // from) each emoji grapheme is painted with the SYSTEM emoji font and
  // embedded as a colour PNG, so the 777 KB outline font is never fetched. In
  // Node (unit tests, the fidelity harnesses) there is no canvas, this returns
  // null, and the chain falls back to those outlines — which is exactly the
  // old behaviour, so the harnesses stay deterministic and byte-stable.
  fonts.emojiRasters = await embedEmojiRasters(pdfDoc, { samples: texts });
  fonts.unicodeFallbacks = await embedUnicodeFallbackFonts(pdfDoc, {
    texts,
    // Helvetica answers "can the standard-14 draw this?" for the whole set —
    // all twelve share WinAnsi, so one probe is enough.
    probeFont: fonts.regular,
    // Only retire the monochrome emoji font when EVERY emoji this export needs
    // really rasterised. One canvas refusal and the outlines come back as the
    // safety net, because the run splitter's fall-through has nothing else.
    hasEmojiRaster: !!fonts.emojiRasters?.complete,
  });
  return fonts;
};

/**
 * The same font set for the PDF-native bake pipeline (pdfNativeExport), which
 * needs it for the FreeText /AP it now writes. Exported rather than inlined so
 * there is exactly ONE definition of "the fonts a text box draws with".
 */
export const embedFlattenFontsForNativeExport = (pdfDoc, texts = []) => embedFlattenFonts(pdfDoc, texts);

const isLinkTextMark = (obj) => obj?.data?.type === 'text-markup'
  && String(obj.data.markupType || '').toLowerCase() === 'link';
const isImportedLinkUntouched = (obj) => isPdfImportedObject(obj) && (isLinkTextMark(obj) || isLinkMark(obj)) && !isEditedPdfImportedObject(obj);

// Flattened export: a link made or changed in Survey stays a link too. Its
// look is already burned in, so the live one carries no border of its own.
const addFlattenedLinks = (pdfDoc, annotationsByPage, pageSizes) => {
  Object.entries(annotationsByPage || {}).forEach(([pageKey, pageData]) => {
    const pageIndex = Number.parseInt(pageKey, 10) - 1;
    if (!(pageIndex >= 0 && pageIndex < pdfDoc.getPageCount())) return;
    const page = pdfDoc.getPage(pageIndex);
    const pageHeight = Number((pageSizes?.[pageKey] || {}).height) || page.getSize().height;
    (pageData?.objects || []).forEach((obj) => {
      const isBox = isLinkMark(obj);
      if ((!isBox && !isLinkTextMark(obj)) || isImportedLinkUntouched(obj)) return;
      try {
        const ref = isBox
          ? adaptLinkBox(obj, {
            pdfDoc,
            page,
            pageHeight,
            destinationFor: (targetPageNumber, box) => linkDestinationFor(pdfDoc, pageSizes, targetPageNumber, box),
          })
          : adaptLink(obj, { pdfDoc, page, pageHeight });
        if (!ref) return;
        const matrix = isBox ? getAnnotationPageFrameMatrix(page, pageHeight) : null;
        if (matrix) remapAnnotationRefToPageFrame(pdfDoc, ref, matrix);
        const dict = pdfDoc.context.lookup(ref, PDFDict);
        dict.delete(PDFName.of('AP'));
        dict.delete(PDFName.of('BS'));
        dict.set(PDFName.of('Border'), pdfDoc.context.obj([0, 0, 0]));
        const annots = page.node.lookup(PDFName.of('Annots'));
        if (annots instanceof PDFArray) annots.push(ref);
        else page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([ref]));
      } catch (error) {
        console.warn('[PDFPrintFlatten] skipped one link', error?.message || error);
      }
    });
  });
};

export const savePDFWithFlattenedRegularAnnotationsForPrint = async (
  pdfFile,
  annotationsByPage,
  pageSizes,
  options = {},
) => {
  const actionType = options?.actionType || 'pdf-print-flattened-regular-annotations';
  const documentId = options?.documentId || null;
  const screenAnnotationsByPage = options?.screenAnnotationsByPage || annotationsByPage || {};
  const source = await normalizePresentationPdf(await pdfFile.arrayBuffer());
  const pdfDoc = sizeEveryPage(await PDFDocument.load(source.bytes));
  dropSurveyCopies(pdfDoc, options?.documentMarks);
  // Rebuild the caller's payload defensively. Survey Markers stay in the same
  // all-visible print set as survey, space, and region shapes.
  const printablePayload = buildPrintableRegularAnnotationPayload({
    annotationsByPage,
    callouts: options?.callouts || [],
    surveyMarkers: options?.surveyMarkers || {},
  });
  // The payload now comes FIRST because the font set depends on it: a text box
  // holding CJK or an emoji needs a Unicode fallback embedded before any glyph
  // is drawn, and embedding is async while drawing is not.
  const fonts = await embedFlattenFonts(pdfDoc, [
    ...printableTextSamples(printablePayload),
    // The app's own field values are written into the AcroForm further down and
    // then drawn, so they need their glyphs too.
    ...collectFormFieldValues(annotationsByPage)
      .map((entry) => (entry?.value == null ? '' : String(entry.value)))
      .filter(Boolean),
    ...formWidgetTextSamples(pdfDoc),
  ]);
  const printableDiagnostics = options?.printableDiagnostics || printablePayload.diagnostics;
  const flattenedExport = actionType === 'pdf-export-flattened';
  // KAL-441: printing with markup also starts from the ORIGINAL PDF bytes, so
  // without this the printed sheet showed empty form boxes even though the user
  // had filled them in on screen.
  const formFieldDiagnostics = applyFormFieldValuesToPdfDoc(
    pdfDoc,
    collectFormFieldValues(annotationsByPage),
  );
  const flattenedFormDiagnostics = flattenFormWidgetsForPrint(pdfDoc, fonts, flattenedExport);
  let flattenedPrintAnnotationsAdded = 0;
  // 2026-09-10 — ONE bad annotation must never cost the user the whole print.
  // Until today a throw anywhere in a drawer (getCloudPathBounds blew the call
  // stack on a full-sheet cloud) escaped this function and printing failed
  // outright, while the /Annots exporter - which catches per annotation - at
  // least produced the rest of the file. Every draw below is now fenced: the
  // shape that threw is skipped with a diagnostic naming it, and every other
  // annotation still prints.
  const flattenPrintSkips = [];
  const drawFlattenedSafely = (label, obj, draw) => {
    try {
      return draw();
    } catch (error) {
      const skip = {
        reason: 'flatten-draw-failed',
        kind: label,
        id: obj?.id || obj?.data?.id || null,
        type: obj?.type || obj?.data?.type || null,
        error: String(error?.message || error),
      };
      flattenPrintSkips.push(skip);
      console.warn('[PDFPrintFlatten] skipped one annotation that failed to draw', skip);
      return 0;
    }
  };
  const stampImages = await embedStampProxyImages(
    pdfDoc,
    Object.values(printablePayload.annotationsByPage || {})
      .flatMap((pageData) => (Array.isArray(pageData?.objects) ? pageData.objects : [])),
    'print',
  );

  // KAL-91 — mirror of the export path's edited-replacement native
  // suppression: an imported object only reaches the printable payload when
  // it IS an edited replacement (unedited imported copies never pass the
  // payload filter), so its stale native original must not also print.
  // Removal is gated on the flatten actually succeeding for EVERY member of
  // the replacement (composite groups count all members) — never leave the
  // print showing neither version. Same request shape + resolver
  // (applyNativePdfAnnotationRemovalPlan) as savePDFWithAnnotationsPdfLib.
  const editedImportTrackers = new Map();
  const trackEditedImportDraw = (pageNumber, obj, drawnCount) => {
    if (!isPdfImportedObject(obj)) return;
    // An untouched page link stays live in a Flattened file.
    if (flattenedExport && isImportedLinkUntouched(obj)) return;
    const compositeId = getPdfAppearanceCompositeId(obj);
    const key = compositeId
      ? `${pageNumber}:composite:${compositeId}`
      : `${pageNumber}:annot:${obj?.pdfAnnotationId}`;
    let tracker = editedImportTrackers.get(key);
    if (!tracker) {
      const pdfAnnotationType = obj?.pdfAnnotationType || obj?.data?.pdfAnnotationType;
      tracker = {
        expected: 0,
        drawn: 0,
        request: {
          kind: 'edited',
          pageNumber,
          pdfAnnotationId: obj?.pdfAnnotationId,
          pdfAnnotationType,
          pdfNativeAnnotationIdentity:
            obj?.data?.pdfNativeAnnotationIdentity
            || obj?.pdfNativeAnnotationIdentity
            || null,
          allowUniqueSubtypeFallback:
            normalizePdfAnnotationSubtype(pdfAnnotationType) === 'highlight',
        },
      };
      editedImportTrackers.set(key, tracker);
    }
    tracker.expected += 1;
    if (drawnCount > 0) tracker.drawn += 1;
  };

  // w52 (2026-09-28): one stacking order per page. The printable payload
  // carries callouts in their own list; the screen's page (the caller's
  // screenAnnotationsByPage) says where each sits among the other marks, so
  // each callout is drawn in that slot — print stacks like the screen.
  // Callouts with no slot are drawn after the page's marks, as before.
  const drawnPrintCallouts = new Set();
  const printCallouts = Array.isArray(printablePayload.callouts) ? printablePayload.callouts : [];
  // insidePageTransform: called from inside the page loop's own
  // withPrintPageTransform — draw directly (nesting would apply it twice).
  const drawPrintCallout = (callout, { insidePageTransform = false } = {}) => {
    if (drawnPrintCallouts.has(callout)) return;
    drawnPrintCallouts.add(callout);
    const pageNumber = Number(callout?.pageNumber || 1);
    const pageIndex = pageNumber - 1;
    if (pageIndex < 0 || pageIndex >= pdfDoc.getPageCount()) return;
    const page = pdfDoc.getPage(pageIndex);
    const fallbackSize = page.getSize();
    const pageSize = pageSizes[String(pageNumber)] || pageSizes[pageNumber] || fallbackSize;
    const pageHeight = Number(pageSize?.height) || fallbackSize.height;
    const calloutObj = calloutToExportObject(callout, pageSize);
    if (!calloutObj) return;
    const draw = () => {
      const drawnCount = drawFlattenedSafely('callout', calloutObj, () => (
        drawFlattenedCallout(page, calloutObj, pageHeight, fonts)
      ));
      flattenedPrintAnnotationsAdded += drawnCount;
      // The PDF's own copy of an imported callout must not print under it.
      trackEditedImportDraw(pageNumber, calloutObj, drawnCount);
    };
    if (insidePageTransform) draw();
    else withPrintPageTransform(page, pageHeight, draw);
  };
  // [ [rank, callout] ] per page, ranked by the screen's page order.
  const printCalloutSlots = (pageNumber, printableObjects) => {
    const screenObjects = screenAnnotationsByPage?.[pageNumber]?.objects
      || screenAnnotationsByPage?.[String(pageNumber)]?.objects;
    if (!Array.isArray(screenObjects) || screenObjects.length === 0) return null;
    const pageCallouts = printCallouts.filter((callout) => (
      Number(callout?.pageNumber || 1) === pageNumber && callout?.id != null
    ));
    if (pageCallouts.length === 0) return null;
    const rankOf = new Map();
    screenObjects.forEach((obj, rank) => {
      const key = obj?.data?.type === 'callout'
        ? (obj?.data?.id != null ? `callout:${String(obj.data.id)}` : null)
        : getObjectId(obj);
      if (key != null && !rankOf.has(String(key))) rankOf.set(String(key), rank);
    });
    const slots = [];
    for (const callout of pageCallouts) {
      const rank = rankOf.get(`callout:${String(callout.id)}`);
      if (rank != null) slots.push([rank, callout]);
    }
    if (slots.length === 0) return null;
    slots.sort((a, b) => a[0] - b[0]);
    let lastRank = -1;
    const objectRanks = printableObjects.map((obj) => {
      const id = getObjectId(obj);
      const rank = id != null ? rankOf.get(String(id)) : undefined;
      if (rank != null) lastRank = rank;
      return lastRank;
    });
    return { slots, objectRanks };
  };

  let lastYield = Date.now();
  for (const [pageKey, pageData] of Object.entries(printablePayload.annotationsByPage || {})) {
    // Let the app breathe between pages of a heavy drawing.
    if (Date.now() - lastYield > 50) {
      await new Promise((resolve) => { setTimeout(resolve, 0); });
      lastYield = Date.now();
    }
    const pageNumber = Number.parseInt(pageKey, 10);
    const pageIndex = pageNumber - 1;
    if (pageIndex < 0 || pageIndex >= pdfDoc.getPageCount()) continue;
    const page = pdfDoc.getPage(pageIndex);
    const fallbackSize = page.getSize();
    const pageSize = pageSizes[String(pageNumber)] || pageSizes[pageNumber] || fallbackSize;
    const pageHeight = Number(pageSize?.height) || fallbackSize.height;
    const uniformHighlightGroups = new Map();
    const pageObjects = Array.isArray(pageData?.objects) ? pageData.objects : [];
    const calloutPlan = printCalloutSlots(pageNumber, pageObjects);
    let nextSlot = 0;
    const drawCalloutsBelowRank = (rank) => {
      if (!calloutPlan) return;
      while (nextSlot < calloutPlan.slots.length && calloutPlan.slots[nextSlot][0] < rank) {
        drawPrintCallout(calloutPlan.slots[nextSlot][1], { insidePageTransform: true });
        nextSlot += 1;
      }
    };
    withPrintPageTransform(page, pageHeight, () => {
      pageObjects.forEach((obj, position) => {
        if (calloutPlan) drawCalloutsBelowRank(calloutPlan.objectRanks[position]);
        if (!importedObjectAllowsPrint(pdfDoc, pageIndex, obj, flattenedExport)) return;
        const isUniformHighlight = obj?.data?.type === 'text-markup'
          && obj?.data?.markupType === 'highlight'
          && obj?.data?.overlapMode === 'uniform';
        if (isUniformHighlight) {
          const key = `${String(obj.fill || obj.stroke || '#f4d35e').toLowerCase()}:${Number(obj.opacity ?? 1)}`;
          if (!uniformHighlightGroups.has(key)) uniformHighlightGroups.set(key, []);
          uniformHighlightGroups.get(key).push(obj);
          return;
        }
        const drawnCount = drawFlattenedSafely('object', obj, () => drawFlattenedObject(
          page, obj, pageHeight, fonts, { x: 0, y: 0 }, stampImages, pageSize, 'print',
        ));
        flattenedPrintAnnotationsAdded += drawnCount;
        trackEditedImportDraw(pageNumber, obj, drawnCount);
      });
      uniformHighlightGroups.forEach((objects) => {
        const printableObjects = objects.filter((obj) => importedObjectAllowsPrint(pdfDoc, pageIndex, obj, flattenedExport));
        const drawnCount = drawFlattenedSafely('uniform-highlight', printableObjects[0], () => (
          drawUniformHighlightMask(page, printableObjects, pageHeight)
        ));
        flattenedPrintAnnotationsAdded += drawnCount;
        printableObjects.forEach((obj) => trackEditedImportDraw(pageNumber, obj, drawnCount));
      });
      // w52: callouts after the uniform highlight masks — the screen draws
      // those masks beneath every mark.
      drawCalloutsBelowRank(Number.POSITIVE_INFINITY);
    });
  }

  printCallouts.forEach((callout) => drawPrintCallout(callout));

  Object.values(printablePayload.surveyMarkers || {}).forEach((marker) => {
    const pageNumber = Number(marker?.pageNumber || marker?.page || 1);
    const pageIndex = pageNumber - 1;
    if (pageIndex < 0 || pageIndex >= pdfDoc.getPageCount()) return;
    // A saved Survey Marker keeps its geometry under `bounds`; only fixtures
    // ever carried top-level x/y/width/height. Reading those directly printed
    // every real marker as a zero-size box at the page origin.
    const markerBounds = normalizeSurveyMarkerBounds(marker);
    if (!markerBounds) return;
    const markerNeedsEntity = marker?.needsEntity ?? (marker?.entityId == null && marker?.entityColor == null);
    const page = pdfDoc.getPage(pageIndex);
    const fallbackSize = page.getSize();
    const pageSize = pageSizes[String(pageNumber)] || pageSizes[pageNumber] || fallbackSize;
    const pageHeight = Number(pageSize?.height) || fallbackSize.height;
    withPrintPageTransform(page, pageHeight, () => {
      flattenedPrintAnnotationsAdded += drawFlattenedSafely('survey-marker', marker, () => drawFlattenedObject(page, {
      type: 'rect',
      left: markerBounds.left,
      top: markerBounds.top,
      width: markerBounds.width,
      height: markerBounds.height,
      // Same paint rule as the screen mirror: no entity yet → dashed blue
      // outline; entity assigned → its colour.
      fill: markerNeedsEntity ? 'transparent' : (marker?.color || marker?.entityColor || 'rgba(255,235,59,0.25)'),
      stroke: markerNeedsEntity ? '#4A90E2' : 'transparent',
      strokeWidth: markerNeedsEntity ? 2 : 0,
      strokeDashArray: markerNeedsEntity ? [5, 5] : undefined,
      opacity: 1,
      angle: Number(marker?.angle) || 0,
      globalCompositeOperation: 'multiply',
      }, pageHeight, fonts));
    });
  });

  const editedImportDiagnostics = {
    editedImportedNativeCopiesRemoved: 0,
    editedImportedNativeCopiesRemoveMisses: 0,
    deletedImportedNativeCopiesRemoved: 0,
    deletedImportedNativeCopiesRemoveMisses: 0,
  };
  const deletedNativeRequests = (Array.isArray(options?.deletedPdfAnnotations)
    ? options.deletedPdfAnnotations
    : [])
    .filter((entry) => entry?.pdfAnnotationId)
    .map((entry) => ({
      kind: 'deleted',
      pageNumber: Number(entry.pageNumber),
      pdfAnnotationId: entry.pdfAnnotationId,
      pdfAnnotationType: entry.pdfAnnotationType,
      pdfNativeAnnotationIdentity:
        entry.pdfNativeAnnotationIdentity
        || entry.data?.pdfNativeAnnotationIdentity
        || null,
    }));
  applyNativePdfAnnotationRemovalPlan({
    pdfDoc,
    requests: [
      ...deletedNativeRequests,
      ...[...editedImportTrackers.values()]
        .filter((tracker) => tracker.drawn > 0 && tracker.drawn === tracker.expected)
        .map((tracker) => tracker.request),
    ],
    annotationsByPage: screenAnnotationsByPage,
    exportDiagnostics: editedImportDiagnostics,
  });

  const nativeScreenParityDiagnostics = stripNativeAnnotationsNotOnScreen(
    pdfDoc,
    screenAnnotationsByPage,
    { flattenedExport },
  );
  // Every widget is on the page now, so there is no form left to fill in.
  pdfDoc.catalog.delete(PDFName.of('AcroForm'));
  if (flattenedExport) addFlattenedLinks(pdfDoc, printablePayload.annotationsByPage, pageSizes);

  const regularAnnotationsIncluded =
    (Number(printablePayload.diagnostics?.included?.fabric) || 0)
    + (Number(printablePayload.diagnostics?.included?.callouts) || 0)
    + (Number(printablePayload.diagnostics?.included?.surveyMarkers) || 0);
  const scopedAnnotationsExcluded = Object.values(printableDiagnostics?.excludedByScope || {})
    .reduce((sum, count) => sum + (Number(count) || 0), 0);
  // See the export path: appearances are already regenerated by the writer.
  sanitizeUnappliedRedactionsForExport(pdfDoc);
  await reflectPdfPagePresentations(pdfDoc, options?.pageTransformations || source.presentations || {});
  dropUnreachableObjects(pdfDoc);
  const pdfBytes = await pdfDoc.save({ updateFieldAppearances: false, useObjectStreams: !Object.values(options?.pageTransformations || source.presentations || {}).some(state => state?.mirrorH || state?.mirrorV) });
  console.log('[PDFPrintFlatten] pdf bytes generated ' + JSON.stringify({
    actionType,
    documentId,
    pdfBytesGenerated: true,
    byteLength: pdfBytes?.length || pdfBytes?.byteLength || 0,
    flattenedPrintAnnotationsAdded,
    pdfFormFieldValuesConsidered: formFieldDiagnostics.formFieldValuesConsidered,
    pdfFormFieldValuesWritten: formFieldDiagnostics.formFieldValuesWritten,
    pdfFormFieldValuesSkipped: formFieldDiagnostics.formFieldValuesSkipped,
    pdfFormFieldSkipReasons: formFieldDiagnostics.formFieldSkipReasons,
    pdfFormWidgetsFlattened: flattenedFormDiagnostics.widgetsFlattened,
    pdfFormCheckboxesFlattened: flattenedFormDiagnostics.checkboxesFlattened,
    pdfFormTextFieldsFlattened: flattenedFormDiagnostics.textFieldsFlattened,
    regularAnnotationsIncluded,
    scopedAnnotationsExcluded,
    editedImportedNativeCopiesRemoved: editedImportDiagnostics.editedImportedNativeCopiesRemoved,
    editedImportedNativeCopiesRemoveMisses: editedImportDiagnostics.editedImportedNativeCopiesRemoveMisses,
    deletedImportedNativeCopiesRemoved: editedImportDiagnostics.deletedImportedNativeCopiesRemoved,
    deletedImportedNativeCopiesRemoveMisses: editedImportDiagnostics.deletedImportedNativeCopiesRemoveMisses,
    nativeAnnotationsKeptForScreenParity: nativeScreenParityDiagnostics.kept,
    nativeAnnotationsRemovedForScreenParity: nativeScreenParityDiagnostics.removed,
    nativeAnnotationsRemovedByFlags: nativeScreenParityDiagnostics.removedByFlags,
    // Annotations the flattener could not draw. Non-empty means the print is
    // missing those shapes and ONLY those shapes — everything else printed.
    flattenPrintSkipped: flattenPrintSkips.length,
    flattenPrintSkips,
    printableDiagnostics,
  }));
  return pdfBytes;
};

/**
 * Save PDF with embedded annotations using pdf-lib
 */
export const savePDFWithAnnotationsPdfLib = async (pdfFile, annotationsByPage, pageSizes, pdfFilePath = null, options = {}) => {
  try {
    const actionType = options?.actionType || (options?.returnBytes ? 'pdf-export' : 'legacy-pdf-save');
    const documentId = options?.documentId || null;
    const allowOriginalOverwrite = options?.allowOriginalOverwrite === true;
    let countersExported = 0;
    let counterMetadataFailures = 0;

    // Load PDF
    const source = await normalizePresentationPdf(await pdfFile.arrayBuffer());
    const pdfDoc = sizeEveryPage(await PDFDocument.load(source.bytes));
    dropSurveyCopies(pdfDoc, options?.documentMarks);

    let totalAnnotations = 0;
    const exportPlan = buildPdfExportAnnotationPlan({
      annotationsByPage,
      callouts: options?.callouts || [],
      surveyMarkers: options?.surveyMarkers || {},
      pageSizes,
      spaces: options?.spaces || [],
      activeModuleId: options?.activeModuleId ?? null,
    });
    const exportDiagnostics = exportPlan.diagnostics;
    const appLayerState = buildPdfAppLayerStateMetadata({
      documentId,
      exportId: options?.exportId || `${documentId || 'local'}-${Date.now()}`,
      annotationsByPage,
      callouts: options?.callouts || [],
      surveyMarkers: options?.surveyMarkers || {},
      spaces: options?.spaces || [],
    });
    const appLayerStateEmbedded = applyAppLayerStateMetadataToPdf(pdfDoc, appLayerState);
    // One /M for every mark this export writes (pdfOutsideEdits.js). A
    // caller that pins the moment (the review package) gets the same bytes.
    const exportModifiedDate = pdfDateString(options?.now instanceof Date ? options.now : new Date());
    const exportedMarkEntriesByItem = new Map();

    // The /AP for a text box - and, since 2026-09-10, for a callout's text
    // part - is drawn by the print flattener, which needs real embedded fonts.
    // Embed the same set the flatten path uses, and only when the export
    // actually carries text (font embedding costs bytes in every exported file
    // otherwise). Callouts count now: their exported parts carry the print's
    // own drawing, glyphs included.
    const exportHasTextAnnotation = (exportPlan.items || []).some((item) => (
      item?.type === 'callout'
      || ['textbox', 'text', 'i-text'].includes(String(item?.object?.type || '').toLowerCase())
      // A dimension line's /AP draws its reading inline (Nightly 'measure-plus').
      || isDimensionMeasure(item?.object)
      // So does any measurement's reading pill (Nightly 'measure-plus').
      || Boolean(measurePrintReadings(item?.object))
    ));
    const flattenFonts = exportHasTextAnnotation
      ? await embedFlattenFonts(pdfDoc, collectDrawnTextSamples(exportPlan.items || []))
      : null;
    // w52: the PNGs edited imported stamps are drawn from (same embed as print).
    const stampImages = await embedStampProxyImages(
      pdfDoc,
      (exportPlan.items || []).map((item) => item?.object),
      'export',
    );

    const deletedPdfAnnotations = [
      ...new Map(
        (Array.isArray(options?.deletedPdfAnnotations)
          ? options.deletedPdfAnnotations
          : [])
          .filter((entry) => entry?.pdfAnnotationId)
          .map((entry) => [
            `${Number(entry.pageNumber)}:${String(entry.pdfAnnotationId)}`,
            entry,
          ]),
      ).values(),
    ];
    // Native replacements are committed in three phases below:
    //   1. create every replacement ref without attaching it,
    //   2. remove tombstoned originals plus originals whose replacement
    //      creation succeeded, resolving against the ORIGINAL /Annots arrays,
    //   3. attach the successfully-created replacement refs.
    // This preserves a native original when its writer returns null/throws,
    // while still avoiding source-index drift and duplicate-/NM ambiguity.
    const nativeDeletionRemovalRequests = deletedPdfAnnotations.map((entry) => ({
      kind: 'deleted',
      pageNumber: Number(entry.pageNumber),
      pdfAnnotationId: entry.pdfAnnotationId,
      pdfAnnotationType: entry.pdfAnnotationType,
      pdfNativeAnnotationIdentity:
        entry.pdfNativeAnnotationIdentity
        || entry.data?.pdfNativeAnnotationIdentity
        || null,
    }));
    const successfulEditedNativeRemovalRequests = [];
    const pendingAnnotationRefs = [];
    const uniformHighlightExportGroups = new Map();
    const editedCompositeExpectedItemCounts = new Map();
    const successfulEditedCompositeItemCounts = new Map();
    const editedCompositeRemovalRequests = new Map();
    const compositeExportKeyForItem = (item) => (
      item?.editedImportedReplacement && item?.appearanceCompositeId
        ? `${Number(item.pageNumber)}:${String(item.appearanceCompositeId)}`
        : null
    );
    exportPlan.items.forEach((item) => {
      const compositeExportKey = compositeExportKeyForItem(item);
      if (!compositeExportKey) return;
      editedCompositeExpectedItemCounts.set(
        compositeExportKey,
        (editedCompositeExpectedItemCounts.get(compositeExportKey) || 0) + 1,
      );
    });

    exportPlan.items.forEach((item) => {
      const pageNumStr = String(item.pageNumber);
      const pageNumber = Number.parseInt(pageNumStr, 10) - 1; // Convert to 0-indexed
      const pageSize = pageSizes[pageNumStr] || pageSizes[item.pageNumber];
      const obj = item.object;

      const isUniformHighlight = obj?.data?.type === 'text-markup'
        && obj?.data?.markupType === 'highlight'
        && obj?.data?.overlapMode === 'uniform';
      if (isUniformHighlight) {
        const key = [
          item.pageNumber,
          String(obj.fill || obj.stroke || '#f4d35e').toLowerCase(),
          Number(obj.opacity ?? 1),
        ].join(':');
        if (!uniformHighlightExportGroups.has(key)) uniformHighlightExportGroups.set(key, []);
        uniformHighlightExportGroups.get(key).push(item);
        return;
      }

      if (!pageSize) {
        recordSkip(exportDiagnostics, item, 'missing-page-size-at-write');
        return;
      }

      if (pageNumber < 0 || pageNumber >= pdfDoc.getPageCount()) {
        recordSkip(exportDiagnostics, item, 'missing-pdf-page');
        return;
      }

      const page = pdfDoc.getPage(pageNumber);
      const pageHeight = pageSize.height;

      // Get or create Annots array
      let annots = page.node.lookup(PDFName.of('Annots'));
      if (!annots) {
        annots = pdfDoc.context.obj([]);
        page.node.set(PDFName.of('Annots'), annots);
      }

      let annotRef = null;
      let annotRefs = null;
      let writesPageFrameDirectly = false;
      const objType = obj?.type?.toLowerCase?.() || item.fabricType || 'unknown';
      if (objType === 'line') {
        const lineValues = [obj?.x1, obj?.y1, obj?.x2, obj?.y2].map(Number);
        if (
          !lineValues.every(Number.isFinite)
          || Math.hypot(lineValues[2] - lineValues[0], lineValues[3] - lineValues[1]) <= 0.01
        ) {
          recordSkip(exportDiagnostics, item, 'invalid-or-degenerate-geometry');
          return;
        }
      }
      const isCounter = obj?.data?.type === 'counter';
      const appAnnotationMetadataJson = (!isCounter && item.type !== 'callout')
        ? serializePdfAppAnnotationMetadata(obj, item)
        : null;
      const appAnnotationOptions = {
        ...(appAnnotationMetadataJson
          ? {
              appAnnotationMetadataJson,
              appAnnotationMetadata: JSON.parse(appAnnotationMetadataJson),
              name: item.id || getObjectId(obj),
            }
          : {}),
        // Fonts for the plain-shape /AP of a text box (null when this export
        // carries no text annotation).
        ...(flattenFonts ? { flattenFonts } : {}),
      };

      // UX 2026-07-17 (subtype-preserving export for edited imports): when an
      // EDITED imported copy carries a native subtype whose in-app proxy is a
      // generic fabric shape (Highlight/Text/Caret), re-emit that subtype so
      // the re-exported file keeps the annotation's real identity. All other
      // objects fall through to the fabric-type switch below.
      // Nightly 'note-tool': a sticky note made in Survey is a /Text note
      // with its words in /Contents, like an imported one.
      const editedImportSubtypeWriter = item.editedImportedReplacement
        ? EDITED_IMPORT_SUBTYPE_WRITERS[obj?.pdfAnnotationType || obj?.data?.pdfAnnotationType]
        : (obj?.data?.type === 'note' && obj?.data?.surveyNote === true ? createImportedTextNoteAnnotation : null);

      if (editedImportSubtypeWriter) {
        annotRef = editedImportSubtypeWriter(pdfDoc, page, obj, pageHeight, appAnnotationOptions);
      } else switch (objType) {
        case 'group': {
          const markupWriters = {
            highlight: adaptHighlight,
            underline: adaptUnderline,
            squiggly: adaptSquiggly,
            strikeout: adaptStrikeOut,
            link: adaptLink,
            redact: adaptRedact,
          };
          const markupType = String(obj?.data?.markupType || obj?.exportType || '').toLowerCase();
          const writer = obj?.data?.type === 'text-markup' ? markupWriters[markupType] : null;
          if (writer) {
            annotRef = writer(obj, { pdfDoc, page, pageHeight, actionType });
            writesPageFrameDirectly = true;
            // The mark's own appearance, so a viewer paints what the print
            // paints instead of improvising from /QuadPoints - or, in Quick
            // Look's case, painting nothing at all (2026-09-10).
            if (annotRef) {
              applyTextMarkupAppearanceToRef(pdfDoc, page, annotRef, obj, pageHeight, markupType);
              if (markupType !== 'redact') applyAppAnnotationMetadataToRef(pdfDoc, annotRef, appAnnotationOptions);
            }
          }
          break;
        }
        case 'path':
          annotRef = createInkAnnotation(pdfDoc, page, obj, pageHeight, appAnnotationOptions);
          break;
        case 'rect':
          // isSurveyMarkerType accepts both 'survey-marker' (new) and 'highlight' (legacy)
          if (isLinkMark(obj)) {
            // Nightly 'link-tool': a real /Link (URI, or GoTo a page / area).
            annotRef = adaptLinkBox(obj, {
              pdfDoc,
              page,
              pageHeight,
              author: obj?.data?.authorName || null,
              destinationFor: (targetPageNumber, box) => linkDestinationFor(pdfDoc, pageSizes, targetPageNumber, box),
            });
            applyAppAnnotationMetadataToRef(pdfDoc, annotRef, appAnnotationOptions);
          } else if (isSurveyMarkerType(item.type)) {
            annotRef = createHighlightAnnotation(pdfDoc, page, obj, pageHeight, appAnnotationOptions);
          } else {
            annotRef = createSquareAnnotation(pdfDoc, page, obj, pageHeight, appAnnotationOptions);
          }
          break;
        case 'circle':
          if (isCounter) {
            const counterMetadataJson = serializePdfCounterMetadata(obj, Number.parseInt(pageNumStr, 10));
            if (counterMetadataJson) {
              countersExported++;
              annotRef = createCircleAnnotation(pdfDoc, page, obj, pageHeight, {
                counterMetadataJson,
                counterMetadata: JSON.parse(counterMetadataJson),
              });
            } else {
              counterMetadataFailures++;
              annotRef = createCircleAnnotation(pdfDoc, page, obj, pageHeight);
            }
          } else {
            annotRef = createCircleAnnotation(pdfDoc, page, obj, pageHeight, appAnnotationOptions);
          }
          break;
        case 'ellipse':
          // Imported rotated ellipse — /Circle with the tilt baked into the
          // /AP matrix (see createEllipseAnnotation). Was silently dropped
          // ('unsupported-type') before 2026-07-17.
          annotRef = createEllipseAnnotation(pdfDoc, page, obj, pageHeight, appAnnotationOptions);
          break;
        case 'polygon':
          annotRef = createPolygonAnnotation(pdfDoc, page, obj, pageHeight, appAnnotationOptions);
          break;
        case 'polyline':
          annotRef = createPolyLineAnnotation(pdfDoc, page, obj, pageHeight, appAnnotationOptions);
          break;
        case 'line':
          annotRef = createLineAnnotation(pdfDoc, page, obj, pageHeight, appAnnotationOptions);
          break;
        case 'textbox':
        case 'text':
        case 'i-text':
          annotRef = createFreeTextAnnotation(pdfDoc, page, obj, pageHeight, appAnnotationOptions);
          break;
        case 'image':
          if (isPdfStampProxy(obj)) {
            annotRef = createStampAnnotation(pdfDoc, page, obj, pageHeight, { ...appAnnotationOptions, stampImages });
          }
          break;
        case 'callout':
          annotRefs = createCalloutAnnotations(pdfDoc, page, obj, pageHeight, {
            fonts: flattenFonts,
          });
          break;
        default:
          break;
      }

      const createdRefs = Array.isArray(annotRefs) ? annotRefs : (annotRef ? [annotRef] : []);
      // Every writer above authors the virtual viewport frame (see
      // getAnnotationPageFrameMatrix); the text-markup adapters are the one
      // family already in user space, so they must not be moved twice.
      if (!writesPageFrameDirectly) {
        const pageFrameMatrix = getAnnotationPageFrameMatrix(page, pageHeight);
        if (pageFrameMatrix) {
          const remappedStreams = new Set();
          createdRefs.forEach((ref) => remapAnnotationRefToPageFrame(pdfDoc, ref, pageFrameMatrix, remappedStreams));
        }
      }
      const refsToPush = createdRefs.filter((ref) => exportAnnotationRefHasValidGeometry(pdfDoc, page, ref));
      if (refsToPush.length !== createdRefs.length) {
        recordSkip(exportDiagnostics, item, 'invalid-or-outside-page-geometry');
      }
      // Without the Print flag Acrobat and browsers show the mark but leave it
      // off the paper.
      refsToPush.forEach((ref) => {
        const dict = pdfDoc.context.lookup(ref);
        if (dict instanceof PDFDict && dict.get(PDFName.of('F')) === undefined) dict.set(PDFName.of('F'), PDFNumber.of(4));
      });
      const created = markCreatedDate(obj.originalCallout || obj);
      // An exported PDF takes one /M for all its marks, so edits made in
      // another app stand out when it comes back (pdfOutsideEdits.js). An
      // XFDF file never comes back that way: it says when each was made.
      const modified = (actionType === 'xfdf-export' && created) || exportModifiedDate;
      if (objType !== 'callout') refsToPush.forEach((ref) => describePlainPaint(pdfDoc, ref, obj));
      if (appAnnotationMetadataJson && refsToPush.length > 0) {
        const snap = markSnapshotHash(obj);
        const stampOptions = {
          modified,
          created,
          author: markAuthorName(obj, options?.authorNameFor?.(obj) || options?.authorName || null),
          snap,
          replaced: item.editedImportedReplacement ? outsideWordsOf(pdfDoc, item.pageNumber, obj) : null,
        };
        const stamped = refsToPush
          .map((ref) => stampExportedAppAnnotation(pdfDoc, ref, stampOptions))
          .some(Boolean);
        const entry = stamped
          ? exportedMarkEntry(appAnnotationOptions.appAnnotationMetadata?.id, item.pageNumber, snap)
          : null;
        if (entry) exportedMarkEntriesByItem.set(item, entry);
      }
      if (objType === 'callout' && refsToPush.length > 0) {
        const callout = obj.originalCallout || obj;
        const snap = calloutSnapshotHash(callout);
        const stamped = refsToPush.map((ref) => stampExportedCalloutPart(pdfDoc, ref, { modified, snap })).some(Boolean);
        const entry = stamped ? exportedMarkEntry(callout.id || callout.annotationId, item.pageNumber, snap) : null;
        if (entry) exportedMarkEntriesByItem.set(item, entry);
      }
      if (objType === 'circle' && isCounter && refsToPush.length > 0) {
        const snap = counterSnapshotHash(obj);
        const stamped = refsToPush.map((ref) => stampExportedCounter(pdfDoc, ref, { modified, snap })).some(Boolean);
        const entry = stamped ? exportedMarkEntry(obj.id || obj.data?.id, item.pageNumber, snap) : null;
        if (entry) exportedMarkEntriesByItem.set(item, entry);
      }
      if (!appAnnotationMetadataJson || objType === 'callout' || writesPageFrameDirectly) {
        // Counters, callout parts and text markups are not stamped above.
        const subject = markSubjectOf(obj.originalCallout || obj)
          || markKindTitle(objType === 'callout' ? 'callout' : markKindOf(obj));
        refsToPush.forEach((ref) => stampPlainExportedAnnotation(pdfDoc, ref, { subject, modified, created }));
      }
      if (refsToPush.length > 0) {
        // Counters and callout parts are not stamped above (their dicts hold
        // their own metadata); they still carry their maker as the PDF's
        // Author (/T) when the caller knows it.
        const author = markAuthorName(obj, options?.authorNameFor?.(obj) || null);
        if (author) {
          refsToPush.forEach((ref) => {
            const dict = pdfDoc.context.lookup(ref);
            if (dict instanceof PDFDict && dict.get(PDFName.of('T')) === undefined) dict.set(PDFName.of('T'), pdfTextString(author));
          });
        }
      }
      if (refsToPush.length > 0) {
        const compositeExportKey = compositeExportKeyForItem(item);
        pendingAnnotationRefs.push({
          annots,
          refs: refsToPush,
          item,
          compositeExportKey,
        });
        if (item.editedImportedReplacement) {
          const removalRequest = {
            kind: 'edited',
            pageNumber: Number(item.pageNumber),
            pdfAnnotationId: obj?.pdfAnnotationId,
            pdfAnnotationType: obj?.pdfAnnotationType,
            pdfNativeAnnotationIdentity:
              obj?.data?.pdfNativeAnnotationIdentity
              || obj?.pdfNativeAnnotationIdentity
              || null,
          };
          if (compositeExportKey) {
            successfulEditedCompositeItemCounts.set(
              compositeExportKey,
              (successfulEditedCompositeItemCounts.get(compositeExportKey) || 0) + 1,
            );
            if (!editedCompositeRemovalRequests.has(compositeExportKey)) {
              editedCompositeRemovalRequests.set(compositeExportKey, removalRequest);
            }
          } else {
            successfulEditedNativeRemovalRequests.push(removalRequest);
          }
        }
        totalAnnotations += refsToPush.length;
        exportDiagnostics.pdfAnnotationsAdded += refsToPush.length;
      } else if (createdRefs.length === 0) {
        recordSkip(exportDiagnostics, item, 'pdf-annotation-create-failed');
      }
    });

    uniformHighlightExportGroups.forEach((items) => {
      const pageNumber = Number(items[0]?.pageNumber);
      const pageIndex = pageNumber - 1;
      const pageSize = pageSizes[String(pageNumber)] || pageSizes[pageNumber];
      if (!pageSize || pageIndex < 0 || pageIndex >= pdfDoc.getPageCount()) return;
      const maskPage = pdfDoc.getPage(pageIndex);
      const drawnCount = withPrintPageTransform(maskPage, pageSize.height, () => drawUniformHighlightMask(
        maskPage,
        items.map((item) => item.object),
        pageSize.height,
      ));
      if (drawnCount > 0) {
        exportDiagnostics.uniformHighlightMasksFlattened = (
          exportDiagnostics.uniformHighlightMasksFlattened || 0
        ) + drawnCount;
      } else {
        items.forEach((item) => recordSkip(exportDiagnostics, item, 'uniform-highlight-flatten-failed'));
      }
    });

    const completeEditedCompositeKeys = new Set();
    editedCompositeExpectedItemCounts.forEach((expectedCount, compositeExportKey) => {
      if (successfulEditedCompositeItemCounts.get(compositeExportKey) !== expectedCount) return;
      completeEditedCompositeKeys.add(compositeExportKey);
      const removalRequest = editedCompositeRemovalRequests.get(compositeExportKey);
      if (removalRequest) successfulEditedNativeRemovalRequests.push(removalRequest);
    });

    applyNativePdfAnnotationRemovalPlan({
      pdfDoc,
      requests: [
        ...nativeDeletionRemovalRequests,
        ...successfulEditedNativeRemovalRequests,
      ],
      annotationsByPage,
      exportDiagnostics,
    });
    const attachedAnnotationEntries = [];
    pendingAnnotationRefs.forEach(({
      annots,
      refs,
      item,
      compositeExportKey,
    }) => {
      if (
        compositeExportKey
        && !completeEditedCompositeKeys.has(compositeExportKey)
      ) {
        totalAnnotations -= refs.length;
        exportDiagnostics.pdfAnnotationsAdded -= refs.length;
        recordSkip(exportDiagnostics, item, 'pdf-appearance-composite-incomplete');
        return;
      }
      refs.forEach((ref) => annots.push(ref));
      attachedAnnotationEntries.push({ item, refs });
    });
    reorderManagedAnnotationsToAppDrawOrder(
      pdfDoc,
      annotationsByPage,
      attachedAnnotationEntries,
    );
    // The marks this file really carries, so a later import can tell a mark
    // another app deleted from one this export never wrote.
    if (appLayerStateEmbedded && appLayerState) {
      const exportedMarks = attachedAnnotationEntries
        .map(({ item }) => exportedMarkEntriesByItem.get(item))
        .filter(Boolean);
      if (exportedMarks.length > 0) {
        applyAppLayerStateMetadataToPdf(pdfDoc, { ...appLayerState, exportedMarks });
      }
    }

    // KAL-441: carry the values the user typed into the PDF's own form fields
    // into the exported document. Without this the export silently returned a
    // blank form. Fields stay editable and the value is baked into each
    // field's appearance stream (see pdfFormFieldExport for the reasoning).
    const formAnswers = collectFormFieldValues(annotationsByPage);
    const formFieldDiagnostics = applyFormFieldValuesToPdfDoc(
      pdfDoc,
      formAnswers,
      { fallbacks: await fontsForAnswers(pdfDoc, formAnswers) },
    );

    // Project ZIPs cannot show the per-document review UI. Omit a file
    // if a failed replacement could expose an old comment or lose edits.
    if (options?.requireCompleteAnnotations) {
      const expectedSkips = new Set([
        'form-field-value-written-to-acroform', 'imported-pdf-native-preserved',
        'legacy-survey-marker-rendered-from-marker-state', 'survey-marker-export-excluded',
        'scoped-annotation-export-excluded',
      ]);
      if (exportDiagnostics.deletedImportedNativeCopiesRemoveMisses
        || exportDiagnostics.editedImportedNativeCopiesRemoveMisses
        || formFieldDiagnostics.formFieldValuesSkipped
        || Object.keys(exportDiagnostics.skippedByReason).some(reason => !expectedSkips.has(reason))) {
        throw new Error('Could not apply every saved change to the PDF.');
      }
    }

    // Save the PDF. updateFieldAppearances is off because the form writer above
    // already regenerated appearances inside its own try/catch — letting save()
    // redo it would let one awkward field throw the whole export away.
    const redactionsSanitized = actionType === 'pdf-apply-redactions-source' ? 0 : sanitizeUnappliedRedactionsForExport(pdfDoc);
    if (redactionsSanitized > 0) options?.onRedactionsSanitized?.(redactionsSanitized);
    await reflectPdfPagePresentations(pdfDoc, options?.pageTransformations || source.presentations || {});
    dropUnreachableObjects(pdfDoc);
    const pdfBytes = await pdfDoc.save({ updateFieldAppearances: false, useObjectStreams: !Object.values(options?.pageTransformations || source.presentations || {}).some(state => state?.mirrorH || state?.mirrorV) });
    pdfExportDebug('[PDFImportedEditExport] summary ' + JSON.stringify({
      actionType,
      documentId,
      importedNativeCopiesSkipped: exportDiagnostics.importedNativeCopiesSkipped,
      editedImportedCopiesExported: exportDiagnostics.editedImportedCopiesExported,
      editedImportedNativeCopiesRemoved: exportDiagnostics.editedImportedNativeCopiesRemoved,
      editedImportedNativeCopiesRemoveMisses: exportDiagnostics.editedImportedNativeCopiesRemoveMisses,
      deletedImportedNativeCopiesRemoved: exportDiagnostics.deletedImportedNativeCopiesRemoved,
      deletedImportedNativeCopiesRemoveMisses: exportDiagnostics.deletedImportedNativeCopiesRemoveMisses,
      reason: 'Unedited native copies remain unless their durable deletion tombstone removes them; edited copies replace their matching native annotation.'
    }));
    console.log('[PDFSaveExport] pdf bytes generated ' + JSON.stringify({
      actionType,
      documentId,
      pdfBytesGenerated: true,
      byteLength: pdfBytes?.length || pdfBytes?.byteLength || 0,
      exportContract: exportPlan.contract,
      exportDiagnostics: {
        ...exportDiagnostics,
        pdfAnnotationsAdded: totalAnnotations,
      },
      appObjectsSeen: exportDiagnostics.totalObjectsConsidered,
      pdfAnnotationsAdded: totalAnnotations,
      annotationCountsByType: exportDiagnostics.byType,
      annotationCountsByScope: exportDiagnostics.byScope,
      annotationCountsBySource: exportDiagnostics.bySource,
      annotationSkippedByReason: exportDiagnostics.skippedByReason,
      embeddedPdfNativeAnnotationHandling: exportPlan.contract.importedPdfNativeHandling,
      appLayerStateEmbedded,
      appLayerStateSummary: appLayerState ? {
        documentId: appLayerState.documentId,
        exportId: appLayerState.exportId,
        scopedAnnotationPages: Object.keys(appLayerState.layers?.scopedAnnotationsByPage || {}).length,
        scopedCallouts: Array.isArray(appLayerState.layers?.callouts) ? appLayerState.layers.callouts.length : 0,
        surveyMarkers: Object.keys(appLayerState.layers?.surveyMarkers || {}).length,
        spaces: Array.isArray(appLayerState.layers?.spaces) ? appLayerState.layers.spaces.length : 0,
      } : null,
      importedAppAnnotationsSkipped: exportDiagnostics.skippedByReason['imported-pdf-native-preserved'] || 0,
      editedImportedAppAnnotationsExported: exportDiagnostics.editedImportedCopiesExported,
      editedImportedNativeAnnotationsRemoved: exportDiagnostics.editedImportedNativeCopiesRemoved,
      editedImportedNativeAnnotationRemoveMisses: exportDiagnostics.editedImportedNativeCopiesRemoveMisses,
      deletedImportedNativeAnnotationsRemoved: exportDiagnostics.deletedImportedNativeCopiesRemoved,
      deletedImportedNativeAnnotationRemoveMisses: exportDiagnostics.deletedImportedNativeCopiesRemoveMisses,
      pdfFormFieldValuesConsidered: formFieldDiagnostics.formFieldValuesConsidered,
      pdfFormFieldValuesWritten: formFieldDiagnostics.formFieldValuesWritten,
      pdfFormFieldValuesSkipped: formFieldDiagnostics.formFieldValuesSkipped,
      pdfFormFieldSkipReasons: formFieldDiagnostics.formFieldSkipReasons,
      pdfFormFieldAppearancesUpdated: formFieldDiagnostics.formFieldAppearancesUpdated,
      pdfFormFieldAppearanceError: formFieldDiagnostics.formFieldAppearanceError,
      pdfFormFieldHandling: 'acroform-values-written-fields-stay-editable',
      countersExported,
      counterMetadataMarker: PDF_COUNTER_SUBJECT,
      counterMetadataKeys: [PDF_COUNTER_METADATA_KEY, 'Subj', 'NM', 'Contents'],
      counterMetadataFailures,
      localFilesystemWrite: false,
      outputPath: null
    }));

    // UX 2026-04-22: When callers want the raw bytes back (e.g. the
    // Export Annotated PDF menu item), skip the file-write / download
    // branches and return the Uint8Array directly.
    if (options?.returnBytes) {
      return pdfBytes;
    }

    // Check if we're in Electron and have the original file path
    if (window.electronAPI && pdfFilePath) {
      if (!allowOriginalOverwrite) {
        throw new Error('Refusing to overwrite the original PDF path without explicit allowOriginalOverwrite=true');
      }
      // Save to original file location using atomic write (crash-safe)
      if (window.electronAPI.writeFileAtomic) {
        await window.electronAPI.writeFileAtomic(pdfFilePath, pdfBytes);
      } else {
        // Fallback to regular write if atomic not available
        await window.electronAPI.writeFile(pdfFilePath, pdfBytes);
      }
      console.log('[PDFSaveExport] local filesystem write complete ' + JSON.stringify({
        actionType,
        documentId,
        localFilesystemWrite: true,
        outputPath: pdfFilePath,
        byteLength: pdfBytes?.length || pdfBytes?.byteLength || 0
      }));
    } else {
      // Fallback: Download the file (browser mode or no file path)
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pdfFile.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      console.log('[PDFSaveExport] browser download triggered ' + JSON.stringify({
        actionType,
        documentId,
        localFilesystemWrite: false,
        outputPath: pdfFile.name || null,
        byteLength: pdfBytes?.length || pdfBytes?.byteLength || 0
      }));
    }

    return true;
  } catch (error) {
    console.error('Error saving PDF with annotations:', error);
    throw error;
  }
};
