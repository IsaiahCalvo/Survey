import type { XmlNode } from "./svg-xml.ts";
import { child, children, type VisioPart } from "./visio-read.ts";

export type Point = { x: number; y: number };
type MapPoint = (x: number, y: number) => Point;
export const identity: MapPoint = (x, y) => ({ x, y });
export function cell(node: XmlNode | undefined, name: string): string | undefined {
  if (!node) return undefined;
  return node.children.find((entry) => entry.name === "Cell" && entry.attrs.N === name)?.attrs.V
    ?? child(node, name)?.text.trim();
}
const bounded = (value: number) => Number.isFinite(value) && Math.abs(value) <= 1e6;
const MAX_PATH_POINTS = 10_000;

export function inches(node: XmlNode | undefined, name: string, fallback = 0): number {
  const raw = cell(node, name);
  const number = raw ? Number(raw) : NaN;
  return bounded(number) ? number : fallback;
}
/** `shape` counts the shapes: Visio fills all the paths of one shape together, so a path inside another is a hole. */
export type Ink = {
  points: Point[]; stroke: string | null; fill: string | null; weight: number; dash: readonly number[]; shape: number;
  /** How solid the line and the fill are, 0 to 1; solid when left out. */
  strokeAlpha?: number; fillAlpha?: number;
  /** Lines drawn over the fill, for Visio's hatched fills: their slopes in degrees, how far apart in inches, and their colour. */
  hatch?: { angles: readonly number[]; gap: number; color: string };
};
/** `at` and `angle` place the words' own pin; `middle`, `width` and `height` are the box they sit in, in inches. */
export type Label = {
  at: Point; text: string; angle: number; middle: Point; width: number; height: number; size: number; color: string;
  bold: boolean; italic: boolean; across: "left" | "center" | "right"; down: "top" | "middle" | "bottom"; shape: number;
};
type Picture = { at: Point; width: number; height: number; basisX: Point; basisY: Point; bytes: Uint8Array; shape: number };
const color = (value: string | undefined, fallback: string) => /^#[0-9a-f]{6}$/i.test(value ?? "") ? value! : value === "0" ? "#000000" : value === "1" ? "#ffffff" : fallback;

function arc(start: Point, end: Point, through: Point, angle = 0, ratio = 1): Point[] {
  const c = Math.cos(angle), s = Math.sin(angle);
  const into = ({ x, y }: Point) => ({ x: c * x + s * y, y: (-s * x + c * y) * ratio });
  const a = into(start), b = into(through), d = into(end);
  const bx = b.x - a.x, by = b.y - a.y, dx = d.x - a.x, dy = d.y - a.y;
  const det = 2 * (bx * dy - by * dx);
  if (Math.abs(det) < 1e-9 || ratio < 1e-6) return [end];
  const bb = bx * bx + by * by, dd = dx * dx + dy * dy;
  const x = (dy * bb - by * dd) / det, y = (bx * dd - dx * bb) / det;
  const first = Math.atan2(-y, -x);
  const turn = (p: Point) => (Math.atan2(p.y - a.y - y, p.x - a.x - x) - first + Math.PI * 4) % (Math.PI * 2);
  const last = turn(d);
  const sweep = turn(b) < last ? last : last - 2 * Math.PI;
  const radius = Math.hypot(x, y);
  const count = Math.max(2, Math.ceil(Math.abs(sweep) * 12));
  return Array.from({ length: count }, (_, i) => {
    if (i === count - 1) return end;
    const t = first + sweep * (i + 1) / count;
    const px = a.x + x + radius * Math.cos(t);
    const py = (a.y + y + radius * Math.sin(t)) / ratio;
    return { x: c * px - s * py, y: s * px + c * py };
  });
}

/**
 * A NURBSTo row's curve. Its E cell holds NURBS(last knot, degree, x kind, y kind, then x, y, knot and weight of each
 * point between the ends); A, B, C and D hold the knot before the last, the end's weight, the first knot and its weight.
 */
