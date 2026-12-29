// The part of a pdf-lib page people see, as { x, y, width, height }. pdf-lib
// gives the crop box raw: its corners may be back to front and it may be
// larger than the page (KAL-1052).
import { shownPageBox } from '../../supabase/functions/_shared/suite/pdfShownBox.js';

export function shownPageRect(page) {
  const { left, bottom, width, height } = shownPageBox(page);
  return { x: left, y: bottom, width, height };
}
