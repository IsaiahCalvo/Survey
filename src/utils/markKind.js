/**
 * markKind.js — the ONE place that says what a mark is called (KAL-975).
 *
 * The Annotations list and its CSV, Properties, History, Comments, the
 * library, a Space's CSV and the PDF / XFDF subject each had their own table,
 * and each got some marks wrong: a hyperlink read "Rectangle", a stamp "text
 * box", a redaction "text highlight", an imported note "Rectangle". They all
 * ask here now. A new kind of mark is added here and nowhere else.
 *
 * Pure, no imports (historyFeed.js and the PDF export both read it).
 */

// key: [one, many, in a sentence (with its article), glyph in src/Icons.jsx].
const KINDS = Object.freeze({
  cloud: ['Cloud', 'Clouds', 'a cloud', 'shapeCloud'],
  callout: ['Callout', 'Callouts', 'a callout', 'callout'],
  text: ['Text box', 'Text boxes', 'a text box', 'textBox'],
  note: ['Note', 'Notes', 'a note', 'stickyNote'],
  rect: ['Rectangle', 'Rectangles', 'a rectangle', 'rect'],
  ellipse: ['Ellipse', 'Ellipses', 'an ellipse', 'ellipse'],
  polygon: ['Polygon', 'Polygons', 'a polygon', 'polygon'],
  polyline: ['Polyline', 'Polylines', 'a polyline', 'polyline'],
  line: ['Line', 'Lines', 'a line', 'line'],
  arrow: ['Arrow', 'Arrows', 'an arrow', 'arrow'],
  measure: ['Measurement', 'Measurements', 'a measurement', 'tapeMeasure'],
  counter: ['Counter', 'Counters', 'a counter', 'counter'],
  pen: ['Pen', 'Pen strokes', 'a pen stroke', 'pen'],
  highlighter: ['Highlighter', 'Highlighter strokes', 'a highlighter stroke', 'highlighterTool'],
  tape: ['Tape', 'Tape strips', 'a tape strip', 'tape'],
  markup: ['Text highlight', 'Text highlights', 'a text highlight', 'textHighlightTool'],
  underline: ['Underline', 'Underlines', 'an underline', 'textUnderlineTool'],
  strikeout: ['Strikethrough', 'Strikethroughs', 'a strikethrough', 'textStrikeTool'],
  squiggly: ['Squiggle', 'Squiggles', 'a squiggle', 'textSquiggleTool'],
  redaction: ['Redaction', 'Redactions', 'a redaction', 'textRedactTool'],
  link: ['Hyperlink', 'Hyperlinks', 'a hyperlink', 'hyperlink'],
  stamp: ['Stamp', 'Stamps', 'a stamp', 'stamp'],
  signature: ['Signature', 'Signatures', 'a signature', 'signature'],
  image: ['Image', 'Images', 'an image', 'image'],
  equation: ['Equation', 'Equations', 'an equation', 'equation'],
  audioNote: ['Audio note', 'Audio notes', 'an audio note', 'audioNote'],
  surveyMarker: ['Survey Marker', 'Survey Markers', 'a Survey Marker', 'survey'],
  space: ['Space', 'Spaces', 'a space', 'spaces'],
  region: ['Region', 'Regions', 'a region', 'spaces'],
  formField: ['Form field', 'Form fields', 'a form field', 'textBox'],
  mark: ['Other mark', 'Other marks', 'a mark', 'shapes'],
});

export const MARK_KIND_KEYS = Object.freeze(Object.keys(KINDS));
const of = (kind) => KINDS[kind] || KINDS.mark;

/** "Rectangle" */
export const markKindTitle = (kind) => of(kind)[0];
/** "Rectangles" */
export const markKindTitles = (kind) => of(kind)[1];
/** "a rectangle" */
export const markKindPhrase = (kind) => of(kind)[2];
/** "rectangle" */
export const markKindNoun = (kind) => of(kind)[2].replace(/^an? /, '');
/** The kind's glyph in src/Icons.jsx. */
export const markKindGlyph = (kind) => of(kind)[3];

