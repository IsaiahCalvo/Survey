// A mark drawn in Walkthru as the job file's markup (KAL-1000).
//
// Survey holds the source. Walkthru carries this file byte for byte and writes
// its job files (.kvjob) with it, so what Walkthru sends and what Survey reads
// are one piece of code. No imports: it also runs in Survey's edge functions.
//
// The base fields (shape, points, text, color) are the ones Plot reads and are
// kept as they were. Everything else is extra, and an app that doesn't know a
// field leaves it alone:
//   style     how it is painted, in points: width, opacity, dash, fill, heads...
//   measure   the scale and settings of a measurement
//   subject, note, groupId, locked
// Shapes Plot can't draw have names of their own (highlight, underline,
// strikeout, squiggly, redact, link, counter, image). Plot counts those in its
// notes. They never go as a pen line or a plain box: a highlight is not a line,
// and a redaction must not look like something that hides nothing.
const PT_PER_PX = 0.75;
const TEXT_SHAPES = new Set(['highlight', 'underline', 'strikeout', 'squiggly', 'redact']);

/** True for a part of a page marked for redaction. The page under it must be cut before it leaves. */
export const isRedactionStroke = (stroke) => stroke?.textMarkup?.kind === 'redact';

/**
 * Walkthru keeps a spot as the page shows with the turn saved in the PDF
 * (/Rotate), before any turn the user gave it. A job file, Survey and Plot
 * count from the page with no turn at all. `turn` is the PDF's own /Rotate.
 */
export function uprightSpot({ x, y }, turn = 0) {
  switch ((((Math.round(Number(turn) || 0)) % 360) + 360) % 360) {
    case 90: return { x: y, y: 1 - x };
    case 180: return { x: 1 - x, y: 1 - y };
    case 270: return { x: 1 - y, y: x };
    default: return { x, y };
  }
}

function uprightBox({ x, y, width, height }, turn) {
  const a = uprightSpot({ x, y }, turn);
  const b = uprightSpot({ x: x + width, y: y + height }, turn);
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
}

function uprightMarkup(markup, turn, linkTurn) {
  const spots = (list) => list.map((spot) => uprightSpot(spot, turn));
  const { points, box, boxes, quads, rings, style, counter, link } = markup;
  return {
    ...markup,
    points: spots(points),
    ...(box ? { box: spots(box) } : {}),
    ...(boxes ? { boxes: boxes.map((each) => uprightBox(each, turn)) } : {}),
    ...(quads ? { quads: quads.map(spots) } : {}),
    ...(rings ? { rings: rings.map(spots) } : {}),
    ...(style?.midpoint ? { style: { ...style, midpoint: uprightSpot(style.midpoint, turn) } } : {}),
    ...(counter ? { counter: { ...counter, pointerAngle: ((Number(counter.pointerAngle) || 0) - turn + 360) % 360 } } : {}),
    ...(link?.rect ? { link: { ...link, rect: uprightBox(link.rect, linkTurn) } } : {}),
  };
}

/** A box's four corners from the words' own top left round, for words that read `turn` degrees clockwise of level. */
const cornersAlong = ({ x, y, width, height }, turn) => {
  const ring = [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
  return ring.map((_, index) => ring[(index + turn / 90) % 4]);
};

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const pt = (px) => Math.round(px * PT_PER_PX * 1000) / 1000;
const clamp = (value) => Math.max(0, Math.min(1, value));
const point = ({ xPct, yPct }) => ({ x: clamp(xPct), y: clamp(yPct) });
const readable = (points) => Array.isArray(points) && points.every((p) => finite(p?.xPct) && finite(p?.yPct));
/** The same object without its empty fields. */
const only = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== null));

/** '#rgb', '#rgba' and '#rrggbbaa' as a plain '#rrggbb' and how solid it is. */
function splitColor(color) {
  const hex = String(color || '').replace(/^#/, '');
  const long = hex.length === 3 || hex.length === 4 ? [...hex].map((c) => c + c).join('') : hex;
  if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(long)) return { hex: undefined, alpha: 1 };
  return { hex: `#${long.slice(0, 6)}`, alpha: long.length === 8 ? parseInt(long.slice(6), 16) / 255 : 1 };
}
const plainColor = (color) => splitColor(color).hex;
const solidness = (color, opacity) => {
  const value = splitColor(color).alpha * (finite(opacity) ? clamp(opacity) : 1);
  return Math.round(value * 1000) / 1000;
};

