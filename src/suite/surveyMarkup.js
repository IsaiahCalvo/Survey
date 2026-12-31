// A mark drawn in Survey as the job file's markup, with its full look.
//
// The fields are the ones Walkthru writes (walkMarkup.js) and
// walkMarkToSurvey.js reads: shape, points, text and color as Plot reads them,
// then `style` in points, `measure`, `counter`, `link`, `box`, `boxes`,
// `rings`, `image`, `subject`, `note`, `groupId`, `locked`. A few more are
// Survey's own (bleed, reading, layer, and in `style`: tool, headSize, wrap,
// fit, sticky, tape); an app that doesn't know a field leaves it alone.
import { fraction, hexAndAlpha, look, only, round3 } from './surveyMarkupPaint.js';
import { markupsFromPage } from './jobReturn.js';
import { createInkPathAffine } from '../utils/inkGeometryTransform.js';
import { resolveLineEndingStyles } from '../utils/lineRenderHelpers.js';
import { lineStyleForDash } from '../utils/lineStyleOptions.js';
import { LINK_SUBJECT, isLinkMark, normalizeLink } from '../utils/linkTool.js';
import { markNoteOf } from '../utils/markNote.js';
import { quadTurn } from '../utils/textMarkupTurn.js';
import { resolveTextMarkupEditPaint } from '../utils/pdfTextMarkup.js';
import { textWrapsWords, calloutWrapsWords } from '../utils/textWrapMode.js';
import { hatchPatternOf } from '../utils/hatchFill.js';
import { getMarkLockedBy } from '../lib/collab/permissionScope.js';
import { TEXT_PADDING } from '../utils/textEditCommit.js';
import {
  buildMeasureLabel, getMeasureKind, measureLinePath, measurePolygonWorldPoints,
} from '../utils/measure/measureScale.js';

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const words = (value) => (typeof value === 'string' && value.trim() ? value : undefined);
const xy = ([x, y]) => ({ x, y });

/** The four corners of a mark's box, top left first, turned about its middle. */
function cornersOf(a) {
  const w = Math.abs(num(a.width) * num(a.scaleX, 1));
  const h = Math.abs(num(a.height) * num(a.scaleY, 1));
  return turned(num(a.left), num(a.top), w, h, num(a.angle));
}

function turned(left, top, w, h, angle) {
  const [cx, cy] = [left + w / 2, top + h / 2];
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => ({
    x: cx + (x * cos - y * sin) / 2, y: cy + (x * sin + y * cos) / 2,
  }));
}

/** 32 points round an oval in this box, closed. */
function ovalIn(corners) {
  const [a, b, , d] = corners;
  const middle = { x: (a.x + corners[2].x) / 2, y: (a.y + corners[2].y) / 2 };
  const u = { x: (b.x - a.x) / 2, y: (b.y - a.y) / 2 };
  const v = { x: (d.x - a.x) / 2, y: (d.y - a.y) / 2 };
  return Array.from({ length: 33 }, (_, i) => {
    const turn = ((i % 32) / 32) * Math.PI * 2;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return { x: middle.x + u.x * c + v.x * s, y: middle.y + u.y * c + v.y * s };
  });
}

/** What a cloud's bumps are of their usual size, when its plan was made smaller or bigger with it on. */
const cloudUnitOf = (a) => { const unit = num(a.data?.pdfCloudUnitScale, 1); return unit > 0 && Math.abs(unit - 1) > 0.001 ? round3(unit) : undefined; };
const cloudOf = (a) => (num(a.data?.pdfCloudIntensity) > 0 ? num(a.data.pdfCloudIntensity) : undefined);
const dashOf = (a) => {
  const style = cloudOf(a) ? 'solid' : lineStyleForDash(a.strokeDashArray, a.strokeWidth);
  return style === 'solid' ? undefined : style;
};

function headsOf(a) {
  const { startStyle, endStyle, geometry } = resolveLineEndingStyles(a);
  const some = [startStyle, endStyle].some((head) => head && head !== 'none');
  return only({
    startHead: startStyle && startStyle !== 'none' ? startStyle : undefined,
    endHead: endStyle && endStyle !== 'none' ? endStyle : undefined,
    // Marks from before the endings were a choice draw their heads smaller.
    headSize: some && !geometry ? 'classic' : undefined,
  });
}