function nurbs(row: XmlNode, start: Point, end: Point, width: number, height: number): Point[] {
  const list = /^NURBS\((.*)\)$/i.exec(row.children.find((entry) => entry.attrs.N === "E")?.attrs.V ?? "")?.[1]?.split(",").map(Number) ?? [];
  const [lastKnot, degree, xKind, yKind, ...rest] = list;
  if (list.length < 8 || !list.every(bounded) || !Number.isInteger(degree) || degree! < 1 || degree! > 25 || rest.length > MAX_PATH_POINTS) return [end];
  const points = [{ ...start, w: inches(row, "D", 1) }];
  const knots = [inches(row, "C")];
  for (let i = 0; i + 3 < rest.length; i += 4) {
    points.push({ x: rest[i]! * (xKind === 0 ? width : 1), y: rest[i + 1]! * (yKind === 0 ? height : 1), w: rest[i + 3]! });
    knots.push(rest[i + 2]!);
  }
  points.push({ ...end, w: inches(row, "B", 1) });
  knots.push(inches(row, "A"), lastKnot!);
  const p = degree!, need = points.length + p + 1;
  while (knots.length < need) knots.push(lastKnot!);
  if (points.length <= p || knots.some((knot, i) => i > 0 && knot < knots[i - 1]!)) return [end];
  const from = knots[p]!, to = knots[points.length]!;
  if (!(to > from)) return [end];
  const steps = Math.min(400, 12 * (points.length - 1));
  return Array.from({ length: steps }, (_, i) => {
    if (i === steps - 1) return end;
    const t = from + (to - from) * (i + 1) / steps;
    let k = p;
    while (k < points.length - 1 && t >= knots[k + 1]!) k++;
    // De Boor, on points multiplied by their weights.
    const d = Array.from({ length: p + 1 }, (_, j) => { const { x, y, w } = points[j + k - p]!; return { x: x * w, y: y * w, w }; });
    for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) {
      const low = knots[j + k - p]!, high = knots[j + 1 + k - r]!;
      const a = high > low ? (t - low) / (high - low) : 0;
      const q = d[j - 1]!, n = d[j]!;
      d[j] = { x: (1 - a) * q.x + a * n.x, y: (1 - a) * q.y + a * n.y, w: (1 - a) * q.w + a * n.w };
    }
    const { x, y, w } = d[p]!;
    return Math.abs(w) < 1e-12 ? end : { x: x / w, y: y / w };
  });
}

/** Rows or cells of a shape over those of the stencil shape it came from: a file saves only what differs. */
function over(own: XmlNode, base: XmlNode | undefined, key: (node: XmlNode) => string): XmlNode {
  if (!base) return own;
  const mine = new Map(own.children.map((entry) => [key(entry), entry]));
  const kept = base.children.map((entry) => {
    const change = mine.get(key(entry));
    mine.delete(key(entry));
    return !change ? entry : change.name === "Row" ? over(change, entry, (node) => `${node.name} ${node.attrs.N ?? ""}`) : change;
  });
  return { ...own, attrs: { ...base.attrs, ...own.attrs }, children: [...kept, ...mine.values()] };
}

/** A shape's paths: its own, over those of its stencil shape. The old .vsx format always saves them whole. */
function geometrySections(shape: XmlNode, base: XmlNode | undefined): XmlNode[] {
  const sections = (node: XmlNode) => node.children.filter((entry) => (entry.attrs.N === "Geometry" || entry.name === "Geom"));
  const own = sections(shape), from = base ? sections(base) : [];
  const live = (entry: XmlNode) => entry.attrs.Del !== "1";
  if (!own.length) return from.filter(live);
  if (own.some((entry) => entry.name === "Geom" || entry.attrs.IX === undefined)) return own.filter(live);
  const mine = new Map(own.map((entry) => [entry.attrs.IX, entry]));
  const rowKey = (node: XmlNode) => node.name === "Row" ? `Row ${node.attrs.IX ?? ""}` : `${node.name} ${node.attrs.N ?? ""}`;
  const merged = from.map((entry) => {
    const change = mine.get(entry.attrs.IX);
    mine.delete(entry.attrs.IX);
    return change ? over(change, entry, rowKey) : entry;
  });
  const inOrder = (entry: XmlNode): XmlNode => ({ ...entry, children: [...entry.children].sort((a, b) => Number(a.name === "Row" ? a.attrs.IX ?? 0 : -1) - Number(b.name === "Row" ? b.attrs.IX ?? 0 : -1)) });
  return [...merged.map(inOrder), ...mine.values()].filter(live);
}

