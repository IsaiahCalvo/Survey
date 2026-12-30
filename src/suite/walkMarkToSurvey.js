// A mark from a Walkthru walk's job file as Survey's own mark (KAL-1000).
//
// The job file says how the mark was painted (walkMarkup.js and Survey's own
// surveyMarkup.js: `style`, in points). Each kind is built by the same code that builds it when a person
// draws it here, so it picks, edits, prints and exports like any other mark.
// Red lines from Plot carry no `style` and keep their own, plainer way in
// (jobMarkupImport.js).
import {
  PEN_FABRIC_RESIDUE,
  buildBoundaryShapeCommitJSON,
  buildLineCommitJSON,
  buildPolyShapeCommitJSON,
  composeAnnotationColor,
} from '../utils/annotationCreationCommit.js';
import { TEXT_PADDING, buildNewTextCommitJSON } from '../utils/textEditCommit.js';
import { calloutToAnnotationObject } from '../utils/calloutAnnotationBridge.js';
import { createProductionPaperInk } from '../utils/productionPaperInk.js';
import { boundsOfCommands, polygonSetToCommands } from '../utils/paperAnnotationGeometry.js';
import { createTextMarkupAnnotation } from '../utils/pdfTextMarkup.js';
import { dashForLineStyle } from '../utils/lineStyleOptions.js';
import { LINE_ENDING_SET_DRAWBOARD } from '../utils/lineRenderHelpers.js';
import { buildLinkMark } from '../utils/linkTool.js';
import { insertedImageItem } from '../utils/insertedImage.js';
import { stickyNoteItem } from '../utils/stickyNote.js';
import { withMarkLock } from '../utils/markLock.js';
import { withMarkNote } from '../utils/markNote.js';
import { pageToPoint } from './walkthruHandoff.js';

const HEX = /^#[0-9a-f]{6}$/i;
const percent = (value, fallback = 1) => Math.round((Number.isFinite(value) ? value : fallback) * 100);
const hex = (value, fallback) => (HEX.test(value || '') ? value : fallback);
const FONT_NAMES = { Times: 'Times New Roman', Courier: 'Courier New' };

// A mark may run off the page (`bleed`, a bend); pageToPoint keeps a spot on it.
const onPage = (points, page) => {
  const [from, along, down] = [[0, 0], [1, 0], [0, 1]].map(([x, y]) => pageToPoint(x, y, page));
  if (!from) return [];
  return (Array.isArray(points) ? points : [])
    .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
    .map((p) => ({
      x: from[0] + p.x * (along[0] - from[0]) + p.y * (down[0] - from[0]),
      y: from[1] + p.x * (along[1] - from[1]) + p.y * (down[1] - from[1]),
    }));
};

/** Four corners (top left first, clockwise) as an upright box and its turn. */
function framed([topLeft, topRight, bottomRight, bottomLeft]) {
  const width = Math.hypot(topRight.x - topLeft.x, topRight.y - topLeft.y);
  const height = Math.hypot(bottomLeft.x - topLeft.x, bottomLeft.y - topLeft.y);
  const turn = (Math.atan2(topRight.y - topLeft.y, topRight.x - topLeft.x) * 180) / Math.PI;
  const angle = Math.round(((turn + 360) % 360) * 100) / 100;
  return {
    left: (topLeft.x + bottomRight.x - width) / 2,
    top: (topLeft.y + bottomRight.y - height) / 2,
    width, height, angle: angle === 360 ? 0 : angle,
  };
}

/** An outline of any shape turned back upright: its box, and the turn. */
function uprightBox(points, rotationDeg = 0) {
  const closed = points.length > 2 && Math.hypot(points[0].x - points.at(-1).x, points[0].y - points.at(-1).y) < 0.01;
  const ring = closed ? points.slice(0, -1) : points;
  const cx = ring.reduce((sum, p) => sum + p.x, 0) / ring.length;
  const cy = ring.reduce((sum, p) => sum + p.y, 0) / ring.length;
  const turn = (-rotationDeg * Math.PI) / 180;
  const flat = ring.map(({ x, y }) => ({
    x: cx + (x - cx) * Math.cos(turn) - (y - cy) * Math.sin(turn),
    y: cy + (x - cx) * Math.sin(turn) + (y - cy) * Math.cos(turn),
  }));
  const xs = flat.map((p) => p.x);
  const ys = flat.map((p) => p.y);
  return { start: { x: Math.min(...xs), y: Math.min(...ys) }, end: { x: Math.max(...xs), y: Math.max(...ys) } };
}