const lineLook = (stroke) => only({
  width: finite(stroke.widthPx) ? pt(stroke.widthPx) : undefined,
  opacity: solidness(stroke.color, stroke.opacity),
  dash: stroke.lineStyle && stroke.lineStyle !== 'solid' && stroke.lineStyle !== 'cloud' ? stroke.lineStyle : undefined,
});

/** A text box's own look; a callout starts white with a thin line in its own colour, as Walkthru draws it. */
function textLook(stroke) {
  const { kind, format = {}, fontSizePx } = stroke.text;
  const callout = kind === 'callout';
  const stamp = kind === 'stamp';
  const fill = format.fillColor === 'transparent' ? undefined : format.fillColor ?? (callout ? '#ffffff' : undefined);
  const border = format.borderColor ?? (callout || (stamp && !stroke.text.format) ? stroke.color : undefined);
  const borderPx = format.borderWidth ?? (stamp && !stroke.text.format ? stroke.widthPx : 1);
  const centred = stamp && !stroke.text.format;
  const fillOpacity = format.fillColor ? format.fillOpacity ?? 1 : 0.92;
  return only({
    opacity: solidness(stroke.color, stroke.opacity),
    fontSize: pt(fontSizePx),
    fontFamily: format.fontFamily,
    bold: format.bold || undefined,
    italic: format.italic || undefined,
    underline: format.underline || undefined,
    strike: format.strike || undefined,
    align: format.textAlign ?? (centred ? 'center' : undefined),
    valign: format.verticalAlign ?? (centred ? 'middle' : undefined),
    // From one line to the next, times the font size.
    lineStep: stamp ? 18 / 11 : callout ? 1.13 : 1.16 * 1.13,
    // Bare words sit closer to the edge of their box than ones with a border.
    padding: pt(callout ? (format.borderColor || format.borderWidth ? 8 : 6) : fill || border ? 8 : 2),
    ...(fill ? { fill: plainColor(fill), fillOpacity: solidness(fill, fillOpacity) } : {}),
    ...(border ? { border: plainColor(border), borderOpacity: solidness(border, format.borderOpacity), borderWidth: pt(borderPx) } : {}),
    dash: format.lineStyle && format.lineStyle !== 'solid' && format.lineStyle !== 'cloud' ? format.lineStyle : undefined,
    cloud: format.lineStyle === 'cloud' ? format.cloudIntensity ?? 2 : undefined,
    endHead: callout ? format.arrowheadStyle : undefined,
    stamp: stamp || undefined,
  });
}

function shapeLook(stroke) {
  const { shape } = stroke;
  const fill = shape.fillColor && shape.fillColor !== 'transparent' ? shape.fillColor : undefined;
  return only({
    ...lineLook(stroke),
    cloud: stroke.lineStyle === 'cloud' ? shape.cloudIntensity ?? 2 : undefined,
    ...(fill ? { fill: plainColor(fill), fillOpacity: solidness(fill, shape.fillOpacity) } : {}),
    hatch: shape.hatch,
    startHead: shape.startArrowheadStyle,
    // Arrows from before the endings were a choice hold their open head as lines.
    endHead: shape.arrowheadStyle ?? (shape.kind === 'arrow' && stroke.geometry?.segments?.length > 1 && !shape.startArrowheadStyle ? 'vShape' : undefined),
    midpoint: shape.midpoint && readable([shape.midpoint]) ? point(shape.midpoint) : undefined,
    splineStep: shape.spline?.step,
  });
}

const corners = (stroke) => {
  const ring = stroke.geometry?.type === 'centerline' ? stroke.geometry.segments?.[0] : null;
  return ring && ring.length >= 4 && readable(ring) ? ring.slice(0, 4).map(point) : null;
};

function linkTarget(link, pageIdOf) {
  if (link.kind === 'url') return { kind: 'url', href: link.href };
  const pageId = pageIdOf(link.floorId, link.pageIndex);
  if (!pageId) return null;
  return link.kind === 'area' ? { kind: 'area', pageId, rect: { ...link.rect } } : { kind: 'page', pageId };
}

/**
 * One saved Walkthru mark as the markups that stand for it: none when there is
 * nothing to draw, and more than one when the eraser cut the ink in pieces.
 *
 * @param {object} mark  { id, kind, stroke, created_at, author }
 * @param {object} where
 * @param {string} where.pageId  the page it is on, as the job file names it
 * @param {(floorId:string, pageIndex:number)=>string|undefined} [where.pageIdOf]
 *   the job file's name for the page a link goes to
 * @param {(pageId:string)=>number} [where.turnOf]  the turn (/Rotate) saved in that page's PDF
 * @returns {object[]}
 */
