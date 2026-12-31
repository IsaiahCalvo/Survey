import { type Color, degrees, type PDFDocument, type PDFFont, type PDFPage } from "pdf-lib";
import * as unicodeText from "./pdfUnicodeText.js";

type TextRun = { text: string; font: PDFFont };
type Fallbacks = readonly unknown[];
/** Words to come, with the weight and slant they are drawn in when not plain. */
export type WordsSample = string | { text: string; cut: "Regular" | "Bold" | "Italic" | "BoldItalic" };
const letters = unicodeText as unknown as {
  embedUnicodeFallbackFonts: (pdf: PDFDocument, needs: { texts: readonly WordsSample[]; probeFont: PDFFont }) => Promise<Fallbacks>;
  buildTextFontRuns: (text: string, font: PDFFont, fallbacks: Fallbacks) => { runs: TextRun[]; dropped: number[] };
  drawTextRun: (page: PDFPage, run: TextRun, options: object) => void;
  widthOfTextRunsAtSize: (runs: readonly TextRun[], size: number) => number;
};

export type AnyScriptWords = {
  widthOf: (line: string, font: PDFFont, size: number) => number;
  draw: (page: PDFPage, line: string, at: { x: number; y: number; font: PDFFont; size: number; color: Color; turn?: number }) => void;
};

/**
 * Words of an imported drawing or sheet on a PDF page, in any script. Letters
 * the standard fonts lack (″, Ω, Cyrillic, Chinese, Arabic…) come from the app's
 * own fonts, fetched only when `texts` use them.
 */
export async function anyScriptWords(pdf: PDFDocument, texts: readonly WordsSample[], probeFont: PDFFont): Promise<AnyScriptWords> {
  const fallbacks = await letters.embedUnicodeFallbackFonts(pdf, { texts, probeFont });
  const plainLetters = new Set(probeFont.getCharacterSet());
  /** The line in runs of one font each, or null when the standard font has every letter. */
  const runsOf = (line: string, font: PDFFont): TextRun[] | null => {
    if ([...line].every((one) => plainLetters.has(one.codePointAt(0)!))) return null;
    const { runs, dropped } = letters.buildTextFontRuns(line, font, fallbacks);
    // A letter no font has shows as a question mark, so nobody reads the words as whole.
    return dropped.length ? letters.buildTextFontRuns([...line].map((one) => dropped.includes(one.codePointAt(0)!) ? "?" : one).join(""), font, fallbacks).runs : runs;
  };
  return {
    widthOf(line, font, size) {
      const runs = runsOf(line, font);
      return runs ? letters.widthOfTextRunsAtSize(runs, size) : font.widthOfTextAtSize(line, size);
    },
    draw(page, line, { x, y, font, size, color, turn = 0 }) {
      const rotate = degrees(turn * 180 / Math.PI);
      let along = 0;
      for (const run of runsOf(line, font) ?? [{ text: line, font }]) {
        letters.drawTextRun(page, run, { x: x + along * Math.cos(turn), y: y + along * Math.sin(turn), size, rotate, color });
        along += letters.widthOfTextRunsAtSize([run], size);
      }
    },
  };
}