const paint = (mark, id) => {
  const { style } = mark;
  return {
    id,
    strokeColor: hex(mark.color, '#ff0000'),
    strokeOpacity: percent(style.opacity),
    strokeWidth: Number.isFinite(style.width) ? style.width : 1,
    fillColor: hex(style.fill, 'transparent'),
    fillOpacity: style.fill ? percent(style.fillOpacity) : 0,
    lineBorderStyle: style.cloud ? 'cloud' : style.dash || 'solid',
    cloudIntensity: style.cloud,
  };
};

const withData = (object, data) => ({ ...object, data: { ...(object.data || {}), ...data } });

function boundaryMark(mark, points, look, tool) {
  const { start, end } = uprightBox(points, mark.rotationDeg);
  // The saved outline is the middle of the line, so it is built with no width.
  const object = buildBoundaryShapeCommitJSON({ ...look, tool, start, end, strokeWidth: 0, minimumSize: 0 });
  return object && { ...object, strokeWidth: look.strokeWidth, angle: mark.rotationDeg || 0 };
}

// A Survey mark from before the endings were a choice draws smaller heads.
const headSizes = ({ style }) => (style.headSize === 'classic' ? {} : { lineEndingSet: LINE_ENDING_SET_DRAWBOARD });

function polyMark(mark, points, look, tool) {
  const closed = tool === 'polygon' && points.length > 3
    && Math.hypot(points[0].x - points.at(-1).x, points[0].y - points.at(-1).y) < 0.01;
  const object = buildPolyShapeCommitJSON({ ...look, tool, points: closed ? points.slice(0, -1) : points });
  if (!object || tool !== 'polyline') return object;
  const { startHead, endHead, splineStep } = mark.style;
  return withData(object, {
    ...(startHead || endHead ? { startArrowheadStyle: startHead || 'none', arrowheadStyle: endHead || 'none', ...headSizes(mark) } : {}),
    ...(splineStep ? { spline: { step: splineStep } } : {}),
  });
}

function lineMark(mark, points, look, page) {
  const [start, end] = points;
  if (!end) return null;
  const { startHead, endHead, midpoint } = mark.style;
  const object = buildLineCommitJSON({ ...look, tool: mark.style.tool === 'line' ? 'line' : mark.shape, start, end, minimumLength: 0 });
  const [bend] = midpoint ? onPage([midpoint], page) : [];
  return object && withData(object, {
    arrowheadStyle: endHead || 'none', startArrowheadStyle: startHead || 'none', ...headSizes(mark), ...(bend ? { midpoint: bend } : {}),
  });
}

function inkMark(mark, points, look, page) {
  const { style } = mark;
  const tool = style.highlighter ? 'highlighter' : 'pen';
  const color = look.strokeOpacity >= 100 && tool === 'pen' ? look.strokeColor : composeAnnotationColor(look.strokeColor, look.strokeOpacity);
  const widths = Array.isArray(style.penWidths) && style.penWidths.length === points.length ? style.penWidths : null;
  const ink = createProductionPaperInk({
    ...PEN_FABRIC_RESIDUE,
    id: look.id,
    tool,
    points: widths ? points.map((p, i) => ({ ...p, f: widths[i] })) : points,
    color,
    width: look.strokeWidth,
    data: {
      id: look.id, ...(widths && style.penType ? { penType: style.penType } : {}),
      ...(style.tape ? { tape: true, ...(style.tape === 'revealed' ? { tapeRevealed: true } : {}) } : {}),
    },
  });
  if (!ink || !style.ink) return ink;
  // What the eraser left: the edge of the ink with its holes, not a line.
  const polygons = [mark.rings, ...(mark.pieces || [])]
    .map((rings) => rings.map((ring) => onPage(ring, page).map(({ x, y }) => [x, y])).filter((ring) => ring.length > 2))
    .filter((rings) => rings.length);
  if (!polygons.length) return null;
  const path = polygonSetToCommands(polygons);
  const bounds = boundsOfCommands(path);
  const { paperCenterline: _line, paperInkGeometry: _version, ...shape } = ink;
  return { ...shape, path, polygons, width: bounds.w, height: bounds.h };
}