function paths(section: XmlNode, width: number, height: number): Point[][] {
  const result: Point[][] = [];
  let points: Point[] = [];
  const append = (...next: Point[]) => {
    if (points.length + next.length > MAX_PATH_POINTS) throw new Error("A Visio path exceeds 10,000 points.");
    points.push(...next);
  };
  const flush = () => { if (points.length > 1) result.push(points); points = []; };
  for (const row of section.children) {
    if (row.attrs.Del === "1") continue;
    const kind = row.attrs.T ?? row.name;
    const end = { x: inches(row, "X"), y: inches(row, "Y") };
    const start = points.at(-1);
    if (kind === "MoveTo" || kind === "RelMoveTo") {
      flush();
      append(kind === "RelMoveTo" ? { x: end.x * width, y: end.y * height } : end);
    } else if (kind === "Ellipse") {
      flush();
      const a = inches(row, "A") - end.x, b = inches(row, "B") - end.y;
      const c = inches(row, "C") - end.x, d = inches(row, "D") - end.y;
      result.push(Array.from({ length: 73 }, (_, i) => {
        const t = i * Math.PI / 36;
        return { x: end.x + a * Math.cos(t) + c * Math.sin(t), y: end.y + b * Math.cos(t) + d * Math.sin(t) };
      }));
    } else if (kind === "ArcTo" && start) {
      const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy) || 1;
      const height = inches(row, "A");
      append(...arc(start, end, { x: (start.x + end.x) / 2 - dy * height / length, y: (start.y + end.y) / 2 + dx * height / length }));
    } else if (kind === "EllipticalArcTo" && start) {
      append(...arc(start, end, { x: inches(row, "A"), y: inches(row, "B") }, inches(row, "C"), inches(row, "D", 1)));
    } else if (kind === "NURBSTo" && start) {
      append(...nurbs(row, start, end, width, height));
    } else if (kind === "LineTo" || kind === "PolylineTo" || kind === "NURBSTo") {
      const formula = row.children.find((entry) => entry.attrs.N === "A")?.attrs.F ?? cell(row, "A");
      if (kind === "PolylineTo" && /^POLYLINE\(/i.test(formula ?? "")) {
        const [xType, yType, ...coords] = formula!.slice(9, -1).split(",", MAX_PATH_POINTS * 2 + 3).map(Number);
        if (coords.length > MAX_PATH_POINTS * 2) throw new Error("A Visio path exceeds 10,000 points.");
        for (let i = 0; i + 1 < coords.length; i += 2) {
          if (!bounded(coords[i]!) || !bounded(coords[i + 1]!)) continue;
          const x = coords[i]! * (xType === 0 ? width : 1), y = coords[i + 1]! * (yType === 0 ? height : 1);
          if (bounded(x) && bounded(y)) append({ x, y });
        }
      }
      append(end);
    } else if (kind === "RelLineTo") append({ x: end.x * width, y: end.y * height });
    // Visio 2013 and later save curves as shares of the shape's box.
    else if ((kind === "RelCubBezTo" || kind === "RelQuadBezTo") && start) {
      const share = (x: string, y: string): Point => ({ x: inches(row, x) * width, y: inches(row, y) * height });
      const to = share("X", "Y"), a = share("A", "B"), b = share("C", "D");
      const quad = kind === "RelQuadBezTo";
      append(...Array.from({ length: 12 }, (_, i) => {
        const t = (i + 1) / 12, u = 1 - t;
        const mix = (p: number, q: number, r: number, s: number) => (quad ? u * u * p + 2 * u * t * q + t * t * s : u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * s);
        return { x: mix(start.x, a.x, b.x, to.x), y: mix(start.y, a.y, b.y, to.y) };
      }));
    } else if (kind === "RelEllipticalArcTo" && start) {
      append(...arc(start, { x: end.x * width, y: end.y * height }, { x: inches(row, "A") * width, y: inches(row, "B") * height }, inches(row, "C"), inches(row, "D", 1)));
    }
  }
  flush();
  return result;
}