function shapeMark(a, type) {
  const measured = getMeasureKind(a);
  if (type === 'line' || type === 'arrow') {
    const path = [a.x1, a.y1, a.x2, a.y2].every((v) => Number.isFinite(Number(v))) ? measureLinePath(a) : null;
    if (!path) return null;
    const heads = headsOf(a);
    return {
      shape: heads.endHead ? 'arrow' : 'line',
      points: [path.a, path.b],
      style: only({ ...look(a), ...heads, midpoint: path.mid || undefined, tool: heads.endHead && a.tool !== 'arrow' ? 'line' : undefined }),
    };
  }
  if (type === 'polygon' || type === 'polyline') {
    const points = measurePolygonWorldPoints(a);
    if (points.length < 2) return null;
    return {
      shape: type, points,
      style: only({ ...look(a), ...(type === 'polyline' ? { ...headsOf(a), splineStep: a.data?.spline?.step } : {}) }),
    };
  }
  if (type === 'rect' || type === 'ellipse' || type === 'circle') {
    const round = type !== 'rect';
    const oval = a.radius != null ? { width: 2 * num(a.radius), height: 2 * num(a.radius) }
      : { width: 2 * num(a.rx, num(a.width) / 2), height: 2 * num(a.ry, num(a.height) / 2) };
    const corners = cornersOf(round ? { ...a, ...oval } : a);
    if (measured) return null;
    return {
      shape: round ? 'ellipse' : 'rectangle',
      points: round ? ovalIn(corners) : [...corners, corners[0]],
      rotationDeg: num(a.angle) || undefined,
      style: look(a),
    };
  }
  return null;
}

/** Ink: its middle line while it is whole, else the edge of what the eraser left. */
function inkMarks(a) {
  const inkColor = hexAndAlpha(a.fill).alpha > 0 ? a.fill : a.stroke;
  const { hex, alpha } = hexAndAlpha(inkColor);
  const tool = String(a.tool || a.data?.tool || '').toLowerCase();
  const affine = createInkPathAffine(a, a.path, Array.isArray(a.paperCenterline) ? { centerline: a.paperCenterline } : undefined);
  const put = ({ x, y }) => { const p = affine.point(x, y); return { x: p.x, y: p.y }; };
  const scale = Math.sqrt(Math.abs(num(a.scaleX, 1) * num(a.scaleY, 1))) || 1;
  const style = only({
    width: round3(num(a.sourceWidth, num(a.strokeWidth, 1)) * scale),
    opacity: round3(alpha * num(a.opacity, 1)),
    dash: a.sourceWidth ? undefined : dashOf(a),
    highlighter: tool === 'highlighter' || undefined,
    tape: a.data?.tape === true ? (a.data.tapeRevealed ? 'revealed' : 'covered') : undefined,
  });
  const cut = (a.paperEraserCuts?.length ?? 0) > 0 || Boolean(a.paperEraserGeometry) || (a.paperCenterlineRuns?.length ?? 0) > 1;
  const middle = Array.isArray(a.paperCenterline) ? a.paperCenterline.filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y)) : [];
  if (middle.length && !cut) {
    const widths = a.data?.penWidths?.length === middle.length ? [...a.data.penWidths] : undefined;
    const points = middle.map(put);
    // A tap of the pen is one point.
    if (points.length === 1) points.push({ x: points[0].x + 0.02, y: points[0].y });
    return [{
      shape: 'pen', points, color: hex,
      style: only({ ...style, penType: a.data?.penType && a.data.penType !== 'basic' ? a.data.penType : undefined, penWidths: widths }),
    }];
  }
  if (Array.isArray(a.polygons) && a.polygons.length) {
    return a.polygons.map((polygon) => polygon.map((ring) => ring.map(([x, y]) => put({ x, y }))).filter((ring) => ring.length > 2))
      .filter((rings) => rings.length)
      .map((rings, index) => ({
        piece: index ? `:outline:${index}` : '', shape: 'polygon', points: rings[0], rings, color: hex,
        style: { ...style, ink: true, fill: hex, fillOpacity: style.opacity },
      }));
  }
  return null;
}

