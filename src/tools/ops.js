// The PDF work behind the free tools. Pure pdf-lib, no DOM, so it runs (and is
// tested) in Node as well as the browser. Every function takes and returns
// bytes; nothing is uploaded anywhere.
import { shownPageRect } from './pageBox.js';
import {
  PDFArray, PDFBool, PDFDict, PDFDocument, PDFDropdown, PDFName, PDFNumber, PDFObjectParser, PDFOptionList,
  PDFRawStream, PDFTextField, StandardFonts, degrees,
  rgb,
} from 'pdf-lib';

import { linePieces } from '../utils/linePieces.js';
import { bakeNormalAppearance } from '../utils/pdfAppearanceBake.js';
import { ToolError } from './errors.js';
import { joinPages } from './joinPdfs.js';
import { parsePageSet } from './ranges.js';

export { ToolError };

const CREATOR = 'Survey free PDF tools (surveytool.app/tools)';

// pdf-lib copies every stream out of the file as it reads it, and again when
// pages move to another document, so a 100 MB scan set sat in memory three
// times before saving. After this call those copies point at the bytes they
// came from instead. pdf-lib never writes into a stream's bytes, but whoever
// calls this must never hand a loaded file's buffer to pdf.js (which detaches
// it): the /tools pages give pdf.js copies, so they turn this on; the app does not.
let sharing = false;
export function shareStreamBytes() {
  if (sharing) return;
  sharing = true;
  const byteStream = Object.getPrototypeOf(PDFObjectParser.forBytes(new Uint8Array(0)).bytes);
  byteStream.slice = function slice(start, end) { return this.bytes.subarray(start, end); };
  PDFRawStream.prototype.clone = function clone(context) { return PDFRawStream.of(this.dict.clone(context), this.contents); };
}

export async function loadPdf(bytes) {
  let doc;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (err) {
    if (/encrypt/i.test(String(err?.message))) {
      throw new ToolError('This PDF is locked with a password. Unlock it first, then try again.');
    }
    throw new ToolError('This file could not be read as a PDF. It may be damaged.');
  }
  return doc;
}

function fresh() {
  return PDFDocument.create().then((doc) => {
    doc.setCreator(CREATOR);
    doc.setProducer(CREATOR);
    return doc;
  });
}

const save = (doc) => doc.save({ useObjectStreams: true });