function textBoxLook(style, color) {
  return {
    fontSize: style.fontSize,
    fontFamily: FONT_NAMES[style.fontFamily] || style.fontFamily || 'Helvetica',
    fontWeight: style.bold ? 'bold' : 'normal',
    fontStyle: style.italic ? 'italic' : 'normal',
    underline: Boolean(style.underline),
    linethrough: Boolean(style.strike),
    textAlign: style.align || 'left',
    verticalAlign: style.valign || 'top',
    fill: color,
    // Walkthru breaks lines at spaces, an older Survey box anywhere.
    wrapWords: style.wrap !== 'anywhere',
  };
}

function textMark(mark, points, look, page) {
  const { style, text } = mark;
  const corners = onPage(mark.box, page);
  if (style.sticky && corners.length === 4) {
    const note = stickyNoteItem({ text, color: style.sticky, id: look.id }).payload.items[0].object;
    return { ...note, ...framed(corners) };
  }
  if (!text) return null;
  const box = corners.length === 4 ? framed(corners)
    : { left: points[0].x, top: points[0].y, width: Math.max(48, text.length * style.fontSize * 0.6), height: style.fontSize * 1.4, angle: 0 };
  // The words stay where they were: Survey keeps them 6 pt off the box's edge.
  const room = TEXT_PADDING - (Number.isFinite(style.padding) ? style.padding : TEXT_PADDING);
  const width = box.width + room * 2;
  const height = box.height + room * 2;
  const color = composeAnnotationColor(look.strokeColor, look.strokeOpacity);
  const object = buildNewTextCommitJSON({
    text, left: box.left - room, top: box.top - room, innerWrapWidth: width - TEXT_PADDING * 2,
    naturalInnerHeight: 0, minOuterHeight: height, autoFit: false,
    style: textBoxLook(style, color),
    fill: color,
    stroke: composeAnnotationColor(hex(style.border, look.strokeColor), percent(style.borderOpacity)),
    strokeWidth: style.border ? style.borderWidth : 0,
    backgroundColor: style.fill ? composeAnnotationColor(style.fill, percent(style.fillOpacity)) : null,
    strokeDashArray: dashForLineStyle(style.dash),
    cloudIntensity: style.cloud ?? null,
  });
  return object && {
    ...(style.fit ? withData(object, { textAutoFit: true }) : object), width, height, angle: box.angle, fontSize: style.fontSize,
    // Survey's line step is the font size x lineHeight x 1.13.
    lineHeight: (style.lineStep || 1.16 * 1.13) / 1.13,
  };
}

/**
 * A callout's words sit 6 pt off its sides here; Plot keeps 1.77 pt. In a snug
 * box a word then dropped to a second line, so the box takes the difference on
 * both sides. A box with room to spare (a generous guess at the longest line)
 * keeps its size.
 */
function roomForWords(box, text, style) {
  const room = TEXT_PADDING - (Number.isFinite(style.padding) ? style.padding : TEXT_PADDING);
  const longest = Math.max(...text.split('\n').map((line) => line.length));
  if (room <= 0 || longest * style.fontSize * (style.bold ? 0.75 : 0.7) <= box.width - TEXT_PADDING * 2) return box;
  return { ...box, left: box.left - room, width: box.width + room * 2 };
}