export function walkMarkups(mark, { pageId, pageIdOf, turnOf = () => 0 }) {
  return markupsOf(mark, { pageId, pageIdOf }).map((markup) => {
    const turn = turnOf(pageId) || 0;
    const linkTurn = (markup.link?.pageId && turnOf(markup.link.pageId)) || 0;
    return turn || linkTurn ? uprightMarkup(markup, turn, linkTurn) : markup;
  });
}

/**
 * Takes the redactions out of a list of markups. What they cover goes with
 * them, as when redactions are applied to a PDF: a note under the box would
 * still say what the box hides.
 *
 * @returns {{ kept: object[], boxes: Map<string, object[]>, covered: number }}
 *   boxes: the parts to cut out of each page (by pageId) before it leaves
 */
export function takeRedactions(markups) {
  const boxes = new Map();
  for (const { shape, pageId, boxes: own } of markups) {
    if (shape === 'redact') boxes.set(pageId, [...(boxes.get(pageId) || []), ...own]);
  }
  const under = (markup) => {
    const spots = [...markup.points, ...(markup.box || []), ...(markup.rings || []).flat()];
    const [xs, ys] = [spots.map(({ x }) => x), spots.map(({ y }) => y)];
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return boxes.get(markup.pageId)?.some((box) => (
      left < box.x + box.width && right > box.x && top < box.y + box.height && bottom > box.y
    ));
  };
  const drawn = markups.filter(({ shape }) => shape !== 'redact');
  const kept = drawn.filter((markup) => !under(markup));
  return { kept, boxes, covered: new Set(drawn.filter((markup) => !kept.includes(markup)).map(({ id }) => id)).size };
}