function textMark(a) {
  const text = words(a.text);
  if (!text) return [];
  const corners = cornersOf(a);
  const { hex, alpha } = hexAndAlpha(a.fill);
  const border = hexAndAlpha(a.stroke);
  const fill = hexAndAlpha(a.backgroundColor);
  const solid = num(a.opacity, 1);
  const bordered = num(a.strokeWidth) > 0 && border.alpha > 0;
  return [{
    shape: 'text', points: [corners[0]], box: corners, text, color: hex,
    style: only({
      ...typeLook(a.fontWeight === 'bold' || num(a.fontWeight) >= 600, a.fontStyle === 'italic', a.underline, a.linethrough),
      opacity: round3(alpha * solid),
      fontSize: num(a.fontSize, 16) * num(a.scaleY, 1),
      fontFamily: a.fontFamily,
      align: a.textAlign, valign: a.verticalAlign,
      lineStep: num(a.lineHeight, 1.16) * 1.13,
      padding: TEXT_PADDING,
      ...(fill.alpha > 0 ? { fill: fill.hex, fillOpacity: round3(fill.alpha * solid) } : {}),
      ...(bordered ? { border: border.hex, borderOpacity: round3(border.alpha * solid), borderWidth: num(a.strokeWidth) } : {}),
      dash: dashOf(a), cloud: cloudOf(a),
      wrap: textWrapsWords(a) ? undefined : 'anywhere',
      fit: a.data?.textAutoFit === true || undefined,
      stamp: Boolean(a.data?.stamp || a.data?.stampPreset) || undefined,
    }),
  }];
}

const typeLook = (bold, italic, underline, strike) => ({
  bold: bold || undefined, italic: italic || undefined, underline: Boolean(underline) || undefined, strike: Boolean(strike) || undefined,
});

function calloutMark(callout, page) {
  const at = (p) => ({ x: num(p?.x) * page.width, y: num(p?.y) * page.height });
  const text = words(callout.text);
  const style = callout.style || {};
  const corner = at(callout.textBoxPosition || callout.textBox);
  const w = Math.max(18, num(callout.textBoxWidth ?? callout.textBox?.width, 0.1) * page.width);
  const h = Math.max(18, num(callout.textBoxHeight ?? callout.textBox?.height, 0.05) * page.height);
  const line = hexAndAlpha(style.borderColor || style.lineColor || '#1e293b');
  const fill = hexAndAlpha(style.fillColor);
  const font = hexAndAlpha(style.fontColor || style.textColor || '#1e293b');
  const dash = style.lineStyle && !['solid', 'cloud'].includes(style.lineStyle) ? style.lineStyle : undefined;
  return [{
    shape: 'callout', text: text || '', color: font.hex,
    points: [at(callout.arrowTip || callout.anchor), at(callout.knee), corner],
    box: turned(corner.x, corner.y, w, h, 0),
    style: only({
      ...typeLook(style.bold, style.italic, style.underline, style.strikethrough || style.linethrough),
      opacity: font.alpha, fontSize: num(style.fontSize, 12), fontFamily: style.fontFamily,
      align: style.textAlign, valign: style.verticalAlign,
      lineStep: num(style.lineHeight, 1) * 1.13, padding: TEXT_PADDING,
      ...(fill.alpha > 0 ? { fill: fill.hex, fillOpacity: round3(num(style.fillOpacity, 0.4) * fill.alpha) } : {}),
      border: line.hex, borderOpacity: num(style.borderOpacity, 1), borderWidth: Math.max(1, num(style.lineThickness, 2)),
      dash, cloud: style.lineStyle === 'cloud' ? num(style.cloudIntensity, 2) : undefined,
      endHead: style.arrowheadStyle,
      wrap: calloutWrapsWords(callout) ? undefined : 'anywhere',
    }),
  }];
}

