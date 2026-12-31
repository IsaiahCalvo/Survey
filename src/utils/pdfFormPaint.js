// A page's form fields, for a picture of the page (Copy area as image, the
// Home card). The viewer draws the fields as live boxes over the page, so the
// page's own drawing leaves them out, and a picture lost the boxes and what
// was typed in them (KAL-1018). The PDF's other marks stay off: the app draws
// its own copies of those.
const ANNOTATIONS_OFF = 0;
const ANNOTATIONS_AS_IN_THE_FILE = 1;
const ANNOTATIONS_WITH_TYPED_VALUES = 3;
const OP_DEPENDENCY = 1;
const OP_BEGIN_ANNOTATION = 80;
const OP_END_ANNOTATION = 81;

/** Tells pdf.js which drawing steps to run: the page and `fieldIds`, no other mark of the PDF. */
export function onlyTheseFields(fieldIds) {
  let skipping = false;
  return (index, { fnArray, argsArray }) => {
    const step = fnArray[index];
    if (step === OP_BEGIN_ANNOTATION) skipping = !fieldIds.has(String(argsArray[index]?.[0]));
    // A skipped mark's font or picture may be the one a kept field waits for.
    const run = !skipping || step === OP_DEPENDENCY;
    if (step === OP_END_ANNOTATION) skipping = false;
    return run;
  };
}

// Marks the app draws itself (SUPPORTED_SUBTYPES in pdfAnnotationImporter.js)
// and the note bubble that belongs to one.
const APP_DRAWS = new Set(['Ink', 'Highlight', 'FreeText', 'Square', 'Circle', 'Line', 'PolyLine', 'Polygon', 'Text', 'Underline', 'StrikeOut', 'Squiggly', 'Link', 'Redact', 'Caret', 'Stamp', 'Popup']);

/**
 * A mark with its own picture in the file that nothing else in the app draws:
 * a digital signature (an engineer's seal), a button or a picture field, a
 * watermark, a 3D view, a kind only one program knows. It is drawn as part of
 * the page. Left out, a signed sheet looked unsigned (KAL-1053).
 */
export function isDrawnWithThePage(mark) {
  if (!mark?.id || mark.hasAppearance !== true) return false;
  if (mark.subtype === 'Widget') return mark.fieldType === 'Sig' || mark.pushButton === true;
  return !APP_DRAWS.has(mark.subtype);
}

const pageMarkOptions = new WeakMap();
let appDrawsThem = false;

/** For an app that draws every mark of a PDF over the page by itself (Walkthru): not twice. */
export function leaveFileMarksToTheApp(on = true) { appDrawsThem = on; }

/** What `page.render` needs to draw the page with those marks, and none that the app draws itself. */
export function pageRenderOptions(page) {
  if (appDrawsThem) return Promise.resolve({ annotationMode: ANNOTATIONS_OFF });
  let options = pageMarkOptions.get(page);
  if (!options) {
    options = Promise.resolve().then(() => page.getAnnotations({ intent: 'display' })).then((marks) => {
      const ids = marks.filter(isDrawnWithThePage).map((mark) => String(mark.id));
      return ids.length
        ? { annotationMode: ANNOTATIONS_AS_IN_THE_FILE, operationsFilter: onlyTheseFields(new Set(ids)) }
        : { annotationMode: ANNOTATIONS_OFF };
    }).catch(() => { pageMarkOptions.delete(page); return { annotationMode: ANNOTATIONS_OFF }; });
    pageMarkOptions.set(page, options);
  }
  return options;
}

/** What `page.render` needs so the picture has the page's form fields as they are filled in now. */
export async function pageFormRenderOptions(page) {
  let fields = [];
  try {
    fields = (await page.getAnnotations({ intent: 'display' })).filter((mark) => mark?.subtype === 'Widget' || isDrawnWithThePage(mark));
  } catch { /* the page without its fields is still a picture */ }
  if (!fields.length) return { annotationMode: ANNOTATIONS_OFF };
  return {
    annotationMode: ANNOTATIONS_WITH_TYPED_VALUES,
    operationsFilter: onlyTheseFields(new Set(fields.map((field) => String(field.id)))),
  };
}