function markupsOf(mark, { pageId, pageIdOf = () => undefined }) {
  const stroke = mark?.stroke;
  // A page's scale is not a drawing. Each measurement carries its own copy.
  if (!stroke || !Array.isArray(stroke.points) || stroke.pageScale || !readable(stroke.points)) return [];
  const base = (extra) => only({
    kind: 'markup',
    id: mark.id,
    pageId,
    text: stroke.text ? undefined : stroke.textMarkup?.text || undefined,
    color: plainColor(stroke.color) ?? stroke.color,
    author: mark.author,
    createdAt: mark.created_at,
    // Each save of a mark counts one up, so past the first someone changed it in the walk.
    changedHere: Number(mark.version) > 1 || undefined,
    subject: stroke.subject,
    note: stroke.note,
    groupId: stroke.groupId,
    locked: stroke.locked || undefined,
    rotationDeg: stroke.rotationDeg || undefined,
    ...extra,
  });

  if (stroke.textMarkup) {
    const { kind, quads, overlapMode } = stroke.textMarkup;
    if (!TEXT_SHAPES.has(kind) || !Array.isArray(quads) || !quads.length || !quads.every(readable)) return [];
    const boxes = quads.map(([topLeft, topRight, bottomLeft]) => ({
      x: clamp(topLeft.xPct), y: clamp(topLeft.yPct),
      width: clamp(topRight.xPct) - clamp(topLeft.xPct), height: clamp(bottomLeft.yPct) - clamp(topLeft.yPct),
    }));
    const left = Math.min(...boxes.map((box) => box.x));
    const top = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.x + box.width));
    const bottom = Math.max(...boxes.map((box) => box.y + box.height));
    // Words up or down the side of the page: Walkthru says which way they read. The points start at the words' own
    // top left, as Plot reads them, and each line's corners go along for Survey.
    const turn = kind !== 'redact' && [90, 180, 270].includes(stroke.rotationDeg) ? stroke.rotationDeg : 0;
    return [base({
      shape: kind,
      points: cornersAlong({ x: left, y: top, width: right - left, height: bottom - top }, turn),
      rotationDeg: undefined,
      // The words under a redaction are what it hides.
      ...(kind === 'redact' ? { text: undefined } : {}),
      boxes,
      ...(turn ? { quads: boxes.map((box) => cornersAlong(box, turn)) } : {}),
      style: only({ opacity: solidness(stroke.color, stroke.opacity), blend: overlapMode }),
    })];
  }

  if (stroke.image) {
    const box = corners(stroke);
    if (!box) return [];
    return [base({
      shape: 'image', points: box, image: { ...stroke.image }, ...(stroke.audio ? { audio: { ...stroke.audio } } : {}),
      style: { opacity: finite(stroke.opacity) ? clamp(stroke.opacity) : 1 },
    })];
  }

  if (stroke.counter) {
    const pin = stroke.shape?.fillColor ?? '#ef4444';
    return [base({
      shape: 'counter',
      points: stroke.points.map(point),
      text: String(stroke.counter.displayNumber),
      color: plainColor(pin) ?? pin,
      counter: { ...stroke.counter, numberColor: plainColor(stroke.color) ?? '#ffffff' },
      style: { opacity: solidness(pin, stroke.shape?.fillOpacity) },
    })];
  }

  if (stroke.link) {
    const box = corners(stroke);
    if (!box) return [];
    const target = linkTarget(stroke.link, pageIdOf);
    const style = { ...lineLook(stroke), link: stroke.link.style ?? 'box' };
    // A page that isn't in the file can't be gone to: the box still shows.
    return [base(target ? { shape: 'link', points: box, link: target, style } : { shape: 'rectangle', points: box, style: lineLook(stroke) })];
  }

  if (stroke.text) {
    const words = stroke.text.value?.trim();
    const origin = stroke.points[0];
    if (!words || !origin) return [];
    const leader = stroke.geometry?.type === 'centerline' ? stroke.geometry.segments[1] : undefined;
    const callout = stroke.text.kind === 'callout' && leader?.length >= 2 && readable(leader);
    const box = corners(stroke);
    return [base({
      shape: callout ? 'callout' : 'text',
      points: (callout ? [...leader.slice(0, 2), origin] : [origin]).map(point),
      text: words,
      ...(box ? { box } : {}),
      style: textLook(stroke),
    })];
  }

  if (stroke.shape) {
    const { kind } = stroke.shape;
    if (stroke.points.length < (kind === 'polygon' ? 3 : 2)) return [];
    // A sticky note from Survey is a small square with a note there: it goes on as the sticky note it is (KAL-1055).
    const paper = stroke.shape.sticky && kind === 'rect' ? plainColor(stroke.shape.fillColor) : undefined;
    if (paper && stroke.points.length >= 4) {
      const box = stroke.points.slice(0, 4).map(point);
      return [base({ shape: 'text', points: [box[0]], box, text: stroke.note || '', note: undefined, color: '#000000', style: { fontSize: 12, opacity: 1, sticky: paper } })];
    }
    return [base({
      shape: stroke.lineStyle === 'cloud' ? 'cloud' : kind === 'rect' ? 'rectangle' : kind,
      // The outline a cloud follows; a cloud used to arrive as a box.
      ...(stroke.lineStyle === 'cloud' ? { outline: kind === 'rect' ? 'rectangle' : kind } : {}),
      points: stroke.points.map(point),
      ...(stroke.measure ? { measure: structuredClone(stroke.measure) } : {}),
      style: shapeLook(stroke),
    })];
  }

  const ink = only({ ...lineLook(stroke), highlighter: mark.kind === 'highlighter' || undefined });
  // What the eraser left is the edge of the ink, holes and all.
  if (stroke.geometry?.type === 'outline') {
    return stroke.geometry.polygons.flatMap((rings, index) => {
      const outer = rings?.[0];
      if (!outer || outer.length < 3 || !rings.every(readable)) return [];
      return [base({
        id: index ? `${mark.id}:outline:${index}` : mark.id,
        shape: 'polygon', points: outer.map(point), rings: rings.map((ring) => ring.map(point)),
        style: { ...ink, ink: true, fill: plainColor(stroke.color), fillOpacity: ink.opacity },
      })];
    });
  }
  const runs = stroke.geometry?.type === 'centerline' ? stroke.geometry.segments : [stroke.points];
  return runs.flatMap((run, index) => {
    if (!run?.length || !readable(run) || (run.length < 2 && runs.length > 1)) return [];
    // A tap of the pen is one point, drawn as a dot.
    const points = run.length === 1 ? [run[0], { ...run[0], xPct: run[0].xPct + (run[0].xPct > 0.5 ? -1e-5 : 1e-5) }] : run;
    const widths = runs.length === 1 && stroke.penWidths?.length === run.length ? [...stroke.penWidths] : undefined;
    return [base({
      id: index ? `${mark.id}:run:${index}` : mark.id,
      shape: 'pen', points: points.map(point),
      style: only({ ...ink, penType: stroke.penType && stroke.penType !== 'basic' ? stroke.penType : undefined, penWidths: widths }),
    })];
  });
}