function textMarkupMark(a, where) {
  const { markupType, quads, selectedText, overlapMode, linkUrl, linkPageNumber } = a.data;
  const corners = (q) => [[q.x1, q.y1], [q.x2, q.y2], [q.x4, q.y4], [q.x3, q.y3]].map(xy);
  const all = (quads || []).map(corners).filter((q) => q.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  if (!all.length) return [];
  const xs = all.flat().map((p) => p.x);
  const ys = all.flat().map((p) => p.y);
  const [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const points = turned(left, top, right - left, bottom - top, 0);
  const paint = resolveTextMarkupEditPaint(a);
  if (markupType === 'link') {
    const link = linkOf(linkUrl ? { kind: 'url', href: linkUrl } : { kind: 'page', page: num(linkPageNumber) }, where);
    return link ? [{ shape: 'link', points, link, color: '#2563eb', style: { width: 1, opacity: 1, link: 'underline' } }] : [];
  }
  return [{
    shape: markupType, points, color: paint.color,
    // The words under a redaction are what it hides.
    text: markupType === 'redact' ? undefined : words(selectedText),
    boxes: all.map((q) => {
      const [x, y] = [q.map((p) => p.x), q.map((p) => p.y)];
      return { left: Math.min(...x), top: Math.min(...y), right: Math.max(...x), bottom: Math.max(...y) };
    }),
    // Words that run up or down the page: which way each line reads.
    quads: markupType !== 'redact' && (quads || []).some((q) => quadTurn(q)) ? all : undefined,
    style: only({ opacity: paint.opacity / 100, blend: overlapMode === 'uniform' ? 'uniform' : undefined }),
  }];
}

function linkOf(target, { pageIdOf, pageAt }) {
  const link = normalizeLink(target);
  if (!link || link.kind === 'url') return link;
  const pageId = pageIdOf(link.page);
  const page = pageAt(link.page);
  if (!pageId || !page) return null;
  if (link.kind === 'page') return { kind: 'page', pageId };
  const { x, y, width, height } = link.rect;
  return { kind: 'area', pageId, rect: boxOn({ left: x, top: y, right: x + width, bottom: y + height }, page) };
}

const boxOn = ({ left, top, right, bottom }, page) => {
  const [a, b] = [fraction({ x: left, y: top }, page), fraction({ x: right, y: bottom }, page)];
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
};

function counterMark(a, page) {
  const { createdAt, seriesId, seriesStart, seriesName, displayNumber, pointerAngle, numberColor } = a.data;
  if (!seriesId) return null;
  const size = 2 * num(a.radius, 14) * Math.abs(num(a.scaleX, 1));
  const { hex, alpha } = hexAndAlpha(a.fill || a.data.color || '#ef4444');
  return [{
    shape: 'counter', color: hex, text: String(displayNumber ?? 1),
    points: ovalIn(turned(num(a.left), num(a.top), size, size, 0)),
    counter: only({
      createdAt, seriesId, seriesStart, seriesName, displayNumber: num(displayNumber, 1),
      pointerAngle: (num(pointerAngle, 225) - num(page.rotation) + 360) % 360, numberColor: hexAndAlpha(numberColor || '#ffffff').hex || '#ffffff',
    }),
    style: { opacity: round3(alpha * num(a.opacity, 1)) },
  }];
}

function markFormsOf(a, where) {
  const type = String(a.type || '').toLowerCase();
  const data = a.data || {};
  if (data.type === 'callout') return data.legacyCallout ? calloutMark(data.legacyCallout, where.page) : null;
  if (data.type === 'text-markup') return textMarkupMark(a, where);
  if (data.type === 'counter') return counterMark(a, where.page);
  if (data.type === 'note' && type === 'rect') {
    const box = cornersOf(a);
    const { hex } = hexAndAlpha(a.fill);
    return [{
      shape: 'text', points: [box[0]], box, text: words(data.noteText), color: '#000000',
      style: { fontSize: 12, opacity: 1, sticky: hex || '#ffeb3b' },
    }];
  }
  if (isLinkMark(a)) {
    const link = linkOf(data.link, where);
    const points = cornersOf(a);
    return [link ? { shape: 'link', points, link, style: { ...look(a), fill: undefined, dash: undefined, link: data.linkStyle || 'box' } }
      : { shape: 'rectangle', points, style: { ...look(a), fill: undefined } }];
  }
  if (type === 'image') {
    if (!/^data:image\/(png|jpeg);base64,/i.test(a.src || '')) return null;
    const px = (side, by) => Math.max(1, Math.round((Math.abs(num(a[side]) * num(a[by], 1))) / 0.75));
    return [{
      shape: 'image', points: cornersOf(a), image: { src: a.src, width: px('width', 'scaleX'), height: px('height', 'scaleY') },
      ...(data.audio ? { audio: { ...data.audio } } : {}), style: { opacity: num(a.opacity, 1) },
    }];
  }
  if (['textbox', 'i-text', 'text'].includes(type)) return textMark(a);
  if (Array.isArray(a.path)) return inkMarks(a);
  if (type === 'rect' && a.globalCompositeOperation === 'multiply') {
    const [corners, { hex, alpha }] = [cornersOf(a), hexAndAlpha(a.fill)];
    const [x, y] = [corners.map((p) => p.x), corners.map((p) => p.y)];
    return [{
      shape: 'highlight', points: corners, color: hex, style: { opacity: round3(alpha * num(a.opacity, 1)) },
      boxes: [{ left: Math.min(...x), top: Math.min(...y), right: Math.max(...x), bottom: Math.max(...y) }],
    }];
  }
  const drawn = shapeMark(a, type);
  if (!drawn) return null;
  const cloud = cloudOf(a);
  return [{
    ...drawn, ...(cloud ? { shape: 'cloud', outline: drawn.shape } : {}),
    style: only({ ...drawn.style, dash: dashOf(a), cloud, cloudUnit: cloud ? cloudUnitOf(a) : undefined, hatch: hatchPatternOf(a) || undefined }),
  }];
}

/**
 * Every mark of one page as markups, bottom one first.
 * @param {Array<object>|{objects?:Array<object>}} annotations  the page's marks, in page units
 * @param {object} where
 * @param {string} where.pageId
 * @param {{width:number,height:number,rotation?:number}} where.page
 * @param {(pageNumber:number)=>string|undefined} [where.pageIdOf]  the job's name for a page of this document
 * @param {(pageNumber:number)=>object|null} [where.pageAt]  the size of a page of this document
 * @param {object|null} [where.scale]  the page's measure scale
 * @param {(layerId:string)=>string|undefined} [where.layerName]
 */
export function surveyMarkups(annotations, { pageId, page, pageIdOf = () => undefined, pageAt = () => null, scale = null, layerName = () => undefined }) {
  const list = Array.isArray(annotations) ? annotations : annotations?.objects || [];
  return list.flatMap((a) => {
    if (!a || a.deleted || a.hidden || a.visible === false) return [];
    if (a.type === 'form-field' || a.data?.type === 'form-field') return [];
    // A link the PDF itself carries goes with the PDF.
    if (a.isPdfImported && String(a.pdfAnnotationType || a.data?.pdfAnnotationType || '').toLowerCase() === 'link') return [];
    const forms = markFormsOf(a, { page, pageIdOf, pageAt });
    // A kind Survey can't describe in full goes as plainly as it always has.
    if (!forms) return markupsFromPage([a], { pageId, page });
    const id = String(a.data?.id || a.id || a.annotationId || '') || undefined;
    const measure = getMeasureKind(a) ? structuredClone(a.data.measure) : undefined;
    const callout = a.data?.legacyCallout;
    const when = a.createdAt || a.data?.createdAt || a.meta?.createdAt;
    return forms.map(({ piece = '', points, box, boxes, rings, quads, style, color, ...form }) => {
      const spots = (all) => all.map((p) => fraction(p, page));
      const raw = spots(points);
      const kept = raw.map(({ x, y }) => ({ x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) }));
      const { midpoint, ...rest } = style;
      return only({
        kind: 'markup', id: id && id + piece, pageId,
        color: color || hexAndAlpha(a.stroke).hex || hexAndAlpha(a.fill).hex || undefined,
        author: words(a.author) || words(a.data?.author),
        createdAt: typeof when === 'string' ? words(when) : undefined,
        subject: isLinkMark(a) && a.data.subject === LINK_SUBJECT ? undefined : words(a.data?.subject),
        note: a.data?.type === 'note' ? undefined : markNoteOf(a) || undefined,
        groupId: a.data?.groupId || callout?.groupId || undefined,
        locked: getMarkLockedBy(a) != null || undefined,
        layer: a.layerId ? layerName(a.layerId) : undefined,
        ...form,
        points: kept,
        // A mark that runs off the page: where it really goes.
        bleed: raw.some((p, i) => Math.abs(p.x - kept[i].x) > 1e-6 || Math.abs(p.y - kept[i].y) > 1e-6) ? raw : undefined,
        box: box && spots(box),
        boxes: boxes?.map((one) => boxOn(one, page)),
        rings: rings?.map(spots),
        quads: quads?.map(spots),
        measure,
        reading: measure ? buildMeasureLabel(a, scale)?.text : undefined,
        style: only({ ...rest, midpoint: midpoint ? fraction(midpoint, page) : undefined }),
      });
    });
  });
}

/** True for a mark that is still where, and what, the job file says it is. */
export function sameSpot(object, mark, page) {
  const near = (a, b) => a.length === b.length && a.every((p, i) => Math.abs(p.x - b[i].x) * page.width < 0.5 && Math.abs(p.y - b[i].y) * page.height < 0.5);
  return surveyMarkups([object], { pageId: mark.pageId, page, pageIdOf: () => mark.pageId, pageAt: () => page })
    .some((own) => near(own.points, mark.points || []));
}

const rounded = (value) => {
  if (typeof value === 'number') return Math.round(value * 1e4) / 1e4 || 0;
  if (Array.isArray(value)) return value.map(rounded);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().filter((key) => value[key] !== undefined).map((key) => [key, rounded(value[key])]));
  return value;
};

