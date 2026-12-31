// Survey report as a PDF (nightly flag 'survey-report'): the same report
// kit blocks and numbers as the PowerPoint (surveyReportPlan), drawn with
// pdf-lib on landscape Letter pages. A table too long for a page carries on
// to the next with its header repeated.
import { surveyReportPlan } from './surveyReportPptx.js';
import { reportKitFor } from './reportKits/index.js';
import { drawMiniMap } from './surveyReportMiniMaps.js';
import {
  buildTextFontRuns,
  drawTextRun,
  embedEmojiRasters,
  embedUnicodeFallbackFonts,
  EMOJI_BASELINE_DROP_EM,
  fontCoversCodePoint,
  isEmojiGrapheme,
  segmentGraphemes,
  widthOfTextRunsAtSize,
} from '../utils/pdfUnicodeText.js';

const PAGE = [792, 612]; // Letter, landscape
const M = 48; // page margin
const STATUS_HEX = { Done: '0CA30C', 'Partly done': 'FAB219', 'Not started': 'A6A6A6' };

export async function buildSurveyReportPdf(PDFLib, input) {
  const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;
  const plan = surveyReportPlan(input);
  const kit = input?.kit || reportKitFor(input?.template);
  const doc = await PDFDocument.create();
  doc.setTitle(plan.title);
  doc.setProducer('Survey');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const hex = (h) => rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
  const INK = hex('1F2329');
  const MUTED = hex('5B6270');
  const RULE = hex('D9DCE1');
  const PIN = hex('E53935');
  // The plan itself, for the crops beside each issue (when the caller has it).
  let planPdf = null;
  if (input?.sourcePdfBytes) {
    try {
      planPdf = await PDFDocument.load(await (await import('../utils/plainPdf.js')).plainPdfBytes(input.sourcePdfBytes), { updateMetadata: false });
    } catch (err) {
      console.warn('[survey report] plan crops left out: the plan PDF could not be read', err?.message || err);
    }
  }

  // Helvetica only draws Latin text. The app's own fallback fonts, the ones a
  // marked-up PDF export uses, draw the rest; "?" stands in only for a
  // character no font has.
  const words = JSON.stringify(plan);
  const samples = [{ text: words, fontSize: 24 }, { text: words, fontSize: 24, cut: 'Bold' }];
  const emoji = await embedEmojiRasters(doc, { samples });
  const fallbacks = await embedUnicodeFallbackFonts(doc, {
    texts: samples, probeFont: font, hasEmojiRaster: !!emoji?.complete,
  });
  const drawable = (unit) => (emoji && isEmojiGrapheme(unit) && emoji.lookup(unit, 12)) || [...unit].every((ch) => {
    const code = ch.codePointAt(0);
    return fontCoversCodePoint(font, code) || fallbacks.some((f) => fontCoversCodePoint(f, code)) || /\p{Cf}|\p{Variation_Selector}/u.test(ch);
  });
  const safe = (value) => segmentGraphemes(String(value ?? '').replace(/[\t\r]/g, ' ')).map((unit) => (drawable(unit) ? unit : '?')).join('');
  const runsOf = (s, size, f) => buildTextFontRuns(s, f, fallbacks, { emojiStore: emoji, fontSize: size }).runs;
  const width = (s, size, f = font) => widthOfTextRunsAtSize(runsOf(s, size, f), size);
  const wrap = (value, size, maxWidth, f = font) => {
    const lines = [];
    // Split before safe(): the fonts cannot draw a line break, so safe()
    // would turn it into "?".
    for (const para of String(value ?? '').split('\n').map(safe)) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (width(next, size, f) <= maxWidth) { line = next; continue; }
        if (line) lines.push(line);
        // A word wider than the cell is cut to fit.
        // Whole characters only: an accent or an emoji part stays with its own.
        let rest = segmentGraphemes(word);
        while (rest.length > 1 && width(rest.join(''), size, f) > maxWidth) {
          let n = rest.length - 1;
          while (n > 1 && width(rest.slice(0, n).join(''), size, f) > maxWidth) n -= 1;
          lines.push(rest.slice(0, n).join(''));
          rest = rest.slice(n);
        }
        line = rest.join('');
      }
      lines.push(line);
    }
    return lines;
  };
  // One line, ending in "..." when there is more.
  const oneLine = (value, size, maxWidth, f = font) => {
    const lines = wrap(value, size, maxWidth, f);
    if (lines.length < 2) return lines[0] || '';
    let line = `${lines[0]} ${lines[1]}`;
    while (line && width(`${line}...`, size, f) > maxWidth) line = segmentGraphemes(line).slice(0, -1).join('').trimEnd();
    return `${line}...`;
  };
  const text = (page, value, x, y, { size = 12, f = font, color = INK } = {}) => {
    let at = x;
    for (const run of runsOf(safe(value), size, f)) {
      if (run.emojiImage) {
        page.drawImage(run.emojiImage, { x: at, y: y - size * EMOJI_BASELINE_DROP_EM, width: size, height: size });
      } else drawTextRun(page, run, { x: at, y, size, color });
      at += widthOfTextRunsAtSize([run], size);
    }
  };

  const newPage = (title) => {
    const page = doc.addPage(PAGE);
    if (title) text(page, title, M, PAGE[1] - M - 22, { size: 22, f: bold });
    return page;
  };
  const progressPage = () => {
    const page = newPage('Progress');
    text(page, plan.headline, M, PAGE[1] - M - 46, { size: 12, color: MUTED });
    return page;
  };

  // A table that pages: columns as fractions of the width; wrapped cells.
  const table = (title, head, rows, fractions, size = 10) => {
    const w = PAGE[0] - 2 * M;
    const cols = fractions.map((f) => f * w);
    const pad = 5;
    const lineH = size * 1.25;
    const top = PAGE[1] - M - 44;
    let page = newPage(title);
    let y = top;
    const continuePage = () => {
      page = newPage(`${title} (continued)`);
      y = top;
      drawRow(head, { header: true });
    };
    // A row taller than what is left goes to the next page; a row taller
    // than a whole page is split across pages, line by line.
    const drawRow = (cells, { header = false } = {}) => {
      const f = header ? bold : font;
      let wrapped = cells.map((c, i) => wrap(c, size, cols[i] - 2 * pad, f));
      let fresh = header;
      for (;;) {
        const tall = Math.max(...wrapped.map((l) => l.length));
        const room = Math.floor((y - M - 2 * pad) / lineH);
        if (!fresh && tall > room) { continuePage(); fresh = true; continue; }
        const n = Math.min(tall, Math.max(1, room));
        let x = M;
        wrapped.forEach((lines, i) => {
          lines.slice(0, n).forEach((l, j) => text(page, l, x + pad, y - pad - size - j * lineH + 2, { size, f, color: header ? MUTED : INK }));
          x += cols[i];
        });
        y -= n * lineH + 2 * pad;
        page.drawLine({ start: { x: M, y }, end: { x: M + w, y }, thickness: 0.5, color: RULE });
        if (n >= tall) return;
        wrapped = wrapped.map((lines) => lines.slice(n));
        continuePage();
        fresh = true;
      }
    };
    drawRow(head, { header: true });
    rows.forEach((r) => drawRow(r));
  };

  // "Where the issues are": a card per placed item with an issue, a crop of
  // the plan around it (surveyReportMiniMaps), three across and two down.
  const issueMaps = async () => {
    if (!planPdf) return;
    const sourcePages = planPdf.getPages();
    const cards = plan.issueRows
      .map((r) => ({ ...r, marker: input?.markers?.[r.id] }))
      .filter((r) => r.marker?.bounds && sourcePages[(r.marker.pageNumber || 0) - 1])
      .sort((a, b) => (a.marker.pageNumber - b.marker.pageNumber) || String(a.item).localeCompare(String(b.item), undefined, { numeric: true }));
    if (!cards.length) return;
    const gap = 16;
    const cardW = (PAGE[0] - 2 * M - 2 * gap) / 3;
    const top = PAGE[1] - M - 44;
    const cardH = (top - M - gap) / 2;
    const mapH = cardH - 70;
    let page = null;
    for (let i = 0; i < cards.length; i += 1) {
      const slot = i % 6;
      if (slot === 0) page = newPage(i ? 'Where the issues are (continued)' : 'Where the issues are');
      const card = cards[i];
      const x = M + (slot % 3) * (cardW + gap);
      const yTop = top - Math.floor(slot / 3) * (cardH + gap);
      const box = { x, y: yTop - mapH, width: cardW, height: mapH };
      let drawn = false;
      try {
        drawn = await drawMiniMap({
          doc, page, sourcePage: sourcePages[card.marker.pageNumber - 1], bounds: card.marker.bounds, box, rgb, degrees, ink: RULE, pin: PIN,
        });
      } catch (err) {
        console.warn('[survey report] a plan crop could not be drawn', err?.message || err);
      }
      if (!drawn) {
        page.drawRectangle({ x: box.x, y: box.y, width: box.width, height: box.height, borderColor: RULE, borderWidth: 0.75 });
        text(page, 'No plan view', box.x + 10, box.y + box.height / 2, { size: 10, color: MUTED });
      }
      let y = box.y - 14;
      text(page, oneLine(card.item, 11, cardW, bold), x, y, { size: 11, f: bold });
      y -= 13;
      const where = ` · Page ${card.marker.pageNumber}`;
      text(page, `${oneLine(card.category, 9, cardW - width(where, 9))}${where}`, x, y, { size: 9, color: MUTED });
      const lines = wrap(card.lines, 9, cardW);
      lines.slice(0, 3).forEach((l, j) => {
        const last = j === 2 && lines.length > 3;
        text(page, last ? `${l.replace(/.{0,2}$/, '')}...` : l, x, y - 12 - j * 11, { size: 9 });
      });
    }
  };

  const BLOCKS = {
    cover() {
      const page = newPage();
      const lines = wrap(plan.title, 34, PAGE[0] - 2 * M - 20, bold);
      lines.forEach((l, i) => text(page, l, M + 10, 360 - i * 40, { size: 34, f: bold }));
      wrap(plan.subtitle, 15, PAGE[0] - 2 * M - 20)
        .forEach((l, i) => text(page, l, M + 10, 360 - lines.length * 40 - 6 - i * 20, { size: 15, color: MUTED }));
    },
    totals() {
      const page = progressPage();
      const tileW = (PAGE[0] - 2 * M - 4 * 12) / 5;
      plan.tiles.forEach((tile, i) => {
        const x = M + i * (tileW + 12);
        const y = PAGE[1] - M - 130;
        page.drawRectangle({ x, y, width: tileW, height: 64, borderColor: RULE, borderWidth: 1, color: rgb(1, 1, 1) });
        text(page, tile.value, x + 12, y + 30, { size: 24, f: bold });
        text(page, tile.label, x + 12, y + 12, { size: 10, color: MUTED });
      });
      return page;
    },
    chart(block, shared) {
      const page = shared || progressPage();
      const top = shared ? PAGE[1] - M - 160 : PAGE[1] - M - 70;
      const bottom = M;
      if (!plan.chart.categories.length) {
        text(page, 'No survey items yet.', M, top - 20, { size: 13, color: MUTED });
        return;
      }
      const series = plan.chart.series;
      if (block.style === 'pie') {
        const t = plan.totals;
        const parts = [['Done', t.done], ['Partly done', t.partly], ['Not started', t.notStarted]].filter(([, v]) => v > 0);
        const total = parts.reduce((n, [, v]) => n + v, 0);
        const r = Math.min(150, (top - 30 - bottom) / 2);
        const cx = M + r + 20;
        const cy = bottom + (top - 30 - bottom) / 2;
        if (parts.length === 1) page.drawCircle({ x: cx, y: cy, size: r, color: hex(STATUS_HEX[parts[0][0]]) });
        else {
          let a0 = -Math.PI / 2;
          for (const [name, v] of parts) {
            const a1 = a0 + (v / total) * Math.PI * 2;
            // drawSvgPath measures y downwards from (x, y).
            const p = (a) => `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
            page.drawSvgPath(`M 0 0 L ${p(a0)} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)} Z`, {
              x: cx, y: cy, color: hex(STATUS_HEX[name]), borderColor: rgb(1, 1, 1), borderWidth: 1.5,
            });
            a0 = a1;
          }
        }
        parts.forEach(([name, v], i) => {
          const y = cy + 30 - i * 26;
          page.drawRectangle({ x: cx + r + 40, y: y - 1, width: 11, height: 11, color: hex(STATUS_HEX[name]) });
          text(page, `${name}: ${v} (${Math.round((v / total) * 100)}%)`, cx + r + 58, y, { size: 13 });
        });
        return;
      }
      // Stacked horizontal bars, one per category, top-down like the table,
      // under a legend.
      let lx = M;
      for (const s of series) {
        page.drawRectangle({ x: lx, y: top - 10, width: 10, height: 10, color: hex(s.color) });
        text(page, s.name, lx + 14, top - 9, { size: 10, color: MUTED });
        lx += 26 + width(s.name, 10);
      }
      // Room for the longest category name, up to a third of the page.
      const labelW = Math.min(250, Math.max(170, ...plan.chart.categories.map((c) => width(safe(c), 10) + 10)));
      const n = plan.chart.categories.length;
      const rowH = Math.min(30, (top - 24 - bottom) / n);
      const max = Math.max(1, ...plan.chart.categories.map((_, i) => series.reduce((sum, s) => sum + s.values[i], 0)));
      const barW = PAGE[0] - 2 * M - labelW - 40;
      plan.chart.categories.forEach((name, i) => {
        const y = top - 24 - (i + 1) * rowH;
        text(page, oneLine(name, 10, labelW - 8), M, y + rowH / 2 - 4, { size: 10 });
        let x = M + labelW;
        let sum = 0;
        for (const s of series) {
          const v = s.values[i];
          if (!v) continue;
          const w = (v / max) * barW;
          page.drawRectangle({ x, y: y + rowH * 0.2, width: w, height: rowH * 0.6, color: hex(s.color) });
          x += w;
          sum += v;
        }
        text(page, String(sum), x + 6, y + rowH / 2 - 4, { size: 10, color: MUTED });
      });
    },
    table() {
      if (!plan.categoryRows.length) return;
      table('By category', ['Category', 'Items', 'Done', 'Partly done', 'Not started', 'With issues'], plan.categoryRows, [0.38, 0.124, 0.124, 0.124, 0.124, 0.124], 11);
    },
    issues() {
      if (!plan.issueRows.length) {
        const page = newPage('Issues');
        text(page, 'No issues found.', M, PAGE[1] - M - 60, { size: 13, color: MUTED });
        return;
      }
      if (plan.hasFollowUp) {
        table('Issues', ['Category', 'Item', 'Lines with a problem answer', 'Follow-up'], plan.issueRows.map((r) => [r.category, r.item, r.lines, r.followUp]), [0.17, 0.15, 0.38, 0.3], 10);
      } else {
        table('Issues', ['Category', 'Item', 'Lines with a problem answer'], plan.issueRows.map((r) => [r.category, r.item, r.lines]), [0.22, 0.2, 0.58], 10);
      }
      return issueMaps();
    },
  };

  let shared = null;
  for (const block of kit.blocks) {
    const draw = BLOCKS[block.type];
    const previous = shared;
    shared = null;
    if (!draw) continue;
    const page = await draw(block, block.type === 'chart' ? previous : null);
    if (block.type === 'totals') shared = page;
  }
  if (!doc.getPageCount()) newPage(plan.title);
  return doc.save();
}

/** "<template> report.pdf" without unsafe characters. */
export function surveyReportPdfFileName(template) {
  const base = String(template?.name || 'Survey').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Survey';
  return `${base} report.pdf`;
}

// The plan's own bytes for the crops: the opened file, else the stored copy.
// A plan we cannot read only leaves the crops out.
async function planBytesOf(planFile) {
  try {
    if (typeof planFile?.arrayBuffer === 'function') return new Uint8Array(await planFile.arrayBuffer());
    if (planFile?.filePath) {
      const { supabase } = await import('../supabaseClient');
      const { data, error } = await supabase.storage.from('documents').download(planFile.filePath);
      if (!error && data) return new Uint8Array(await data.arrayBuffer());
    }
  } catch (err) {
    console.warn('[survey report] plan crops left out: could not read the plan', err?.message || err);
  }
  return null;
}

export async function downloadSurveyReportPdf(input) {
  const PDFLib = await import('pdf-lib');
  const sourcePdfBytes = input?.sourcePdfBytes || await planBytesOf(input?.planFile);
  const bytes = await buildSurveyReportPdf(PDFLib, { ...input, sourcePdfBytes });
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = surveyReportPdfFileName(input?.template);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return link.download;
}