function calloutMark(mark, points, look, page, pageNumber) {
  const { style, text } = mark;
  const corners = onPage(mark.box, page);
  if (points.length < 3 || typeof text !== 'string') return null;
  const drawn = corners.length === 4 ? framed(corners) : { left: points[2].x, top: points[2].y, width: 120, height: 24 };
  const box = roomForWords(drawn, text, style);
  const fraction = ({ x, y }) => ({ x: x / page.width, y: y / page.height });
  const border = hex(style.border, look.strokeColor);
  return calloutToAnnotationObject({
    id: look.id, pageNumber, text,
    arrowTip: fraction(points[0]), knee: fraction(points[1]),
    textBoxPosition: fraction({ x: box.left, y: box.top }),
    textBoxWidth: box.width / page.width, textBoxHeight: box.height / page.height,
    ...(mark.groupId ? { groupId: mark.groupId } : {}),
    style: {
      borderColor: border, lineColor: border, borderOpacity: style.borderOpacity ?? 1, lineThickness: style.borderWidth ?? 1,
      lineStyle: style.cloud ? 'cloud' : style.dash || 'solid', ...(style.cloud ? { cloudIntensity: style.cloud } : {}),
      arrowheadStyle: style.endHead || 'solidTriangle',
      fillColor: hex(style.fill, 'transparent'), fillOpacity: style.fillOpacity ?? 1,
      fontColor: look.strokeColor, fontSize: style.fontSize, fontFamily: FONT_NAMES[style.fontFamily] || style.fontFamily || 'Helvetica',
      bold: Boolean(style.bold), italic: Boolean(style.italic), underline: Boolean(style.underline), strikethrough: Boolean(style.strike),
      textAlign: style.align || 'left', ...(style.valign ? { verticalAlign: style.valign } : {}), wrapWords: style.wrap !== 'anywhere',
      ...(style.lineStep && Math.abs(style.lineStep - 1.13) > 0.001 ? { lineHeight: style.lineStep / 1.13 } : {}),
    },
  }, page);
}

function textMarkupMark(mark, look, page, pageNumber) {
  const turned = (mark.quads || []).map((quad) => onPage(quad, page)).filter((quad) => quad.length === 4)
    .map(([a, b, c, d]) => ({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, x3: d.x, y3: d.y, x4: c.x, y4: c.y }));
  const quads = turned.length ? turned : (mark.boxes || []).flatMap(({ x, y, width, height }) => {
    const ends = onPage([{ x, y }, { x: x + width, y: y + height }], page);
    if (ends.length !== 2) return [];
    const [left, right] = [ends[0].x, ends[1].x].sort((a, b) => a - b);
    const [top, bottom] = [ends[0].y, ends[1].y].sort((a, b) => a - b);
    return [{ x1: left, y1: top, x2: right, y2: top, x3: left, y3: bottom, x4: right, y4: bottom }];
  });
  return createTextMarkupAnnotation({
    id: look.id, pageNumber, markupType: mark.shape, selectedText: mark.text, quads,
    color: look.strokeColor, opacity: mark.style.opacity, overlapMode: mark.style.blend || 'layered',
  });
}

const solidOr = (look) => (look.strokeOpacity >= 100 ? look.strokeColor : composeAnnotationColor(look.strokeColor, look.strokeOpacity));

function counterMark(mark, points, look, page) {
  const { start, end } = uprightBox(points);
  const radius = (end.x - start.x + end.y - start.y) / 4;
  const { displayNumber, pointerAngle, ...counter } = mark.counter || {};
  if (!(radius > 0) || !counter.seriesId) return null;
  return {
    id: look.id,
    type: 'circle',
    left: (start.x + end.x) / 2 - radius,
    top: (start.y + end.y) / 2 - radius,
    radius,
    fill: solidOr(look),
    stroke: '#ffffff',
    strokeWidth: 1.5,
    strokeUniform: true,
    hasControls: false,
    lockScalingX: true,
    lockScalingY: true,
    lockRotation: true,
    data: { ...counter, type: 'counter', id: look.id, displayNumber, pointerAngle: ((Number(pointerAngle) || 0) + (Number(page.rotation) || 0)) % 360 },
  };
}