const textOf = (node: XmlNode): string => node.text + node.children.map(textOf).join("");
/** Visio's line patterns, in widths of the line. */
const DASHES: Readonly<Record<number, readonly number[]>> = {
  2: [6, 3], 3: [1, 3], 4: [6, 3, 1, 3], 5: [6, 3, 1, 3, 1, 3], 6: [6, 3, 6, 3, 1, 3], 7: [14, 2, 6, 2], 8: [14, 2, 6, 2, 6, 2],
  9: [3, 2], 10: [1, 2], 11: [3, 2, 1, 2], 12: [3, 2, 1, 2, 1, 2], 13: [3, 2, 3, 2, 1, 2], 14: [7, 2, 3, 2], 15: [7, 2, 3, 2, 3, 2],
  16: [11, 5], 17: [1, 5], 18: [11, 5, 1, 5], 19: [11, 5, 1, 5, 1, 5], 20: [11, 5, 11, 5, 1, 5], 21: [27, 5, 11, 5], 22: [27, 5, 11, 5, 11, 5], 23: [2, 2],
};
/** How long an arrow at a line's end is for each of Visio's seven sizes, in inches, before the line's own width is added. */
const END_LENGTHS = [0.03, 0.045, 0.06, 0.09, 0.11, 0.17, 0.23];
type EndFill = "line" | "hollow" | null;
/** One outline of a line's end: pairs of how far back from the tip and how far to the side, in arrow lengths. */
type EndPath = readonly [fill: EndFill, points: ReadonlyArray<readonly [back: number, side: number]>];

const ring = (fill: EndFill, back: number, radius: number): EndPath => [
  fill, Array.from({ length: 25 }, (_, i) => [back + radius * Math.cos(i * Math.PI / 12), radius * Math.sin(i * Math.PI / 12)] as const),
];
const arrow = (fill: EndFill, length = 1, half = 0.4, back = 0): EndPath => [fill, [[back, 0], [back + length, -half], [back + length, half], [back, 0]]];
const square = (fill: EndFill, half: number): EndPath => [fill, [[-half, -half], [half, -half], [half, half], [-half, half], [-half, -half]]];
const bar = (back: number): EndPath => [null, [[back, -0.5], [back, 0.5]]];
const OPEN: EndPath = [null, [[1, -0.4], [0, 0], [1, 0.4]]];
const BARBED: EndPath = ["line", [[0, 0], [1, -0.4], [0.65, 0], [1, 0.4], [0, 0]]];
const CROWS_FOOT: EndPath = [null, [[0, -0.5], [1, 0], [0, 0.5]]];
/** Visio's numbered line ends that are not the plain filled arrow. */
const LINE_ENDS: Readonly<Record<number, readonly EndPath[]>> = {
  1: [OPEN], 3: [OPEN], 12: [OPEN], 43: [OPEN], 44: [OPEN], 45: [OPEN],
  2: [arrow("line", 0.5, 0.5)], 13: [arrow("line", 1.4)],
  7: [BARBED], 8: [BARBED], 19: [BARBED],
  9: [[null, [[-0.5, -0.5], [0.5, 0.5]]]], 23: [[null, [[0.9, 0.5], [1.7, -0.5]]]],
  10: [ring("line", 0, 0.35)], 11: [square("line", 0.33)], 20: [ring("hollow", 0, 0.45)], 21: [square("hollow", 0.45)],
  14: [arrow("hollow", 1.6, 0.5)], 15: [arrow("hollow", 0.5, 0.5)], 16: [arrow("hollow")], 17: [arrow("hollow")], 18: [arrow("hollow")],
  22: [["hollow", [[0, 0], [1.1, -0.5], [2.2, 0], [1.1, 0.5], [0, 0]]]],
  24: [bar(1)], 25: [bar(0.7), bar(1)], 26: [bar(0.6), bar(1.1)],
  27: [CROWS_FOOT], 28: [CROWS_FOOT, bar(1.2)], 29: [CROWS_FOOT, ring("hollow", 1.45, 0.45)], 30: [bar(0.4), ring("hollow", 1.4, 0.45)],
  ...Object.fromEntries([31, 32, 33, 34, 41].map((kind) => [kind, [ring("hollow", 0.45, 0.45)]])),
  ...Object.fromEntries([35, 36, 37, 38, 42].map((kind) => [kind, [ring("line", 0.45, 0.45)]])),
  39: [arrow("line"), arrow("line", 1, 0.4, 0.8)], 40: [arrow("line"), arrow("line", 1, 0.4, 0.8)],
};