// What the standard PDF fonts can write; any other letter would throw.
const NOT_STANDARD = /[^\x20-\x7e\u00a0-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;

// A standard font that borrows letters it lacks (Greek, Cyrillic, Chinese) from
// the app's own fonts, which load only when `texts` need them. A letter none
// of them has is written as "?".
async function withAllLetters(doc, font, texts) {
  if (!texts.some((text) => NOT_STANDARD.test(text))) {
    return {
      widthOfTextAtSize: (text, size) => font.widthOfTextAtSize(text, size),
      heightAtSize: (size, options) => font.heightAtSize(size, options),
      draw: (page, text, at) => page.drawText(text, { ...at, font }),
    };
  }
  const { buildTextFontRuns, drawTextRun, embedUnicodeFallbackFonts, readsFromRight, widthOfTextRunsAtSize } = await import('../utils/pdfUnicodeText.js');
  const more = await embedUnicodeFallbackFonts(doc, { texts, probeFont: font });
  const known = new Map();
  // One letter at a time, so a long line is measured by adding up.
  const letter = (c) => {
    if (!known.has(c)) {
      const { runs, dropped } = buildTextFontRuns(c, font, more);
      const run = dropped.length ? { text: '?', font } : runs[0] || { text: '', font };
      known.set(c, { ...run, width: run.text ? run.font.widthOfTextAtSize(run.text, 1) : 0 });
    }
    return known.get(c);
  };
  const width = (text, size) => {
    if (readsFromRight(text)) return widthOfTextRunsAtSize(buildTextFontRuns(text, font, more).runs, size);
    let w = 0;
    for (const c of text) w += letter(c).width;
    return w * size;
  };
  return {
    widthOfTextAtSize: width,
    heightAtSize: (size, options) => font.heightAtSize(size, options),
    draw: (page, text, at) => {
      const runs = readsFromRight(text) ? buildTextFontRuns(text, font, more).runs : [];
      if (!runs.length) for (const c of text) {
        const { text: t, font: f } = letter(c);
        if (runs.length && runs[runs.length - 1].font === f) runs[runs.length - 1].text += t;
        else if (t) runs.push({ text: t, font: f });
      }
      const turn = ((at.rotate?.angle || 0) * Math.PI) / 180;
      let along = 0;
      for (const run of runs) {
        drawTextRun(page, run, { ...at, x: at.x + along * Math.cos(turn), y: at.y + along * Math.sin(turn) });
        along += widthOfTextRunsAtSize([run], at.size);
      }
    },
  };
}

export async function pageCount(bytes) {
  return (await loadPdf(bytes)).getPageCount();
}

// Form fields keep the look they have: they are copied, not filled in again.
const saveJoined = (doc) => doc.save({ useObjectStreams: true, updateFieldAppearances: false });

// names: what to call each file's own bookmarks in the joined list.
export async function mergePdfs(list, names = []) {
  const out = await fresh();
  const parts = [];
  for (const [i, bytes] of list.entries()) {
    const src = await loadPdf(bytes);
    parts.push({ src, name: names[i], pages: src.getPageIndices().map((index) => ({ index })) });
  }
  await joinPages(out, parts);
  return saveJoined(out);
}

// A new PDF holding `indexes` (0-based) of `src`, in that order.
export async function copyOut(src, indexes, out = null) {
  const doc = out || await fresh();
  await joinPages(doc, [{ src, pages: indexes.map((index) => ({ index })) }]);
  return saveJoined(doc);
}

export async function pickPages(bytes, indexes) {
  if (!indexes.length) throw new ToolError('Pick at least one page.');
  return copyOut(await loadPdf(bytes), indexes);
}

export async function deletePages(bytes, indexes) {
  const src = await loadPdf(bytes);
  const drop = new Set(indexes);
  const keep = src.getPageIndices().filter((i) => !drop.has(i));
  if (!drop.size) throw new ToolError('Pick at least one page to delete.');
  if (!keep.length) throw new ToolError('You can\'t delete every page. Leave at least one.');
  return copyOut(src, keep);
}

// groups: arrays of 0-based indexes, one output file per group.
export async function splitPdf(bytes, groups, onProgress) {
  const src = await loadPdf(bytes);
  const out = [];
  for (let g = 0; g < groups.length; g += 1) {
    onProgress?.(g, groups.length);
    out.push(await copyOut(src, groups[g]));
  }
  return out;
}

// turns: { [pageIndex]: quarter turns clockwise (any integer) }.
export async function rotatePages(bytes, turns) {
  const doc = await loadPdf(bytes);
  doc.getPages().forEach((page, i) => {
    const q = turns[i] || 0;
    if (q % 4 === 0) return;
    const next = (((page.getRotation().angle + q * 90) % 360) + 360) % 360;
    page.setRotation(degrees(next));
  });
  return save(doc);
}

// Where a point in the page as people see it (rotation applied, origin at the
// bottom-left of the crop box) sits in the page's own unrotated space, and how
// much to turn text so it reads level on screen.
export function visualFrame(page) {
  const box = shownPageRect(page);
  const r = ((page.getRotation().angle % 360) + 360) % 360;
  const sideways = r === 90 || r === 270;
  const width = sideways ? box.height : box.width;
  const height = sideways ? box.width : box.height;
  const toPage = (vx, vy) => {
    if (r === 90) return { x: box.x + box.width - vy, y: box.y + vx };
    if (r === 180) return { x: box.x + box.width - vx, y: box.y + box.height - vy };
    if (r === 270) return { x: box.x + vy, y: box.y + box.height - vx };
    return { x: box.x + vx, y: box.y + vy };
  };
  return { width, height, rotation: r, toPage };
}

// Where to put a w x h box, turned `angle` degrees about its centre, so its
// centre lands on visual point (cx, cy): pdf-lib turns text and images about
// their bottom-left corner, in the page's own unrotated space.
function boxOrigin(f, { w, h, cx, cy, angle = 0 }) {
  const a = (angle * Math.PI) / 180;
  const vx = cx - (w / 2) * Math.cos(a) + (h / 2) * Math.sin(a);
  const vy = cy - (w / 2) * Math.sin(a) - (h / 2) * Math.cos(a);
  return { ...f.toPage(vx, vy), rotate: degrees(angle + f.rotation) };
}

// Draw `text` centred on visual point (cx, cy), turned `angle` degrees.
function drawCentered(page, text, { font, size, cx, cy, angle = 0, color, opacity = 1 }) {
  const f = visualFrame(page);
  const w = font.widthOfTextAtSize(text, size);
  const h = font.heightAtSize(size, { descender: false });
  const { x, y, rotate } = boxOrigin(f, { w, h, cx, cy, angle });
  font.draw(page, text, { x, y, size, color, opacity, rotate });
}

const FONT_FAMILIES = {
  helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  courier: [StandardFonts.Courier, StandardFonts.CourierBold],
};
const embedStandard = async (doc, family, bold, texts) => withAllLetters(doc, await doc.embedFont((FONT_FAMILIES[family] || FONT_FAMILIES.helvetica)[bold ? 1 : 0]), texts);

// '#rrggbb' (or 'rrggbb') to a pdf-lib colour.
export function hexColor(hex, fallback = rgb(0, 0, 0)) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return fallback;
  const v = parseInt(m[1], 16);
  return rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
}