// Text marks: the app's markupType and the PDF's own subtype.
const TEXT_MARKS = Object.freeze({
  highlight: 'markup', underline: 'underline', strikeout: 'strikeout', squiggly: 'squiggly', redact: 'redaction', link: 'link',
});

// The stored (or logged) type word, once nothing more telling is on the mark.
const BY_TYPE = Object.freeze({
  rect: 'rect', rectangle: 'rect', square: 'rect',
  ellipse: 'ellipse', circle: 'ellipse', oval: 'ellipse',
  line: 'line', arrow: 'arrow', polyline: 'polyline', polygon: 'polygon', cloud: 'cloud',
  path: 'pen', ink: 'pen', pen: 'pen', freehand: 'pen',
  textbox: 'text', text: 'text', freetext: 'text', 'i-text': 'text',
  image: 'image', stamp: 'stamp', note: 'note', tape: 'tape',
  'text-markup': 'markup', textmarkup: 'markup',
  space: 'space', region: 'region',
  // A typed-in or ticked PDF form field is saved as a 'form-field' object.
  'form-field': 'formField',
});

/**
 * What a mark is, as a key of the table above. `typeWord` is what the caller
 * already knows about its type (a History row's annotationType), used when
 * the mark itself does not say, or is gone.
 */
export function markKindOf(object, typeWord = null) {
  const data = object?.data || {};
  const type = String(typeWord || data.type || object?.type || '').toLowerCase();
  const pdfType = String(object?.pdfAnnotationType || data.pdfAnnotationType || '');
  const drawnAs = String(object?.type || type).toLowerCase();

  const words = `${type} ${String(data.type || '').toLowerCase()}`;

  if (words.includes('callout')) return 'callout'; // drawn as a group
  if (words.includes('survey')) return 'surveyMarker';
  if (words.includes('counter')) return 'counter'; // drawn as a circle
  if (data.measure?.kind || data.measurement || data.type === 'measurement') return 'measure';
  // A stamp is drawn as a text box, a group or a picture.
  if (data.type === 'stamp' || data.stamp || data.stampPreset) return 'stamp';
  if (typeof data.equation?.tex === 'string') return 'equation';
  if (data.audio?.src) return 'audioNote';
  if (data.signature === true) return 'signature';
  // A sticky note and a hyperlink are drawn as rectangles.
  if (data.type === 'note' || data.pdfNoteGlyph === 'note') return 'note';
  if (data.link && typeof data.link === 'object') return 'link';
  const textMark = TEXT_MARKS[String(data.markupType || '').toLowerCase()]
    || (['Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Redact', 'Link'].includes(pdfType) ? TEXT_MARKS[pdfType.toLowerCase()] : null);
  if (textMark) return textMark;
  if (data.insertedImage === true) return 'image'; // a picture put on the page, kept as a PDF stamp
  if (pdfType === 'Stamp' && drawnAs === 'image') return 'stamp';
  // The tool that drew it wins over the stored shape: an arrow is a "line"
  // with arrowheads, highlighter and tape strokes are pen paths.
  if (data.tape === true) return 'tape';
  const tool = String(object?.tool || data.tool || '').toLowerCase();
  if (tool === 'arrow' || data.type === 'arrow') return 'arrow';
  if (tool === 'highlighter' || type.includes('highlighter')) return 'highlighter';
  if ((drawnAs === 'line' || drawnAs === 'group') && data.arrowheadStyle && data.arrowheadStyle !== 'none') return 'arrow';
  // The Cloud tool saves a rectangle, ellipse or polygon with a bump size
  // (pdfCloudIntensity); a clouded text box is still a text box.
  const cloudy = data.lineStyle === 'cloud' || data.style?.lineStyle === 'cloud' || data.cloud === true
    || data.borderStyle === 'cloud' || type.includes('cloud') || data.pdfCloudIntensity != null;
  if (cloudy && BY_TYPE[drawnAs] !== 'text' && BY_TYPE[type] !== 'text') return 'cloud';
  return BY_TYPE[type] || TEXT_MARKS[type] || BY_TYPE[drawnAs] || 'mark';
}