/** The outlines Visio draws at the start of `path` for its line end `kind`. */
function lineEnd(kind: number, size: number, path: readonly Point[], weight: number): { points: Point[]; fill: EndFill }[] {
  const tip = path[0], length = (END_LENGTHS[Math.round(size)] ?? 0.06) + weight * 2;
  // Look back along the line as far as the end reaches, so an end on a curve points along the curve.
  const behind = tip && (path.find((point) => Math.hypot(point.x - tip.x, point.y - tip.y) >= length) ?? path.at(-1));
  const far = tip && behind ? Math.hypot(behind.x - tip.x, behind.y - tip.y) : 0;
  if (!tip || !behind || far < 1e-6) return [];
  const x = (behind.x - tip.x) / far * length, y = (behind.y - tip.y) / far * length;
  return (LINE_ENDS[kind] ?? [arrow("line")]).map(([fill, points]) => ({
    fill, points: points.map(([back, side]) => ({ x: tip.x + x * back - y * side, y: tip.y + y * back + x * side })),
  }));
}

/** Visio's hatched fills: the slopes of their lines, and how far apart they lie. */
const HATCHES: Readonly<Record<number, readonly [angles: readonly number[], gap: number]>> = {
  2: [[45], 0.1], 3: [[0, 90], 0.1], 4: [[45, 135], 0.1], 5: [[135], 0.1], 6: [[0], 0.1], 7: [[90], 0.1], 8: [[0, 90], 0.06], 9: [[45, 135], 0.06],
  10: [[0, 90], 0.05], 11: [[45], 0.05], 12: [[45, 135], 0.05], 13: [[0], 0.05], 14: [[90], 0.05], 15: [[135], 0.05], 16: [[45], 0.05],
  17: [[0, 90], 0.03], 18: [[45, 135], 0.03], 19: [[0], 0.03], 20: [[90], 0.03], 21: [[135], 0.03], 22: [[45], 0.03], 23: [[45, 135], 0.03], 24: [[0, 90], 0.03],
};
/** Halfway between two colours: what a fill that runs from one to the other is painted in. */
const between = (a: string, b: string) => `#${[1, 3, 5].map((at) => Math.round((parseInt(a.slice(at, at + 2), 16) + parseInt(b.slice(at, at + 2), 16)) / 2).toString(16).padStart(2, "0")).join("")}`;

/** `points` with each corner between two straight runs rounded, as Visio's Rounding cell asks. */
function rounded(points: Point[], radius: number): Point[] {
  const first = points[0], last = points.at(-1);
  if (!(radius > 0) || !first || !last || points.length < 3) return points;
  const closed = Math.hypot(first.x - last.x, first.y - last.y) < 1e-6;
  const ring = closed ? points.slice(0, -1) : points;
  const out: Point[] = [];
  ring.forEach((corner, i) => {
    const before = ring[i - 1] ?? (closed ? ring.at(-1) : undefined), after = ring[i + 1] ?? (closed ? ring[0] : undefined);
    const a = before && Math.hypot(before.x - corner.x, before.y - corner.y), b = after && Math.hypot(after.x - corner.x, after.y - corner.y);
    if (!before || !after || !a || !b) { out.push(corner); return; }
    const inX = (before.x - corner.x) / a, inY = (before.y - corner.y) / a, outX = (after.x - corner.x) / b, outY = (after.y - corner.y) / b;
    const half = Math.acos(Math.max(-1, Math.min(1, inX * outX + inY * outY))) / 2;
    // A bend this slight is a curve's own step, not a corner.
    if (half > Math.PI / 2 - 0.09 || half < 0.02) { out.push(corner); return; }
    const reach = Math.min(radius / Math.tan(half), a / 2, b / 2), k = 4 / 3 * Math.tan((Math.PI - 2 * half) / 4) * Math.tan(half);
    const from = { x: corner.x + inX * reach, y: corner.y + inY * reach }, to = { x: corner.x + outX * reach, y: corner.y + outY * reach };
    const c1 = { x: from.x - inX * reach * k, y: from.y - inY * reach * k }, c2 = { x: to.x - outX * reach * k, y: to.y - outY * reach * k };
    for (let step = 0; step <= 8; step++) {
      const t = step / 8, u = 1 - t;
      const mix = (p: number, q: number, r: number, z: number) => u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * z;
      out.push({ x: mix(from.x, c1.x, c2.x, to.x), y: mix(from.y, c1.y, c2.y, to.y) });
    }
  });
  return closed && out[0] ? [...out, out[0]] : out;
}
type StyleKind = "LineStyle" | "FillStyle" | "TextStyle";

