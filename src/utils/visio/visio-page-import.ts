import {
  PDFDocument, PDFName, PDFNumber, PDFOperator, PDFOperatorNames, PDFString, StandardFonts, clip, closePath, concatTransformationMatrix, endPath, fill, lineTo, moveTo,
  popGraphicsState, pushGraphicsState, rgb, setGraphicsState, setDashPattern, setFillingColor, setLineWidth, setStrokingColor, stroke, type PDFFont, type PDFPage,
} from "pdf-lib";
import { inches, visioGeometry, visioScale, type Ink, type Label } from "./visio-geometry.ts";
import type { VisioPart } from "./visio-read.ts";
import { type AnyScriptWords, anyScriptWords } from "../anyScriptWords.ts";
import { linePieces } from "../linePieces.js";

/** The paper, in inches. A drawing with a scale keeps its page in real sizes (an 11x17 plan at 1/8" is 136 ft wide). */
export function visioPageSize(part: VisioPart) {
  const scale = visioScale(part.settings);
  const width = inches(part.settings, "PageWidth") / scale;
  const height = inches(part.settings, "PageHeight") / scale;
  if (!(width > 0 && height > 0 && width <= 200 && height <= 200)) {
    throw new Error(`Visio page "${part.name}" needs valid paper dimensions up to 200 inches.`);
  }
  return { width, height };
}

const color = (value: string) => rgb(...([1, 3, 5].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255) as [number, number, number]));

/** The lines of a hatched fill over the box round `paths`; the caller clips them to the shape. */
function hatchLines(paths: readonly Ink[], hatch: NonNullable<Ink["hatch"]>): [number, number, number, number][] {
  const xs = paths.flatMap((path) => path.points.map((point) => point.x * 72)), ys = paths.flatMap((path) => path.points.map((point) => point.y * 72));
  const span = (list: readonly number[]) => list.reduce(([low, high], value) => [Math.min(low, value), Math.max(high, value)] as const, [Infinity, -Infinity] as const);
  const [left, right] = span(xs), [bottom, top] = span(ys);
  const middle = { x: (left + right) / 2, y: (bottom + top) / 2 }, reach = Math.hypot(right - left, top - bottom) / 2;
  // A huge shape gets lines further apart, so a site plan's fill can't run to a million of them.
  const gap = Math.max(hatch.gap * 72, reach / 1000);
  return hatch.angles.flatMap((angle) => {
    const c = Math.cos(angle * Math.PI / 180), s = Math.sin(angle * Math.PI / 180), out: [number, number, number, number][] = [];
    for (let at = -Math.floor(reach / gap) * gap; at <= reach; at += gap) {
      const x = middle.x - s * at, y = middle.y + c * at;
      out.push([x - c * reach, y - s * reach, x + c * reach, y + s * reach]);
    }
    return out;
  });
}

type Fonts = { of: (label: Label) => PDFFont; words: AnyScriptWords };

/** A label's lines, broken where a browser breaks them when they are wider than its box. */
function linesOf(text: string, room: number, widthOf: (line: string) => number): string[] {
  return text.split(/\r\n|[\r\n\u2028\u2029]/).flatMap((line) => {
    // A little over still fits: Helvetica runs wider than the fonts most drawings use.
    if (room <= 0 || widthOf(line) <= room * 1.12) return [line];
    const out: string[] = [];
    let now = "";
    for (const piece of linePieces(line)) {
      if (now && widthOf((now + piece).trimEnd()) > room) {
        out.push(now.trimEnd());
        now = "";
      }
      now += piece;
    }
    return [...out, now.trimEnd()];
  });
}

