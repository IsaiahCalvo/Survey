/**
 * How a text box or callout wraps its lines (Drawboard PDF Pro trial audit
 * 2026-11-09: Survey split "confirm" into "c / onfirm"; Drawboard wraps at
 * spaces).
 *
 * Marks made before beta flag 'word-wrap' keep the old break-anywhere wrap,
 * so no saved box re-flows and clips its last line. A mark that asks for word
 * wrap carries it with it:
 *   - a text box: fabric's own switch, `splitByGrapheme: false` (the PDF
 *     export already honoured it);
 *   - a callout: `style.wrapWords: true`.
 *
 * Every surface that lays the text out (screen, live editor, height
 * measurer, canvas proxy, PDF export) reads the mode from here, so they all
 * break lines at the same places. Pure and worker-safe: no DOM, no flags.
 */
import { linePieces } from './linePieces.js';
import { segmentGraphemes } from './textGraphemes.js';

/** Does this text box (or callout projection) wrap at spaces? */
export function textWrapsWords(obj) {
  return obj?.splitByGrapheme === false;
}

/** Does this callout wrap at spaces? */
export function calloutWrapsWords(callout) {
  return callout?.style?.wrapWords === true;
}

/**
 * The CSS for the wrap. Word wrap breaks at spaces and inside a word only
 * when that one word is wider than the box; it also breaks between CJK
 * characters, which have no spaces.
 */
export function wrapTextCss(wrapWords) {
  return wrapWords
    ? { wordWrap: 'break-word', wordBreak: 'normal', overflowWrap: 'anywhere' }
    : { wordWrap: 'break-word', wordBreak: 'break-all' };
}

/**
 * A paragraph as the words and the space runs between them, each as whole
 * clusters. A "word" ends where the browser may end a line: at a space, and
 * after the hyphen of "wall-mounted", round a long dash, between CJK letters
 * and between Thai words (linePieces.js).
 */
export function wrapTokens(paragraph) {
  const out = [];
  for (const piece of linePieces(paragraph)) {
    const word = piece.replace(/[ \t]+$/, '');
    if (word) out.push({ space: false, clusters: segmentGraphemes(word) });
    if (word.length < piece.length) out.push({ space: true, clusters: [...piece.slice(word.length)] });
  }
  return out;
}

/**
 * One paragraph (no line breaks) as lines no wider than `maxWidth`.
 * `measure(text)` gives a run's width. Clusters are never split (an emoji is
 * one cluster). Word mode: a run of spaces rides on the line it ends, as in
 * CSS pre-wrap; it is not trimmed, because CSS keeps hanging spaces too.
 */
export function wrapParagraph(paragraph, maxWidth, measure, { wrapWords = false } = {}) {
  const words = String(paragraph ?? '');
  const fits = (value) => {
    try { return measure(value) <= maxWidth; } catch { return true; }
  };
  const lines = [];
  const byCluster = (start, list) => {
    let line = start;
    for (const cluster of list) {
      if (line && !fits(line + cluster)) {
        lines.push(line);
        line = cluster;
      } else {
        line += cluster;
      }
    }
    return line;
  };
  if (!wrapWords) {
    lines.push(byCluster('', segmentGraphemes(words)));
    return lines;
  }
  let line = '';
  for (const token of wrapTokens(words)) {
    const text = token.clusters.join('');
    if (token.space || fits(line + text)) {
      line += text;
      continue;
    }
    if (/\S/.test(line)) {
      lines.push(line);
      line = '';
    }
    line = byCluster(line, token.clusters);
  }
  lines.push(line);
  return lines;
}
