// A page's form fields, for a picture of the page (Copy area as image, the
// Home card). The viewer draws the fields as live boxes over the page, so the
// page's own drawing leaves them out, and a picture lost the boxes and what
// was typed in them (KAL-1018). The PDF's other marks stay off: the app draws
// its own copies of those.
const ANNOTATIONS_OFF = 0;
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

/** What `page.render` needs so the picture has the page's form fields as they are filled in now. */
export async function pageFormRenderOptions(page) {
  let fields = [];
  try {
    fields = (await page.getAnnotations({ intent: 'display' })).filter((mark) => mark?.subtype === 'Widget');
  } catch { /* the page without its fields is still a picture */ }
  if (!fields.length) return { annotationMode: ANNOTATIONS_OFF };
  return {
    annotationMode: ANNOTATIONS_WITH_TYPED_VALUES,
    operationsFilter: onlyTheseFields(new Set(fields.map((field) => String(field.id)))),
  };
}