function drawLabel(page: PDFPage, label: Label, fonts: Fonts): void {
  const font = fonts.of(label);
  const size = label.size * 72;
  const widthOf = (line: string) => fonts.words.widthOf(line, font, size);
  const room = label.width * 72, tall = label.height * 72, step = size * 1.2;
  const lines = linesOf(label.text.replace(/\t/g, "  "), room, widthOf);
  const block = lines.length * step;
  const top = label.down === "top" ? tall / 2 : label.down === "bottom" ? block - tall / 2 : block / 2;
  const cos = Math.cos(label.angle), sin = Math.sin(label.angle);
  if (label.behind) {
    const wide = Math.max(...lines.map(widthOf)), middle = top - block / 2;
    const across = label.across === "left" ? (wide - room) / 2 : label.across === "right" ? (room - wide) / 2 : 0;
    const corner = (u: number, v: number) => [label.middle.x * 72 + (across + u) * cos - (middle + v) * sin, label.middle.y * 72 + (across + u) * sin + (middle + v) * cos] as const;
    const corners = [corner(-wide / 2, -block / 2), corner(wide / 2, -block / 2), corner(wide / 2, block / 2), corner(-wide / 2, block / 2)];
    if (corners.flat().every(Number.isFinite)) {
      page.pushOperators(pushGraphicsState(), setFillingColor(color(label.behind)));
      corners.forEach(([x, y], i) => page.pushOperators(i ? lineTo(x, y) : moveTo(x, y)));
      page.pushOperators(closePath(), fill(), popGraphicsState());
    }
  }
  lines.forEach((line, i) => {
    const wide = widthOf(line);
    const u = label.across === "left" ? -room / 2 : label.across === "right" ? room / 2 - wide : -wide / 2;
    const v = top - step * i - step / 2 - size * 0.35;
    const x = label.middle.x * 72 + u * cos - v * sin, y = label.middle.y * 72 + u * sin + v * cos;
    if (!line.trim() || ![x, y, label.angle].every(Number.isFinite)) return;
    fonts.words.draw(page, line, { x, y, font, size, color: color(label.color), turn: label.angle });
    if (!label.underline) return;
    const [dx, dy] = [sin * size * 0.12, -cos * size * 0.12];
    page.pushOperators(
      pushGraphicsState(), setStrokingColor(color(label.color)), setLineWidth(size * 0.06),
      moveTo(x + dx, y + dy), lineTo(x + dx + wide * cos, y + dy + wide * sin), stroke(), popGraphicsState(),
    );
  });
}

/** A picture as the PNG or JPEG a PDF holds. Bitmaps and GIFs are turned by the browser; an old Windows drawing (EMF, WMF) can't be. */
async function pdfPicture(bytes: Uint8Array): Promise<Uint8Array | null> {
  if ((bytes[0] === 0x89 && bytes[1] === 0x50) || (bytes[0] === 0xff && bytes[1] === 0xd8)) return bytes;
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") return null;
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)])).catch(() => null);
  if (!bitmap) return null;
  try {
    if (bitmap.width * bitmap.height > 16_000_000) return null;
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    return new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
  } finally {
    bitmap.close();
  }
}

const NOT_SHOWN = "Picture not shown";