/**
 * How a mark sits and looks, in a few letters. Kept with a mark a Plot job
 * brought in, so the way back can say nobody touched it (KAL-1055). Its layer,
 * lock, group and note don't count: Plot is never asked to change those.
 */
export function markPrint(object, page) {
  return inLetters(surveyMarkups([object], { pageId: '', page })
    .map(({ shape, points, bleed, box, boxes, rings, quads, text, color, rotationDeg, style }) => rounded({ shape, points: bleed || points, box, boxes, rings, quads, text, color, rotationDeg, style })));
}

function inLetters(forms) {
  let [a, b] = [0x811c9dc5, 0x1000193];
  for (const letter of JSON.stringify(forms)) {
    a = Math.imul(a ^ letter.codePointAt(0), 0x01000193);
    b = Math.imul(b ^ letter.codePointAt(0), 0x5bd1e995);
  }
  return forms.length ? (a >>> 0).toString(36) + (b >>> 0).toString(36) : '';
}

/** The print with one of each part after it. Plot gives it back once it took the mark (`taken.said`), so both sides know which part changed after that. */
export const printToTell = (object, page) => `${markPrint(object, page)}~${(partPrints(object, page) || []).join('.')}`;

/** Of such a print: the whole and its parts. One from before the parts were told has none. */
export function printTold(said) {
  const [whole, parts = ''] = String(said || '').split('~');
  const each = parts.split('.');
  return { whole, parts: each.length === MARK_PARTS.length ? each : null };
}

/** What of a mark is followed on its own: where it is, how it looks and its words. */
export const MARK_PARTS = [
  ({ shape, points, bleed, box, boxes, rings, quads, rotationDeg, measure, style }) => ({ shape, points, bleed, box, boxes, rings, quads, rotationDeg, measure, style: { midpoint: style?.midpoint, ink: style?.ink } }),
  ({ color, style: { midpoint: _bend, ink: _cut, ...style } = {} }) => ({ color, style }),
  ({ text }) => ({ text }),
];

const PART_NAMES = ['spot', 'look', 'words'];

/** The parts changed here since the mark came. Undefined when nobody can tell. */
export function changedParts(object, entry, page) {
  const now = entry?.parts && partPrints(object, page);
  return now ? PART_NAMES.filter((_, at) => now[at] !== entry.parts[at]) : undefined;
}

/** A print of each part, in the order of MARK_PARTS (KAL-1055). A pen line can be several forms in a job file: then a part is that part of them all. */
export function partPrints(object, page) {
  const forms = surveyMarkups([object], { pageId: '', page });
  return forms.length ? MARK_PARTS.map((part) => inLetters(forms.map((form) => rounded(part(form))))) : null;
}