// The pages (0-based) a stamp goes on: every page for an empty range or "all",
// otherwise the typed pages, like "2-10, 15".
export function stampPages(range, count, { skipFirst = false } = {}) {
  const text = String(range ?? '').trim();
  const picked = !text || /^all$/i.test(text) ? [...Array(count).keys()] : parsePageSet(text, count);
  const out = skipFirst ? picked.filter((i) => i !== 0) : picked;
  if (!out.length) throw new ToolError('There are no pages left to add it to. Check the pages you picked.');
  return out;
}

const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
function roman(n) {
  let s = '';
  let left = n;
  for (const [v, r] of ROMAN) while (left >= v) { s += r; left -= v; }
  return s;
}
// a, b ... z, aa, ab ... like spreadsheet columns.
function letters(n) {
  let s = '';
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(97 + ((k - 1) % 26)) + s;
  return s;
}

// One page number in a number style: '1', 'i', 'I', 'a', 'A', or 'bates'
// (zero-padded to six digits between a prefix and a suffix).
export function numberText(n, { style = '1', prefix = '', suffix = '' } = {}) {
  if (style === 'bates') return `${prefix}${String(Math.max(0, n)).padStart(6, '0')}${suffix}`;
  if (n < 1 || !['i', 'I', 'a', 'A'].includes(style)) return String(n);
  if (style === 'i') return roman(n);
  if (style === 'I') return roman(n).toUpperCase();
  return style === 'a' ? letters(n) : letters(n).toUpperCase();
}

// {n} is the page's number and {p} the last number.
export const NUMBER_FORMATS = {
  n: '{n}', page: 'Page {n}', of: 'Page {n} of {p}', nof: '{n} of {p}', slash: '{n} / {p}', dash: '- {n} -',
};

// Edge distance for 'auto': a little more on big sheets.
const autoMargin = (f) => Math.max(18, Math.min(f.width, f.height) * 0.04);

// Draw one line in a top or bottom corner or middle, `y` points from the top
// or bottom edge and `x` from the side, as people see the page. Margins too
// big for a small page are cut down to a fifth of it.
function drawAtEdge(page, text, { font, size, top, align, x, y, color }) {
  const f = visualFrame(page);
  const w = font.widthOfTextAtSize(text, size);
  const th = font.heightAtSize(size, { descender: false });
  const side = Math.min(x, f.width * 0.2);
  const edge = Math.min(y, f.height * 0.2);
  const cx = align === 'left' ? side + w / 2 : align === 'right' ? f.width - side - w / 2 : f.width / 2;
  drawCentered(page, text, { font, size, cx, cy: top ? f.height - edge - th / 2 : edge + th / 2, color });
}