async function drawPart(pdf: PDFDocument, page: PDFPage, { ink, labels, pictures }: ReturnType<typeof visioGeometry>, fonts: Fonts): Promise<void> {
  const fits = ({ x, y }: { x: number; y: number }) => Number.isFinite(x) && Number.isFinite(y);
  const states = new Map<string, PDFName>();
  const seeThrough = (strokeAlpha: number, fillAlpha: number): PDFName => {
    const key = `${strokeAlpha} ${fillAlpha}`;
    const name = states.get(key) ?? page.node.newExtGState("GS", pdf.context.obj({ Type: "ExtGState", CA: strokeAlpha, ca: fillAlpha }));
    states.set(key, name);
    return name;
  };
  const drawInk = (paths: typeof ink) => {
    const drawn = paths.filter((path) => (path.fill || path.stroke) && path.points.length && Number.isFinite(path.weight) && path.points.every(fits));
    if (!drawn.length) return;
    const trace = (path: (typeof drawn)[number]) => path.points.forEach(({ x, y }, at) => page.pushOperators(at ? lineTo(x * 72, y * 72) : moveTo(x * 72, y * 72)));
    page.pushOperators(pushGraphicsState());
    const [strokeAlpha, fillAlpha] = [drawn[0]!.strokeAlpha ?? 1, drawn[0]!.fillAlpha ?? 1];
    if (strokeAlpha < 1 || fillAlpha < 1) page.pushOperators(setGraphicsState(seeThrough(strokeAlpha, fillAlpha)));
    const filled = drawn.filter((path) => path.fill);
    if (filled.length) {
      page.pushOperators(setFillingColor(color(filled[0]!.fill!)));
      for (const path of filled) {
        trace(path);
        page.pushOperators(closePath());
      }
      page.pushOperators(PDFOperator.of(PDFOperatorNames.FillEvenOdd));
      const hatch = filled[0]!.hatch;
      if (hatch) {
        page.pushOperators(pushGraphicsState());
        for (const path of filled) {
          trace(path);
          page.pushOperators(closePath());
        }
        page.pushOperators(PDFOperator.of(PDFOperatorNames.ClipEvenOdd), endPath(), setStrokingColor(color(hatch.color)), setLineWidth(0.5));
        for (const [x1, y1, x2, y2] of hatchLines(filled, hatch)) page.pushOperators(moveTo(x1, y1), lineTo(x2, y2));
        page.pushOperators(stroke(), popGraphicsState());
      }
    }
    for (const path of drawn) {
      if (!path.stroke) continue;
      const weight = path.weight * 72;
      page.pushOperators(setStrokingColor(color(path.stroke)), setLineWidth(weight), setDashPattern(path.dash.map((share) => share * Math.max(weight, 0.5)), 0));
      trace(path);
      page.pushOperators(stroke());
    }
    page.pushOperators(endPath(), popGraphicsState());
  };
  const drawPicture = async ({ at, width, height, basisX, basisY, bytes: kept, shape, inside }: (typeof pictures)[number]) => {
    const bytes = await pdfPicture(kept);
    if (!bytes) {
      // As Word and Visio do: a box where the picture sits, so nobody takes the drawing for whole.
      const corner = (u: number, v: number) => ({ x: at.x + basisX.x * width * u + basisY.x * height * v, y: at.y + basisX.y * width * u + basisY.y * height * v });
      const corners = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
      if (!corners.every(fits)) return;
      page.pushOperators(pushGraphicsState(), setStrokingColor(color("#8a8a8f")), setLineWidth(0.5));
      corners.forEach(({ x, y }, i) => page.pushOperators(i ? lineTo(x * 72, y * 72) : moveTo(x * 72, y * 72)));
      page.pushOperators(closePath(), stroke(), popGraphicsState());
      const wide = width * Math.hypot(basisX.x, basisX.y), tall = height * Math.hypot(basisY.x, basisY.y);
      const size = Math.min(10 / 72, wide / 10, tall / 2);
      if (size * 72 >= 3) {
        const middle = corner(0.5, 0.5), way = Math.atan2(basisX.y, basisX.x);
        // Readable on a picture that is turned over.
        const angle = Math.abs(way) > Math.PI / 2 ? way - Math.sign(way) * Math.PI : way;
        drawLabel(page, { at: middle, middle, text: NOT_SHOWN, angle, width: wide, height: tall, size, color: "#666666", bold: false, italic: false, across: "center", down: "middle", shape }, fonts);
      }
      return;
    }
    const png = bytes[0] === 0x89 && bytes[1] === 0x50;
    const matrix = [basisX.x, basisX.y, basisY.x, basisY.y, at.x * 72, at.y * 72] as const;
    const w = width * 72, h = height * 72;
    if (!(w > 0 && h > 0) || ![...matrix, w, h].every(Number.isFinite)) return;
    const tooBig = () => new Error("A picture in this Visio drawing is too big. Make it smaller in Visio and try again.");
    if (png) {
      const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (header.byteLength < 24 || header.getUint32(12) !== 0x49484452) {
        throw new Error("A picture in this Visio drawing is damaged.");
      }
      if (header.getUint32(16) * header.getUint32(20) > 16_000_000) throw tooBig();
    }
    const image = png ? await pdf.embedPng(bytes) : await pdf.embedJpg(Uint8Array.from(bytes));
    // JPEG embedding reads its dimensions without decoding pixels. Check before drawing it.
    if (image.width * image.height > 16_000_000) throw tooBig();
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
    if (inside) {
      page.pushOperators(moveTo(0, 0), lineTo(w, 0), lineTo(w, h), lineTo(0, h), closePath(), clip(), endPath());
      page.drawImage(image, { x: inside.x * 72, y: inside.y * 72, width: inside.width * 72, height: inside.height * 72 });
    } else page.drawImage(image, { x: 0, y: 0, width: w, height: h });
    page.pushOperators(popGraphicsState());
  };
  // In the drawing's own order: a shape over a picture stays over it.
  let i = 0, p = 0, l = 0;
  while (i < ink.length || p < pictures.length || l < labels.length) {
    const shape = Math.min(ink[i]?.shape ?? Infinity, pictures[p]?.shape ?? Infinity, labels[l]?.shape ?? Infinity);
    const from = i;
    while (ink[i]?.shape === shape) i++;
    drawInk(ink.slice(from, i));
    while (pictures[p]?.shape === shape) await drawPicture(pictures[p++]!);
    while (labels[l]?.shape === shape) drawLabel(page, labels[l++]!, fonts);
  }
}

