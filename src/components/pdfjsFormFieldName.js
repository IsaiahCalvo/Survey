/**
 * The name a screen reader says for a PDF form field (#2221).
 *
 * Plain rule, no guessing from the page: the field's own alternate name (the
 * PDF's /TU, which pdf.js hands over as `alternativeText`) when the file has
 * one, else the field's own name (/T, the last part of its full name). Words
 * printed near the field on the page are never matched to it: which caption
 * belongs to which box is a guess.
 */
export function pdfFormFieldAccessibleName(widget) {
  const alt = typeof widget?.alternativeText === 'string' ? widget.alternativeText.trim() : '';
  if (alt) return alt;
  const full = typeof widget?.fieldName === 'string' ? widget.fieldName.trim() : '';
  if (!full) return null;
  const own = full.split('.').pop().trim();
  return own || null;
}