// position: '<top|bottom>-<left|center|right>'. format: a key of
// NUMBER_FORMATS, or 'custom' with `custom` text holding {n} and {p}.
// `pages` is a typed range ('' for all); numbering counts from `start` over
// the pages picked. margin: points from the edge, or 'auto'.
export async function addPageNumbers(bytes, {
  position = 'bottom-center', format = 'n', custom = '', style = '1', prefix = '', suffix = '', start = 1, skipFirst = false, pages = '',
  margin = 'auto', font: family = 'helvetica', bold = false, size = 11, color = '#1a1a1a',
} = {}) {
  const template = format === 'custom' ? String(custom) : NUMBER_FORMATS[format] || NUMBER_FORMATS.n;
  if (!template.trim()) throw new ToolError('Type the words to put on each page, with {n} where the number goes.');
  const doc = await loadPdf(bytes);
  const font = await embedStandard(doc, family, bold, [template, prefix, suffix].map(String));
  const all = doc.getPages();
  const picked = stampPages(pages, all.length, { skipFirst });
  const total = picked.length + start - 1;
  const [v, align] = position.split('-');
  const ink = hexColor(color, rgb(0.1, 0.1, 0.1));
  const fmt = (n) => numberText(n, { style, prefix, suffix });
  picked.forEach((index, k) => {
    const page = all[index];
    const text = template.replace(/\{n\}/g, fmt(start + k)).replace(/\{p\}/g, fmt(total));
    const m = margin === 'auto' ? autoMargin(visualFrame(page)) : Number(margin) || 0;
    drawAtEdge(page, text, { font, size, top: v === 'top', align, x: m, y: m, color: ink });
  });
  return save(doc);
}

export const WATERMARK_COLORS = {
  red: rgb(0.78, 0.22, 0.17),
  gray: rgb(0.45, 0.45, 0.45),
  blue: rgb(0.12, 0.31, 0.64),
  black: rgb(0, 0, 0),
};

// Move what pdf-lib just drew on this page to the start of its content, so
// the page's own drawing paints over it. pdf-lib adds its drawing as the last
// content stream, after wrapping the page's own streams in q ... Q.
function sendBehind(page) {
  const contents = page.node.Contents();
  if (!(contents instanceof PDFArray) || contents.size() < 2) return;
  const last = contents.get(contents.size() - 1);
  contents.remove(contents.size() - 1);
  contents.insert(0, last);
}

// Where the centre of a box goes for a spot on the 3 x 3 grid. ex and ey are
// half the box's width and height once turned; a box too big for its spot is
// centred instead.
function gridSpot(f, spot, ex, ey) {
  const m = autoMargin(f);
  let [row, col] = ['middle', 'center'];
  if (spot.includes('-')) [row, col] = spot.split('-');
  else if (spot === 'top' || spot === 'bottom') row = spot;
  else if (spot === 'left' || spot === 'right') col = spot;
  const fitX = ex * 2 <= f.width - 2 * m;
  const fitY = ey * 2 <= f.height - 2 * m;
  const cx = !fitX || col === 'center' ? f.width / 2 : col === 'left' ? m + ex : f.width - m - ex;
  const cy = !fitY || row === 'middle' ? f.height / 2 : row === 'bottom' ? m + ey : f.height - m - ey;
  return [cx, cy];
}