function linkMark(mark, points, look, { linkPage, pageSize }) {
  const box = framed(points);
  const plain = () => boundaryMark(mark, points, look, 'rect');
  let link = mark.link;
  if (link.kind !== 'url') {
    const target = linkPage && pageSize(linkPage);
    // The page it went to is in another file here, so the box has nowhere to go.
    if (!target) return plain();
    link = { kind: 'page', page: linkPage };
    if (mark.link.kind === 'area') {
      const { x, y, width, height } = mark.link.rect;
      const { start, end } = uprightBox(onPage([{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }], target));
      link = { kind: 'area', page: linkPage, rect: { x: start.x, y: start.y, width: end.x - start.x, height: end.y - start.y } };
    }
  }
  const object = buildLinkMark({
    id: look.id, link, color: solidOr(look), style: mark.style.link, width: look.strokeWidth,
    box: { x: box.left, y: box.top, width: box.width, height: box.height },
  });
  return object ? { ...object, angle: box.angle } : plain();
}

function imageMark(mark, points, look) {
  const { src, width, height } = mark.image || {};
  const object = insertedImageItem({ src, pixelWidth: width, pixelHeight: height, id: look.id })?.payload.items[0].object;
  if (!object) return null;
  const placed = { ...object, ...framed(points), opacity: mark.style.opacity ?? 1 };
  return mark.audio ? withData(placed, { audio: { ...mark.audio } }) : placed;
}

/**
 * @param {object} mark  a markup from walkMarkup.js, with its `style`
 * @param {object} where  { page, pageNumber, id, linkPage, pageSize }: the page
 *   it lands on, and the page number a link in it goes to, in the same file
 * @returns {object|null} null when Survey can't hold it
 */
export function walkMarkToSurvey(mark, where) {
  const { page, pageNumber, id } = where;
  const points = onPage(mark.bleed || mark.points, page);
  if (!points.length) return null;
  const look = paint(mark, id);
  const corners = points.length >= 4 ? points.slice(0, 4) : null;
  const shape = mark.shape === 'cloud' ? mark.outline || 'rectangle' : mark.shape;
  let object = null;
  switch (shape) {
    case 'line':
    case 'arrow': object = lineMark(mark, points, look, page); break;
    case 'rectangle': object = points.length > 1 ? boundaryMark(mark, points, look, 'rect') : null; break;
    case 'ellipse': object = points.length > 1 ? boundaryMark(mark, points, look, 'ellipse') : null; break;
    case 'polygon': object = mark.style.ink ? inkMark(mark, points, look, page) : polyMark(mark, points, look, 'polygon'); break;
    case 'polyline': object = polyMark(mark, points, look, 'polyline'); break;
    case 'pen': object = inkMark(mark, points, look, page); break;
    case 'text': object = textMark(mark, points, look, page); break;
    case 'callout': object = calloutMark(mark, points, look, page, pageNumber); break;
    case 'highlight':
    case 'underline':
    case 'strikeout':
    case 'squiggly': object = textMarkupMark(mark, look, page, pageNumber); break;
    case 'counter': object = counterMark(mark, points, look, page); break;
    case 'link': object = corners && linkMark(mark, corners, look, where); break;
    case 'image': object = corners && imageMark(mark, corners, look); break;
    // 'redact': the page must have been cut before it got here. A box over it would only look safe.
    default: return null;
  }
  if (!object) return null;
  object = withData(object, {
    ...(mark.measure ? { measure: structuredClone(mark.measure) } : {}),
    ...(object.data?.pdfCloudIntensity && mark.style.cloudUnit > 0 ? { pdfCloudUnitScale: mark.style.cloudUnit } : {}),
    ...(mark.style.hatch ? { hatch: { pattern: mark.style.hatch } } : {}),
    ...(mark.subject ? { subject: mark.subject } : {}),
    // A stamp of words is drawn as a text box. This keeps its name here, and going out again.
    ...(mark.style.stamp ? { stamp: true } : {}),
    ...(mark.groupId ? { groupId: mark.groupId } : {}),
  });
  if (mark.note) object = withMarkNote(object, mark.note) || object;
  if (mark.locked) object = withMarkLock(object, mark.author || 'walkthru');
  return object;
}
