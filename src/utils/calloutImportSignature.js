// Tells whether a callout that came with a PDF was changed in Survey since.
//
// Callouts are edited through several paths (drag, resize, text, style bar),
// so instead of a flag every path must set, the import keeps a short signature
// of what the callout looked like. While it still matches, the export leaves
// the PDF's own annotation alone; once it differs, Survey's copy replaces it.

const round = (value) => Math.round((Number(value) || 0) * 10000) / 10000;
const STYLE_KEYS = [
  'borderColor', 'borderOpacity', 'lineThickness', 'arrowheadStyle', 'lineStyle', 'cloudIntensity',
  'fillColor', 'fillOpacity', 'fontFamily', 'fontSize', 'fontColor',
  'bold', 'italic', 'underline', 'strikethrough', 'textAlign',
];

export function calloutImportSignature(callout) {
  const style = callout?.style || {};
  return JSON.stringify([
    round(callout?.arrowTip?.x), round(callout?.arrowTip?.y),
    round(callout?.knee?.x), round(callout?.knee?.y),
    round(callout?.textBoxPosition?.x), round(callout?.textBoxPosition?.y),
    round(callout?.textBoxWidth), round(callout?.textBoxHeight),
    String(callout?.text || ''),
    STYLE_KEYS.map((key) => style[key] ?? null),
    // Added only when moved off the middle, so callouts imported before this
    // existed still match their stored signature.
    ...(style.verticalAlign && style.verticalAlign !== 'middle' ? [style.verticalAlign] : []),
  ]);
}

export function importedCalloutWasEdited(callout) {
  return typeof callout?.pdfImportSignature === 'string'
    && callout.pdfImportSignature !== calloutImportSignature(callout);
}