// Watermark words, or an image (`image`: { bytes, type: 'png' | 'jpg' }).
// size: how much of the page it spans, 0.2 - 1 (each tile is smaller).
// angle: degrees, or 'diag' for corner to corner (the older `diagonal` flag
// still works). position: 'center', 'top-left' ... 'bottom-right', 'top',
// 'left' and so on. behind: under the page's own drawing. tile: repeat it
// across the page. pages: a typed range ('' for all).
export async function addWatermark(bytes, {
  text = 'DRAFT', image = null, size = 0.6, opacity = 0.25, color = 'red', diagonal = true, angle, position = 'center',
  font: family = 'helvetica', bold = true, behind = false, tile = false, pages = '',
} = {}) {
  const words = String(text).replace(/[\r\n\t]+/g, ' ').trim();
  if (!image && !words) throw new ToolError('Type the words for the watermark.');
  const doc = await loadPdf(bytes);
  let draw;
  let unitW;
  let unitH;
  if (image) {
    const embedded = image.type === 'png' ? await doc.embedPng(image.bytes) : await doc.embedJpg(image.bytes);
    [unitW, unitH] = [embedded.width, embedded.height];
    draw = (page, { w, h, ...at }) => page.drawImage(embedded, { ...at, width: w, height: h, opacity });
  } else {
    const font = await embedStandard(doc, family, bold, [words]);
    const ink = WATERMARK_COLORS[color] || hexColor(color, WATERMARK_COLORS.red);
    [unitW, unitH] = [font.widthOfTextAtSize(words, 1), font.heightAtSize(1, { descender: false })];
    draw = (page, { w, h, ...at }) => font.draw(page, words, { ...at, size: w / unitW, color: ink, opacity });
  }
  const all = doc.getPages();
  for (const index of stampPages(pages, all.length)) {
    const page = all[index];
    const f = visualFrame(page);
    const deg = angle === 'diag' || (angle == null && diagonal) ? (Math.atan2(f.height, f.width) * 180) / Math.PI : Number(angle) || 0;
    const a = (deg * Math.PI) / 180;
    const [cos, sin] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))];
    let w;
    if (image) {
      w = unitW * Math.min((f.width * size) / unitW, (f.height * size) / unitH) * (tile ? 0.3 : 1);
    } else {
      // The longest line through the middle of the page at this angle.
      const reach = Math.min(cos > 1e-6 ? f.width / cos : Infinity, sin > 1e-6 ? f.height / sin : Infinity);
      w = unitW * Math.max(6, Math.min((reach * 0.85 * size) / unitW, f.height * 0.5) * (tile ? 0.3 : 1));
    }
    let h = (w / unitW) * unitH;
    if (!tile) {
      // Once turned, it must still fit inside the page's margins.
      const m = autoMargin(f);
      const k = Math.min(1, (f.width - 2 * m) / (w * cos + h * sin), (f.height - 2 * m) / (w * sin + h * cos));
      w *= k;
      h *= k;
    }
    const place = (cx, cy) => draw(page, { w, h, ...boxOrigin(f, { w, h, cx, cy, angle: deg }) });
    if (tile) {
      // Rows along the angle, every other row shifted half a step, out past
      // the corners so the page is covered whatever the angle.
      const stepU = w * 1.5;
      const stepV = h * 4;
      const pad = Math.max(w, h);
      const reachAll = Math.hypot(f.width, f.height) / 2 + pad;
      const nu = Math.ceil(reachAll / stepU) + 1;
      const nv = Math.ceil(reachAll / stepV) + 1;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      for (let j = -nv; j <= nv; j += 1) {
        for (let i = -nu; i <= nu; i += 1) {
          const u = (i + (j % 2 ? 0.5 : 0)) * stepU;
          const v = j * stepV;
          const cx = f.width / 2 + u * c - v * s;
          const cy = f.height / 2 + u * s + v * c;
          if (cx > -pad && cy > -pad && cx < f.width + pad && cy < f.height + pad) place(cx, cy);
        }
      }
    } else {
      place(...gridSpot(f, position, (w * cos + h * sin) / 2, (w * sin + h * cos) / 2));
    }
    if (behind) sendBehind(page);
  }
  return save(doc);
}

export const PAGE_SIZES = { letter: [612, 792], a4: [595.28, 841.89] };