/** Real inches a drawing at 1/8" = 1'-0" covers with each inch of its paper: 96. One when it has no scale. */
export function visioScale(settings: XmlNode | undefined): number {
  const drawing = inches(settings, "DrawingScale", 1), page = inches(settings, "PageScale", 1);
  return drawing > 0 && page > 0 ? drawing / page : 1;
}

export function visioGeometry(part: VisioPart, masters: readonly VisioPart[] = []) {
  const ink: Ink[] = [], labels: Label[] = [], ports: Point[] = [], pictures: Picture[] = [];
  const masterById = new Map(masters.map((master) => [master.id, master]));
  // A scaled drawing keeps real sizes; its paper, its lines and its words don't grow with them.
  const paper = 1 / visioScale(part.settings);
  const onPaper: MapPoint = (x, y) => ({ x: x * paper, y: y * paper });
  const layers = part.settings?.children.find((entry) => entry.name === "Section" && entry.attrs.N === "Layer");
  const hidden = new Set(layers ? children(layers, "Row").filter((row) => cell(row, "Visible") === "0").map((row) => row.attrs.IX ?? "") : []);
  const shows = (node: XmlNode): boolean => {
    const member = (cell(node, "LayerMember") ?? "").split(";").map((id) => id.trim()).filter(Boolean);
    return !hidden.size || !member.length || member.some((id) => !hidden.has(id));
  };
  let shapeCount = 0;
  const walk = (shape: XmlNode, parent: MapPoint, inherit?: XmlNode, depth = 0) => {
    if (depth >= 64 || ++shapeCount > 20_000) throw new Error("Visio drawing exceeds the shape limit.");
    if (!shows(shape)) return;
    const number = shapeCount;
    const master = masterById.get(shape.attrs.Master ?? "");
    const base = master ? child(master.contents, "Shapes")?.children[0] : inherit;
    const transform = child(shape, "XForm") ?? shape;
    const baseTransform = base && (child(base, "XForm") ?? base);
    const value = (name: string, fallback = 0) => inches(transform, name, inches(baseTransform, name, fallback));
    /** The shape, the stencil shape it came from, then its style sheet and the ones that builds on. */
    const sources = (kind: StyleKind, wrap: string): XmlNode[] => {
      const found = [child(shape, wrap) ?? shape, ...(base ? [child(base, wrap) ?? base] : [])];
      let id = shape.attrs[kind] ?? base?.attrs[kind];
      for (let step = 0; id !== undefined && step < 16; step++) {
        const sheet = part.styles?.get(id);
        if (!sheet) break;
        found.push(child(sheet, wrap) ?? sheet);
        id = sheet.attrs[kind];
      }
      return found;
    };
    const first = (nodes: readonly XmlNode[], name: string, takes: (value: string) => boolean): string | undefined => {
      for (const node of nodes) {
        const found = cell(node, name);
        if (found !== undefined && takes(found)) return found;
      }
      return undefined;
    };
    const isNumber = (text: string) => text.trim() !== "" && bounded(Number(text));
    const isColor = (text: string) => /^#[0-9a-f]{6}$/i.test(text) || text === "0" || text === "1";
    const numberOf = (nodes: readonly XmlNode[], name: string, fallback: number) => Number(first(nodes, name, isNumber) ?? fallback);
    const lines = sources("LineStyle", "Line"), fills = sources("FillStyle", "Fill"), words = sources("TextStyle", "TextBlock");
    const rowOf = (name: string, old: string) => sources("TextStyle", old).flatMap((node) => {
      const section = node.children.find((entry) => entry.name === "Section" && entry.attrs.N === name);
      const row = section ? children(section, "Row")[0] : node;
      return row ? [row] : [];
    });
    const width = value("Width"), height = value("Height");
    const locX = value("LocPinX", width / 2), locY = value("LocPinY", height / 2);
    const pinX = value("PinX", locX), pinY = value("PinY", locY);
    const angle = value("Angle");
    const c = Math.cos(angle), s = Math.sin(angle);
    const map: MapPoint = (x, y) => {
      const u = (x - locX) * (value("FlipX") ? -1 : 1), v = (y - locY) * (value("FlipY") ? -1 : 1);
      return parent(pinX + c * u - s * v, pinY + s * u + c * v);
    };
    const linePattern = numberOf(lines, "LinePattern", 1);
    const stroke = linePattern === 0 || numberOf(lines, "LineColorTrans", 0) >= 1 ? null : color(first(lines, "LineColor", isColor), "#000000");
    const share = (nodes: readonly XmlNode[], name: string) => 1 - Math.min(1, Math.max(0, numberOf(nodes, name, 0)));
    const fillPattern = numberOf(fills, "FillPattern", 1), hatched = HATCHES[fillPattern];
    const front = color(first(fills, "FillForegnd", isColor), "#ffffff"), under = color(first(fills, "FillBkgnd", isColor), "#ffffff");
    const fillAlpha = share(fills, hatched ? "FillBkgndTrans" : "FillForegndTrans"), strokeAlpha = share(lines, "LineColorTrans");
    const fill = fillPattern === 0 || fillAlpha <= 0 && !hatched ? null : hatched ? under : fillPattern > 24 ? between(front, under) : front;
    const hatch = hatched && fill ? { angles: hatched[0], gap: hatched[1], color: front } : undefined;
    const rounding = numberOf(lines, "Rounding", 0) * paper;
    const weight = Math.max(0, numberOf(lines, "LineWeight", 0.01));
    const begin = numberOf(lines, "BeginArrow", 0), finish = numberOf(lines, "EndArrow", 0);
    const ends: Ink[] = [];
    const drawInk = (points: Point[], stroke: string | null, fill: string | null) => {
      ink.push({
        points: rounded(points, rounding), stroke, fill, weight, dash: DASHES[linePattern] ?? [], shape: number, strokeAlpha, fillAlpha,
        ...(fill && hatch ? { hatch } : {}),
      });
      const [first, last] = [points[0], points.at(-1)];
      // Only a line has ends; Visio draws none on a closed outline.
      if (!stroke || !first || !last || Math.hypot(last.x - first.x, last.y - first.y) < 1e-6) return;
      for (const [kind, size, path] of [[begin, "BeginArrowSize", points], [finish, "EndArrowSize", [...points].reverse()]] as const) {
        if (!(kind > 0)) continue;
        for (const end of lineEnd(kind, numberOf(lines, size, 2), path, weight)) {
          // An end counts as a shape of its own, just after the line it sits on: painted over it, never a hole in it.
          ends.push({
            points: end.points, stroke, fill: end.fill === "line" ? stroke : end.fill && "#ffffff",
            weight: Math.min(weight, 0.015), dash: [], strokeAlpha, fillAlpha: strokeAlpha, shape: number + (ends.length + 1) / 100_000,
          });
        }
      }
    };
    const geometry = geometrySections(shape, base);
    for (const section of geometry) {
      if (inches(section, "NoShow")) continue;
      for (const points of paths(section, width, height)) {
        drawInk(points.map(({ x, y }) => map(x, y)), inches(section, "NoLine") ? null : stroke, inches(section, "NoFill") ? null : fill);
      }
    }
    // A connector saved with no path of its own runs straight between its ends, which are in its parent's space.
    const endpoints = child(shape, "XForm1D") ?? shape;
    if (!geometry.length && ["BeginX", "BeginY", "EndX", "EndY"].every((name) => cell(endpoints, name) !== undefined)) {
      drawInk([parent(inches(endpoints, "BeginX"), inches(endpoints, "BeginY")), parent(inches(endpoints, "EndX"), inches(endpoints, "EndY"))], stroke, null);
    }
    ink.push(...ends);
    for (const section of (base ? [...base.children, ...shape.children] : shape.children)) {
      if (section.name === "Connection") ports.push(map(inches(section, "X"), inches(section, "Y")));
      if (section.attrs.N === "Connection") {
        for (const row of children(section, "Row")) if (row.attrs.Del !== "1") ports.push(map(inches(row, "X"), inches(row, "Y")));
      }
    }
    const text = child(shape, "Text") ?? (base && child(base, "Text"));
    const at = map(0, 0), right = map(1, 0);
    const rotation = Math.atan2(right.y - at.y, right.x - at.x);
    if (text && textOf(text).trim() && !numberOf([shape, ...(base ? [base] : [])], "HideText", 0)) {
      const own = [child(shape, "TextXForm") ?? shape, ...(base ? [child(base, "TextXForm") ?? base] : [])];
      const boxW = numberOf(own, "TxtWidth", width), boxH = numberOf(own, "TxtHeight", height);
      const txtX = numberOf(own, "TxtPinX", width / 2), txtY = numberOf(own, "TxtPinY", height / 2);
      const turn = numberOf(own, "TxtAngle", 0);
      const offX = boxW / 2 - numberOf(own, "TxtLocPinX", boxW / 2), offY = boxH / 2 - numberOf(own, "TxtLocPinY", boxH / 2);
      const characters = rowOf("Character", "Char"), paragraphs = rowOf("Paragraph", "Para");
      const style = numberOf(characters, "Style", 0);
      const margin = (name: string) => Math.max(0, numberOf(words, name, 0));
      const left = margin("LeftMargin"), rightGap = margin("RightMargin"), topGap = margin("TopMargin"), bottomGap = margin("BottomMargin");
      const spin = (x: number, y: number): Point => ({ x: txtX + Math.cos(turn) * x - Math.sin(turn) * y, y: txtY + Math.sin(turn) * x + Math.cos(turn) * y });
      const inner = spin(offX, offY);
      const middle = map(inner.x, inner.y), way = rotation + turn;
      const shiftX = (left - rightGap) / 2, shiftY = (bottomGap - topGap) / 2;
      const size = numberOf(characters, "Size", 1 / 6);
      labels.push({
        at: map(txtX, txtY), text: textOf(text).trim(), angle: way,
        middle: { x: middle.x + shiftX * Math.cos(way) - shiftY * Math.sin(way), y: middle.y + shiftX * Math.sin(way) + shiftY * Math.cos(way) },
        width: Math.max(0, boxW * paper - left - rightGap), height: Math.max(0, boxH * paper - topGap - bottomGap),
        size: size > 0 && size <= 20 ? size : 1 / 6,
        color: color(first(characters, "Color", isColor), "#000000"), bold: (style & 1) === 1, italic: (style & 2) === 2,
        across: (["left", "center", "right"] as const)[numberOf(paragraphs, "HorzAlign", 1)] ?? "left",
        down: (["top", "middle", "bottom"] as const)[numberOf(words, "VerticalAlign", 1)] ?? "middle",
        shape: number,
      });
    }
    const imageRef = child(child(shape, "ForeignData") ?? shape, "Rel")?.attrs["r:id"];
    const bytes = imageRef && part.image(imageRef);
    if (bytes) {
      const up = map(0, 1);
      pictures.push({
        at, width, height, bytes, shape: number,
        basisX: { x: right.x - at.x, y: right.y - at.y },
        basisY: { x: up.x - at.x, y: up.y - at.y },
      });
    }
    const baseShapes = base ? children(child(base, "Shapes") ?? base, "Shape") : [];
    const ownShapes = children(child(shape, "Shapes") ?? shape, "Shape");
    if (ownShapes.length) for (const nested of ownShapes) walk(nested, map, baseShapes.find((entry) => entry.attrs.ID === nested.attrs.MasterShape), depth + 1);
    // Master geometry may be inherited once. Disallow recursive master references.
    else for (const nested of baseShapes) if (!nested.attrs.Master) walk(nested, map, undefined, depth + 1);
  };
  for (const shape of children(child(part.contents, "Shapes") ?? part.contents, "Shape")) walk(shape, onPaper);
  return { ink, labels, ports, pictures };
}
