import type { XmlNode } from "./svg-xml.ts";
import { child, children, type VisioPart } from "./visio-read.ts";

type Point = { x: number; y: number };
type MapPoint = (x: number, y: number) => Point;
const identity: MapPoint = (x, y) => ({ x, y });
function cell(node: XmlNode | undefined, name: string): string | undefined {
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
type Ink = { points: Point[]; stroke: string | null; fill: string | null; weight: number };
type Label = { at: Point; text: string; angle: number };
type Picture = { at: Point; width: number; height: number; basisX: Point; basisY: Point; bytes: Uint8Array };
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
  }
  flush();
  return result;
}

const textOf = (node: XmlNode): string => node.text + node.children.map(textOf).join("");
export function visioGeometry(part: VisioPart, masters: readonly VisioPart[] = []) {
  const ink: Ink[] = [], labels: Label[] = [], pictures: Picture[] = [];
  const masterById = new Map(masters.map((master) => [master.id, master]));
  let shapeCount = 0;
  const walk = (shape: XmlNode, parent: MapPoint, inherit?: XmlNode, depth = 0) => {
    if (depth >= 64 || ++shapeCount > 20_000) throw new Error("Visio drawing exceeds the shape limit.");
    const master = masterById.get(shape.attrs.Master ?? "");
    const base = master ? child(master.contents, "Shapes")?.children[0] : inherit;
    const transform = child(shape, "XForm") ?? shape;
    const baseTransform = base && (child(base, "XForm") ?? base);
    const value = (name: string, fallback = 0) => inches(transform, name, inches(baseTransform, name, fallback));
    const width = value("Width"), height = value("Height");
    const locX = value("LocPinX", width / 2), locY = value("LocPinY", height / 2);
    const pinX = value("PinX", locX), pinY = value("PinY", locY);
    const angle = value("Angle");
    const c = Math.cos(angle), s = Math.sin(angle);
    const map: MapPoint = (x, y) => {
      const u = (x - locX) * (value("FlipX") ? -1 : 1), v = (y - locY) * (value("FlipY") ? -1 : 1);
      return parent(pinX + c * u - s * v, pinY + s * u + c * v);
    };
    const line = child(shape, "Line") ?? shape;
    const fill = child(shape, "Fill") ?? shape;
    const sections = (node: XmlNode) => node.children.filter((entry) => entry.attrs.Del !== "1" && (entry.attrs.N === "Geometry" || entry.name === "Geom"));
    const ownGeometry = sections(shape);
    const geometry = ownGeometry.length || !base ? ownGeometry : sections(base);
    const stroke = color(cell(line, "LineColor") ?? cell(base, "LineColor"), "#000000");
    const weight = Math.max(0, inches(line, "LineWeight", inches(base, "LineWeight", 0.01)));
    const lineShown = inches(line, "LinePattern", 1) !== 0;
    for (const section of geometry) {
      if (inches(section, "NoShow")) continue;
      for (const points of paths(section, width, height)) {
        ink.push({
          points: points.map(({ x, y }) => map(x, y)),
          stroke: inches(section, "NoLine") || !lineShown ? null : stroke,
          fill: inches(section, "NoFill") || inches(fill, "FillPattern", 1) === 0 ? null : color(cell(fill, "FillForegnd") ?? cell(base, "FillForegnd"), "#ffffff"),
          weight,
        });
      }
    }
    // Connector endpoints are in the parent coordinate space. Use them when
    // the file has no routed path for the shape.
    const endpoints = child(shape, "XForm1D") ?? shape;
    if (!geometry.length && lineShown && ["BeginX", "BeginY", "EndX", "EndY"].every((name) => cell(endpoints, name) !== undefined)) {
      ink.push({
        points: [parent(inches(endpoints, "BeginX"), inches(endpoints, "BeginY")), parent(inches(endpoints, "EndX"), inches(endpoints, "EndY"))],
        stroke,
        fill: null,
        weight,
      });
    }
    const text = child(shape, "Text") ?? (base && child(base, "Text"));
    const at = map(0, 0), right = map(1, 0);
    const rotation = Math.atan2(right.y - at.y, right.x - at.x);
    if (text && textOf(text).trim()) {
      const textTransform = child(shape, "TextXForm") ?? shape;
      labels.push({ at: map(inches(textTransform, "TxtPinX", width / 2), inches(textTransform, "TxtPinY", height / 2)), text: textOf(text).trim(), angle: rotation + inches(textTransform, "TxtAngle") });
    }
    const imageRef = child(child(shape, "ForeignData") ?? shape, "Rel")?.attrs["r:id"];
    const bytes = imageRef && part.image(imageRef);
    if (bytes) {
      const up = map(0, 1);
      pictures.push({
        at, width, height, bytes,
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
  for (const shape of children(child(part.contents, "Shapes") ?? part.contents, "Shape")) walk(shape, identity);
  return { ink, labels, pictures };
}