// images: [{ bytes, type: 'jpg' | 'png', dpi? }]. pageSize 'fit' makes each page
// the image's size (at its own DPI when known, like a scan, else 96 DPI so a
// phone photo isn't a metre wide); otherwise the
// image is scaled to fit inside the page and its margins.
export async function imagesToPdf(images, { pageSize = 'fit', orientation = 'auto', margin = 0 } = {}) {
  if (!images.length) throw new ToolError('Add at least one image.');
  const doc = await fresh();
  for (const img of images) {
    const embedded = img.type === 'png' ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
    const k = 72 / (img.dpi > 0 ? img.dpi : 96);
    const iw = embedded.width * k;
    const ih = embedded.height * k;
    let pw;
    let ph;
    if (pageSize === 'fit') {
      pw = iw + margin * 2;
      ph = ih + margin * 2;
    } else {
      [pw, ph] = PAGE_SIZES[pageSize] || PAGE_SIZES.letter;
      const landscape = orientation === 'landscape' || (orientation === 'auto' && iw > ih);
      if (landscape) [pw, ph] = [ph, pw];
    }
    const scale = Math.min((pw - margin * 2) / iw, (ph - margin * 2) / ih, pageSize === 'fit' ? 1 : Infinity);
    const w = iw * scale;
    const h = ih * scale;
    const page = doc.addPage([pw, ph]);
    page.drawImage(embedded, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return save(doc);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n) => String(n).padStart(2, '0');
// 'mdy' 10/21/2026, 'dmy' 21/10/2026, 'ymd' 2026-10-21, 'long' Oct 21, 2026.
export function formatDate(d, format = 'long') {
  const [y, m, day] = [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  if (format === 'mdy') return `${pad2(m)}/${pad2(day)}/${y}`;
  if (format === 'dmy') return `${pad2(day)}/${pad2(m)}/${y}`;
  if (format === 'ymd') return `${y}-${pad2(m)}-${pad2(day)}`;
  return `${MONTHS[m - 1]} ${pad2(day)}, ${y}`;
}

const BOXES = { tl: [true, 'left'], tc: [true, 'center'], tr: [true, 'right'], bl: [false, 'left'], bc: [false, 'center'], br: [false, 'right'] };

// Header and footer text in up to six boxes (tl, tc, tr, bl, bc, br: top or
// bottom, then left, centre or right). {page}, {total}, {date} and {file} are
// filled in. The older one-line form (header, footer, align) still works.
// marginY is from the top and bottom edges, marginX from the sides, in points.
export async function addHeaderFooter(bytes, {
  boxes, header = '', footer = '', align = 'center', size = 12, skipFirst = false, pages = '', fileName = '', date = new Date(),
  dateFormat = 'long', font: family = 'helvetica', bold = false, color = '#1a1a1a', marginY = 36, marginX = 72,
} = {}) {
  const side = { left: 'l', center: 'c', right: 'r' }[align] || 'c';
  const texts = boxes || { [`t${side}`]: header, [`b${side}`]: footer };
  const used = Object.entries(texts).filter(([k, t]) => BOXES[k] && String(t ?? '').trim());
  if (!used.length) throw new ToolError('Type a header, a footer, or both.');
  const doc = await loadPdf(bytes);
  const all = doc.getPages();
  const day = formatDate(date, dateFormat);
  const font = await embedStandard(doc, family, bold, [...used.map(([, template]) => String(template)), day, String(fileName)]);
  const ink = hexColor(color, rgb(0.1, 0.1, 0.1));
  for (const i of stampPages(pages, all.length, { skipFirst })) {
    for (const [key, template] of used) {
      const text = String(template).replace(/\{page\}/g, i + 1).replace(/\{total\}/g, all.length).replace(/\{date\}/g, day).replace(/\{file\}/g, () => fileName);
      const [top, align2] = BOXES[key];
      drawAtEdge(all[i], text, { font, size, top, align: align2, x: marginX, y: marginY, color: ink });
    }
  }
  return save(doc);
}

// New order of pages: [{ index, turns }]. The same index may appear twice.
export async function organizePages(bytes, order) {
  if (!order.length) throw new ToolError('Keep at least one page.');
  const src = await loadPdf(bytes);
  const out = await fresh();
  await joinPages(out, [{ src, pages: order }]);
  return saveJoined(out);
}

const N = (n) => PDFName.of(n);
const num = (v) => (v instanceof PDFNumber ? v.asNumber() : 0);

// An answer Helvetica has no letters for (Chinese, Arabic, Cyrillic): its box is
// emptied here, and the words are drawn over the flattened box with the same
// fallback fonts Export PDF uses. Before, the answer was lost.
async function takeAnswersHelveticaLacks(doc, form) {
  const font = form.getDefaultFont();
  const stale = form.acroForm.dict.lookup(N('NeedAppearances')) === PDFBool.True;
  const taken = [];
  for (const field of form.getFields()) {
    const answers = field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFOptionList;
    try {
      if (field.needsAppearancesUpdate() || (stale && answers)) field.defaultUpdateAppearances(font);
    } catch (error) {
      if (!answers) throw error;
      const text = field instanceof PDFTextField ? field.getText() : field.getSelected().join(', ');
      const multiline = field instanceof PDFTextField && field.isMultiline();
      const size = Number(/\/\S+\s+([\d.]+)\s+Tf/.exec(field.acroField.getDefaultAppearance() || '')?.[1]) || 0;
      if (field instanceof PDFTextField) field.setText('');
      else field.clear();
      field.defaultUpdateAppearances(font);
      for (const widget of field.acroField.getWidgets()) {
        const page = doc.getPages().find((one) => one.node.Annots()?.asArray().some((ref) => doc.context.lookup(ref) === widget.dict));
        if (page && !(num(widget.dict.lookup(N('F'))) & 34)) taken.push({ page, box: widget.getRectangle(), text, multiline, size });
      }
    }
  }
  if (!taken.length) return () => {};
  const { embedUnicodeFallbackFonts, buildTextFontRuns, drawTextRun, widthOfTextRunsAtSize } = await import('../utils/pdfUnicodeText.js');
  const fallbacks = await embedUnicodeFallbackFonts(doc, { texts: taken.map(({ text }) => text), probeFont: font });
  const runsOf = (text) => buildTextFontRuns(text, font, fallbacks).runs;
  return () => taken.forEach(({ page, box, text, multiline, size: set }) => {
    const width = box.width - 4;
    const widthAt = (words, size) => widthOfTextRunsAtSize(runsOf(words), size);
    let size = set || Math.max(4, Math.min(12, box.height * 0.72));
    const wrap = () => (multiline ? text.split(/\r\n?|\n/) : [text.replace(/[\r\n]+/g, ' ')]).flatMap((line) => {
      if (!multiline) return [line];
      const lines = [''];
      // A word wider than the box breaks at a letter.
      for (const word of linePieces(line).flatMap((w) => (widthAt(w, size) > width ? [...w] : [w]))) {
        if (lines.at(-1) && widthAt(lines.at(-1) + word.trimEnd(), size) > width) lines.push(word);
        else lines[lines.length - 1] += word;
      }
      return lines;
    });
    while (size > 4 && (multiline ? wrap().length * size * 1.2 > box.height - 4 : widthAt(text, size) > width)) size -= 0.5;
    wrap().forEach((line, row) => {
      let x = box.x + 2;
      const y = multiline ? box.y + box.height - 2 - size * (1 + row * 1.2) : box.y + (box.height - size * 0.7) / 2;
      for (const run of runsOf(line)) {
        drawTextRun(page, run, { x, y, size, color: rgb(0, 0, 0) });
        x += widthOfTextRunsAtSize([run], size);
      }
    });
  });
}

// Flatten: form fields and markups become part of the page, so they print and
// show everywhere and can no longer be edited. Links keep working.
export async function flattenPdf(bytes) {
  const doc = await loadPdf(bytes);
  const { context } = doc;
  let changed = 0;
  try {
    const form = doc.getForm();
    if (form.getFields().length) {
      const drawTaken = await takeAnswersHelveticaLacks(doc, form);
      form.flatten({ updateFieldAppearances: false });
      drawTaken();
      changed += 1;
    }
  } catch {
    // A broken form still has its markups flattened below.
  }
  doc.getPages().forEach((page, p) => {
    const annots = page.node.Annots();
    if (!annots) return;
    const keep = [];
    annots.asArray().forEach((ref, k) => {
      const annot = context.lookup(ref);
      if (!(annot instanceof PDFDict)) return;
      if (annot.get(N('Subtype')) === N('Link')) { keep.push(ref); return; }
      changed += 1;
      const flags = num(annot.lookup(N('F')));
      const hidden = flags & 2 || flags & 32;
      if (!hidden) bakeNormalAppearance(page, annot, `Flat${p}_${k}`);
    });
    if (keep.length) page.node.set(N('Annots'), context.obj(keep));
    else page.node.delete(N('Annots'));
  });
  if (!changed) throw new ToolError('This PDF has no form fields or annotations to flatten.');
  doc.catalog.delete(N('AcroForm'));
  return save(doc);
}

// Trim the same amount (in points) off every edge of every page.
export async function cropPdf(bytes, { trim = 36 } = {}) {
  const doc = await loadPdf(bytes);
  for (const page of doc.getPages()) {
    const box = shownPageRect(page);
    const t = Math.min(trim, box.width / 2 - 36, box.height / 2 - 36);
    if (t <= 0) throw new ToolError('These pages are too small to trim that much.');
    page.setCropBox(box.x + t, box.y + t, box.width - 2 * t, box.height - 2 * t);
  }
  return save(doc);
}

export async function readDetails(bytes) {
  const doc = await loadPdf(bytes);
  return {
    title: doc.getTitle() || '', author: doc.getAuthor() || '', subject: doc.getSubject() || '', keywords: doc.getKeywords() || '',
  };
}

export async function editDetails(bytes, { title = '', author = '', subject = '', keywords = '' } = {}) {
  const doc = await loadPdf(bytes);
  doc.setTitle(title.trim(), { showInWindowTitleBar: !!title.trim() });
  doc.setAuthor(author.trim());
  doc.setSubject(subject.trim());
  doc.setKeywords(keywords.split(',').map((k) => k.trim()).filter(Boolean));
  doc.setModificationDate(new Date());
  return save(doc);
}

// Remove comments and markups. Form fields stay; links stay unless asked.
export async function removeAnnotations(bytes, { keepLinks = true } = {}) {
  const doc = await loadPdf(bytes);
  let removed = 0;
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    const keep = annots.asArray().filter((ref) => {
      const sub = doc.context.lookup(ref)?.get?.(N('Subtype'));
      const stay = sub === N('Widget') || (keepLinks && sub === N('Link'));
      if (!stay) removed += 1;
      return stay;
    });
    if (keep.length) page.node.set(N('Annots'), doc.context.obj(keep));
    else page.node.delete(N('Annots'));
  }
  if (!removed) throw new ToolError('This PDF has no annotations or comments to remove.');
  return save(doc);
}

const TEXT_FONTS = { sans: StandardFonts.Helvetica, serif: StandardFonts.TimesRoman, mono: StandardFonts.Courier };

// Plain text to PDF: wraps long lines, starts new pages as needed, keeps
// blank lines and form feeds (a form feed starts a new page).
export async function textToPdf(text, { pageSize = 'letter', font = 'sans', size = 11, margin = 54 } = {}) {
  const body = String(text).replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
  if (!body.trim()) throw new ToolError('This text file is empty.');
  const doc = await fresh();
  const f = await withAllLetters(doc, await doc.embedFont(TEXT_FONTS[font] || TEXT_FONTS.sans), [body.replace(/[\n\f]/g, ' ')]);
  const [pw, ph] = PAGE_SIZES[pageSize] || PAGE_SIZES.letter;
  const lineH = size * 1.35;
  const maxW = pw - margin * 2;
  let page = null;
  let y = 0;
  const newPage = () => { page = doc.addPage([pw, ph]); y = ph - margin - size; };
  const wrap = (line) => {
    if (f.widthOfTextAtSize(line, size) <= maxW) return [line];
    const out = [];
    let cur = '';
    for (const word of linePieces(line)) {
      if (f.widthOfTextAtSize((cur + word).trimEnd(), size) <= maxW) { cur += word; continue; }
      if (cur.trim()) out.push(cur.trimEnd());
      cur = word.trimStart();
      while (f.widthOfTextAtSize(cur.trimEnd(), size) > maxW) {
        const letters = [...cur];
        let n = 1;
        while (n < letters.length && f.widthOfTextAtSize(letters.slice(0, n + 1).join(''), size) <= maxW) n += 1;
        out.push(letters.slice(0, n).join(''));
        cur = letters.slice(n).join('');
      }
    }
    out.push(cur);
    return out;
  };
  newPage();
  for (const block of body.split('\f')) {
    if (y < ph - margin - size) newPage();
    for (const raw of block.split('\n')) {
      for (const line of wrap(raw)) {
        if (y < margin) newPage();
        if (line) f.draw(page, line, { x: margin, y, size, color: rgb(0.08, 0.08, 0.08) });
        y -= lineH;
      }
    }
  }
  return save(doc);
}

// Put a signature image (PNG) on one page. `box` is where it goes on the page
// as people see it: fractions of the width and height from the top-left.
// `date`, when given, is written just under the signature (or above it, when
// the signature sits on the bottom edge).
export async function signPdf(bytes, { page: index = 0, image, box, date = '' }) {
  if (!image) throw new ToolError('Draw or type your signature first.');
  const doc = await loadPdf(bytes);
  const page = doc.getPage(Math.min(Math.max(0, index), doc.getPageCount() - 1));
  const f = visualFrame(page);
  const png = await doc.embedPng(image);
  const w = box.w * f.width;
  const h = box.h * f.height;
  const vx = box.x * f.width;
  const vy = f.height - (box.y + box.h) * f.height;
  const at = f.toPage(vx, vy);
  page.drawImage(png, { x: at.x, y: at.y, width: w, height: h, rotate: degrees(f.rotation) });
  if (date) {
    const text = String(date);
    const font = await withAllLetters(doc, await doc.embedFont(StandardFonts.Helvetica), [text]);
    const size = Math.min(14, Math.max(7, h * 0.22));
    const below = vy - size * 1.3;
    const ty = below >= 2 ? below : vy + h + size * 0.4;
    const p = f.toPage(vx, ty);
    font.draw(page, text, { x: p.x, y: p.y, size, color: rgb(0.1, 0.1, 0.1), rotate: degrees(f.rotation) });
  }
  return save(doc);
}