/** Every page of a Visio drawing as one PDF, each with its Visio name as its page label. */
export async function visioPagesPdf(parts: readonly VisioPart[], masters: readonly VisioPart[] = []): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const kinds = [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique];
  const embedded = await Promise.all(kinds.map((kind) => pdf.embedFont(kind)));
  const drawn = new Map<VisioPart, ReturnType<typeof visioGeometry>>();
  const geometryOf = (part: VisioPart) => {
    const known = drawn.get(part) ?? visioGeometry(part, masters);
    drawn.set(part, known);
    return known;
  };
  // A background can have a background of its own; it is drawn first.
  const layersOf = (part: VisioPart): VisioPart[] => {
    const under: VisioPart[] = [];
    for (let back = part.back; back && !under.includes(back) && back !== part && under.length < 16; back = back.back) under.unshift(back);
    return [...under, part];
  };
  const texts = parts.flatMap(layersOf).flatMap((part) => geometryOf(part).labels.map((label) => (
    { text: label.text, cut: (["Regular", "Bold", "Italic", "BoldItalic"] as const)[(label.bold ? 1 : 0) + (label.italic ? 2 : 0)]! }
  )));
  const fonts: Fonts = {
    of: (label) => embedded[(label.bold ? 1 : 0) + (label.italic ? 2 : 0)]!,
    words: await anyScriptWords(pdf, texts, embedded[0]!),
  };
  for (const part of parts) {
    const { width, height } = visioPageSize(part);
    const page = pdf.addPage([width * 72, height * 72]);
    for (const each of layersOf(part)) await drawPart(pdf, page, geometryOf(each), fonts);
  }
  const { context } = pdf;
  pdf.catalog.set(PDFName.of("PageLabels"), context.obj({
    Nums: parts.flatMap((part, index) => [PDFNumber.of(index), context.obj({ P: PDFString.of(part.name.replace(/[\\()\r\n]|[^\x20-\x7e]/g, " ").trim() || `Page ${index + 1}`) })]),
  }));
  return pdf.save();
}

export async function visioPagePdf(part: VisioPart, masters: readonly VisioPart[] = []) {
  const { width, height } = visioPageSize(part);
  return { bytes: await visioPagesPdf([part], masters), width: width * 72, height: height * 72 };
}
