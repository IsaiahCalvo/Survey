import {
  type PDFDocument, StandardFonts, closePath, concatTransformationMatrix, degrees, fill, fillAndStroke, lineTo, moveTo,
  popGraphicsState, pushGraphicsState, rgb, setFillingColor, setLineWidth, setStrokingColor, stroke,
} from "pdf-lib";
import { inches, visioGeometry } from "./visio-geometry.ts";
import type { VisioPart } from "./visio-read.ts";

export function visioPageSize(part: VisioPart) {
  const width = inches(part.settings, "PageWidth");
  const height = inches(part.settings, "PageHeight");
  if (!(width > 0 && height > 0 && width <= 200 && height <= 200)) {
    throw new Error(`Visio page "${part.name}" needs valid paper dimensions up to 200 inches.`);
  }
  return { width, height };
}

const color = (value: string) => rgb(...([1, 3, 5].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255) as [number, number, number]));

export async function drawVisioPage(pdf: PDFDocument, part: VisioPart, masters: readonly VisioPart[] = []) {
  const { width, height } = visioPageSize(part);
  const page = pdf.addPage([width * 72, height * 72]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const { ink, labels, pictures } = visioGeometry(part, masters);
  for (const path of ink) {
    if (!path.fill && !path.stroke) continue;
    const [start, ...rest] = path.points.map(({ x, y }) => ({ x: x * 72, y: y * 72 }));
    const weight = path.weight * 72;
    if (!start || !Number.isFinite(weight) || ![start, ...rest].every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) continue;
    page.pushOperators(pushGraphicsState());
    if (path.fill) page.pushOperators(setFillingColor(color(path.fill)));
    if (path.stroke) page.pushOperators(setStrokingColor(color(path.stroke)), setLineWidth(weight));
    page.pushOperators(moveTo(start.x, start.y));
    for (const point of rest) page.pushOperators(lineTo(point.x, point.y));
    if (path.fill) page.pushOperators(closePath());
    page.pushOperators(path.fill ? (path.stroke ? fillAndStroke() : fill()) : stroke(), popGraphicsState());
  }
  for (const { at, width, height, basisX, basisY, bytes } of pictures) {
    const png = bytes[0] === 0x89 && bytes[1] === 0x50;
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    const matrix = [basisX.x, basisX.y, basisY.x, basisY.y, at.x * 72, at.y * 72] as const;
    const w = width * 72, h = height * 72;
    if (!(w > 0 && h > 0) || (!png && !jpeg) || ![...matrix, w, h].every(Number.isFinite)) continue;
    if (png) {
      const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (header.byteLength < 24 || header.getUint32(12) !== 0x49484452) {
        throw new Error("The Visio page contains a damaged PNG.");
      }
      if (header.getUint32(16) * header.getUint32(20) > 16_000_000) {
        throw new Error("A Visio page image exceeds 16 million pixels.");
      }
    }
    const image = png ? await pdf.embedPng(bytes) : await pdf.embedJpg(Uint8Array.from(bytes));
    // JPEG embedding reads its dimensions without decoding pixels. Check before drawing it.
    if (image.width * image.height > 16_000_000) throw new Error("A Visio page image exceeds 16 million pixels.");
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
    page.drawImage(image, { x: 0, y: 0, width: w, height: h });
    page.pushOperators(popGraphicsState());
  }
  const supported = new Set(font.getCharacterSet());
  for (const { at, text, angle } of labels) {
    text.split(/\r?\n/).forEach((line, i) => {
      const safe = [...line].map((character) => supported.has(character.codePointAt(0)!) ? character : "?").join("");
      const size = 9;
      const offset = font.widthOfTextAtSize(safe, size) / 2, down = size * (i + 0.35);
      const x = at.x * 72 - offset * Math.cos(angle) + down * Math.sin(angle);
      const y = at.y * 72 - offset * Math.sin(angle) - down * Math.cos(angle);
      const rotation = angle * 180 / Math.PI;
      if (![x, y, rotation].every(Number.isFinite)) return;
      page.drawText(safe, { x, y, font, size, rotate: degrees(rotation) });
    });
  }
}
