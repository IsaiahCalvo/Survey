import { keepTagInSight } from './pdfPagePresentation.js';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFObjectCopier,
  PDFRef,
  PDFStream,
  rgb,
} from 'pdf-lib';

const isRedaction = (object) => (
  object?.data?.type === 'text-markup'
  && String(object?.data?.markupType || '').toLowerCase() === 'redact'
  && Array.isArray(object?.data?.quads)
  && object.data.quads.length > 0
);

export function collectPendingRedactions(annotationsByPage = {}) {
  const byPage = {};
  let count = 0;
  Object.entries(annotationsByPage || {}).forEach(([pageKey, page]) => {
    const marks = (Array.isArray(page?.objects) ? page.objects : []).filter(isRedaction);
    if (!marks.length) return;
    byPage[Number(pageKey)] = marks;
    count += marks.length;
  });
  return { byPage, count };
}

const asUint8Array = (value) => {
  if (value instanceof Uint8Array) return value.slice();
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  }
  return new Uint8Array(value || []);
};

const asArrayBuffer = (value) => {
  const bytes = asUint8Array(value);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

async function createDefaultRedactionEngine() {
  const [{ createPdfiumEngine }, { default: wasmUrl }] = await Promise.all([
    import('@embedpdf/engines/pdfium-direct-engine'),
    import('@embedpdf/pdfium/pdfium.wasm?url'),
  ]);
  return createPdfiumEngine(wasmUrl, { fontFallback: null });
}

const taskToPromise = (task) => {
  if (task?.toPromise) return task.toPromise();
  return Promise.resolve(task);
};

const readNumberArray = (context, value) => {
  const array = context.lookup(value);
  if (!(array instanceof PDFArray)) return [];
  return array.asArray().map((item) => context.lookup(item)?.asNumber?.()).filter(Number.isFinite);
};

const rectFromPoints = (points) => {
  const xs = points.filter((_, index) => index % 2 === 0);
  const ys = points.filter((_, index) => index % 2 === 1);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const bottom = Math.min(...ys);
  const top = Math.max(...ys);
  if (![left, right, bottom, top].every(Number.isFinite) || right <= left || top <= bottom) return null;
  return { x: left, y: bottom, width: right - left, height: top - bottom };
};

const collectNativeRedactionRects = (source) => source.getPages().map((page) => {
  const annotations = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (!annotations) return [];
  return annotations.asArray().flatMap((annotationRef) => {
    const annotation = source.context.lookup(annotationRef);
    if (!(annotation instanceof PDFDict)) return [];
    const subtype = source.context.lookup(annotation.get(PDFName.of('Subtype')));
    if (subtype?.asString?.() !== '/Redact') return [];
    const quads = readNumberArray(source.context, annotation.get(PDFName.of('QuadPoints')));
    if (quads.length >= 8 && quads.length % 8 === 0) {
      return Array.from({ length: quads.length / 8 }, (_, index) => rectFromPoints(quads.slice(index * 8, index * 8 + 8))).filter(Boolean);
    }
    const rect = readNumberArray(source.context, annotation.get(PDFName.of('Rect')));
    return rect.length === 4 ? [rectFromPoints(rect)] : [];
  }).filter(Boolean);
});

const rectsOverlap = (a, b) => (
  a.x < b.x + b.width && b.x < a.x + a.width
  && a.y < b.y + b.height && b.y < a.y + a.height
);

const refKey = (ref) => (ref?.objectNumber != null ? `${ref.objectNumber} ${ref.generationNumber}` : null);

// Pull a form widget out of the AcroForm tree too, so a field whose only
// widget sat under a redaction doesn't keep its value in the file.
function removeWidgetFromForm(doc, widgetRef, widget) {
  let childRef = widgetRef;
  let child = widget;
  while (child) {
    const parentRef = child.get(PDFName.of('Parent'));
    const parent = parentRef ? doc.context.lookup(parentRef) : null;
    const kids = parent instanceof PDFDict ? parent.lookupMaybe(PDFName.of('Kids'), PDFArray) : null;
    if (!kids) {
      const fields = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)?.lookupMaybe(PDFName.of('Fields'), PDFArray);
      if (fields) {
        const at = fields.asArray().findIndex((item) => refKey(item) === refKey(childRef));
        if (at >= 0) fields.remove(at);
      }
      return;
    }
    const at = kids.asArray().findIndex((item) => refKey(item) === refKey(childRef));
    if (at >= 0) kids.remove(at);
    if (kids.size() > 0) return;
    childRef = parentRef;
    child = parent;
  }
}

/**
 * Drop every annotation that overlaps a redaction box (comments, links, form
 * widgets, Survey's own saved marks), plus their pop-ups and replies, as
 * Acrobat's Apply Redactions does. PDFium only rewrites page content, so a
 * comment under the box would keep the redacted words in its text and draw
 * on top of the black fill (#2032).
 */
function removeAnnotationsUnderRedactions(doc, redactionRectsByPage) {
  doc.getPages().forEach((page, pageIndex) => {
    const rects = redactionRectsByPage[pageIndex] || [];
    if (!rects.length) return;
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!annots) return;
    const entries = annots.asArray().map((ref) => ({ ref, dict: doc.context.lookup(ref) }));
    const removed = new Set();
    const removedDicts = new Set();
    const drop = (entry) => {
      removed.add(entry);
      if (entry.dict instanceof PDFDict) removedDicts.add(entry.dict);
    };
    entries.forEach((entry) => {
      if (!(entry.dict instanceof PDFDict)) return;
      const rect = rectFromPoints(readNumberArray(doc.context, entry.dict.get(PDFName.of('Rect'))));
      if (rect && rects.some((box) => rectsOverlap(rect, box))) drop(entry);
    });
    // Pop-ups and replies follow the comment they belong to.
    let grew = removed.size > 0;
    while (grew) {
      grew = false;
      entries.forEach((entry) => {
        if (removed.has(entry) || !(entry.dict instanceof PDFDict)) return;
        const linked = ['Parent', 'IRT']
          .map((key) => entry.dict.get(PDFName.of(key)))
          .some((value) => value && removedDicts.has(doc.context.lookup(value)));
        const popupOfRemoved = [...removedDicts].some((dict) => {
          const popup = dict.get(PDFName.of('Popup'));
          return popup && doc.context.lookup(popup) === entry.dict;
        });
        if (linked || popupOfRemoved) { drop(entry); grew = true; }
      });
    }
    if (!removed.size) return;
    entries.forEach((entry) => {
      if (!removed.has(entry)) return;
      const subtype = doc.context.lookup(entry.dict?.get?.(PDFName.of('Subtype')));
      if (subtype?.asString?.() === '/Widget') removeWidgetFromForm(doc, entry.ref, entry.dict);
    });
    const kept = entries.filter((entry) => !removed.has(entry)).map((entry) => entry.ref);
    if (kept.length) page.node.set(PDFName.of('Annots'), doc.context.obj(kept));
    else page.node.delete(PDFName.of('Annots'));
  });
}

/**
 * Delete every object nothing in the file points to any more. Taking an
 * annotation off a page only unlinks it: pdf-lib would still write it, so
 * anyone unpacking the copy could read the redacted words in a removed
 * comment, its pop-up, its replies or its appearance stream (#2032). The
 * same goes for anything PDFium left behind.
 */
function deleteUnreachableObjects(doc) {
  const { context } = doc;
  const reached = new Set();
  const stack = [context.trailerInfo.Root, context.trailerInfo.Info, context.trailerInfo.Encrypt].filter(Boolean);
  while (stack.length) {
    const value = stack.pop();
    if (value instanceof PDFRef) {
      const key = refKey(value);
      if (reached.has(key)) continue;
      reached.add(key);
      const target = context.lookup(value);
      if (target) stack.push(target);
    } else if (value instanceof PDFDict) {
      value.values().forEach((item) => stack.push(item));
    } else if (value instanceof PDFArray) {
      value.asArray().forEach((item) => stack.push(item));
    } else if (value?.dict instanceof PDFDict) {
      stack.push(value.dict);
    }
  }
  context.enumerateIndirectObjects().forEach(([ref]) => {
    if (!reached.has(refKey(ref))) context.delete(ref);
  });
}

const XOBJECT = PDFName.of('XObject');
const RESOURCES = PDFName.of('Resources');
const xObjectEntries = (context, resources) => {
  const found = resources instanceof PDFDict ? resources.lookupMaybe(XOBJECT, PDFDict) : null;
  return found ? found.entries().filter(([, ref]) => ref instanceof PDFRef && context.lookup(ref) instanceof PDFStream) : [];
};

/**
 * Give each page that is about to be redacted its own copy of any picture or
 * form that other pages also draw (a logo, a title block). PDFium blanks the
 * part under the box inside the picture itself, so a shared one would lose
 * the same part on pages nobody redacted.
 */
export async function separateSharedArt(bytes, pageNumbers) {
  const doc = await PDFDocument.load(asUint8Array(bytes), { updateMetadata: false });
  const { context } = doc;
  const pages = doc.getPages();
  const usedBy = new Map();
  const note = (resources, pageIndex) => xObjectEntries(context, resources).forEach(([, ref]) => {
    const key = refKey(ref);
    if (!usedBy.has(key)) usedBy.set(key, new Set());
    if (usedBy.get(key).has(pageIndex)) return;
    usedBy.get(key).add(pageIndex);
    note(context.lookup(context.lookup(ref).dict.get(RESOURCES)), pageIndex);
  });
  pages.forEach((page, pageIndex) => note(page.node.Resources(), pageIndex));
  // Shared itself, or a form that draws something shared.
  const drawsShared = (ref, seen = new Set()) => {
    const key = refKey(ref);
    if (seen.has(key)) return false;
    seen.add(key);
    return usedBy.get(key)?.size > 1
      || xObjectEntries(context, context.lookup(context.lookup(ref).dict.get(RESOURCES))).some(([, inner]) => drawsShared(inner, seen));
  };
  let changed = false;
  const ownResources = (resources, made) => {
    const shared = xObjectEntries(context, resources).some(([, ref]) => drawsShared(ref));
    if (!shared) return resources;
    const own = resources.clone(context);
    const art = resources.lookup(XOBJECT, PDFDict).clone(context);
    own.set(XOBJECT, art);
    xObjectEntries(context, resources).forEach(([name, ref]) => {
      const key = refKey(ref);
      if (!drawsShared(ref)) return;
      if (!made.has(key)) {
        const copy = context.lookup(ref).clone(context);
        made.set(key, context.register(copy));
        const inner = context.lookup(copy.dict.get(RESOURCES));
        if (inner instanceof PDFDict) copy.dict.set(RESOURCES, ownResources(inner, made));
      }
      art.set(name, made.get(key));
    });
    changed = true;
    return own;
  };
  pageNumbers.forEach((pageNumber) => {
    const node = pages[pageNumber - 1]?.node;
    const resources = node?.Resources();
    if (resources) node.set(RESOURCES, ownResources(resources, new Map()));
  });
  return changed ? doc.save({ addDefaultPage: false, ...keepTagInSight(doc) }) : bytes;
}

async function restoreSelectedRedactionAppearanceAndEmbeddedFiles(sourceBytes, redactedBytes) {
  const source = await PDFDocument.load(asUint8Array(sourceBytes), { updateMetadata: false });
  const output = await PDFDocument.load(asUint8Array(redactedBytes), { updateMetadata: false });
  const redactionRectsByPage = collectNativeRedactionRects(source);
  removeAnnotationsUnderRedactions(output, redactionRectsByPage);
  output.getPages().forEach((page, pageIndex) => {
    (redactionRectsByPage[pageIndex] || []).forEach((rect) => {
      page.drawRectangle({ ...rect, color: rgb(0, 0, 0), opacity: 1, borderWidth: 0 });
    });
  });
  const sourceNames = source.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const sourceEmbeddedFiles = sourceNames?.get(PDFName.of('EmbeddedFiles'));
  const sourceAssociatedFiles = source.catalog.get(PDFName.of('AF'));
  if (sourceEmbeddedFiles || sourceAssociatedFiles) {
    const copier = PDFObjectCopier.for(source.context, output.context);
    if (sourceEmbeddedFiles) {
      let outputNames = output.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
      if (!outputNames) {
        outputNames = output.context.obj({});
        output.catalog.set(PDFName.of('Names'), outputNames);
      }
      outputNames.set(PDFName.of('EmbeddedFiles'), copier.copy(sourceEmbeddedFiles));
    }
    if (sourceAssociatedFiles) {
      output.catalog.set(PDFName.of('AF'), copier.copy(sourceAssociatedFiles));
    }
  }
  deleteUnreachableObjects(output);
  return output.save({ addDefaultPage: false, ...keepTagInSight(output) });
}

/**
 * Apply the PDF's native /Redact annotations with PDFium.
 *
 * PDFium rewrites only content touched by each redaction. Annotations that
 * overlap a redaction box are removed. The rest of the PDF stays live:
 * unselected text remains searchable, and links, forms, comments, layers,
 * attachments, and metadata outside the boxes are preserved.
 */
export async function applyPermanentPdfRedactions({
  annotatedPdfBytes,
  annotationsByPage,
  createEngine = createDefaultRedactionEngine,
  onProgress,
} = {}) {
  const pending = collectPendingRedactions(annotationsByPage);
  if (!pending.count) throw new Error('No redaction marks are ready to apply.');

  const pageNumbers = Object.keys(pending.byPage)
    .map(Number)
    .filter(Number.isInteger)
    .sort((a, b) => a - b);
  const engine = await createEngine();
  let documentObject = null;

  try {
    documentObject = await taskToPromise(engine.openDocumentBuffer({
      id: `redact-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      content: asArrayBuffer(await separateSharedArt(annotatedPdfBytes, pageNumbers)),
    }, { normalizeRotation: false }));

    for (let index = 0; index < pageNumbers.length; index += 1) {
      const pageNumber = pageNumbers[index];
      const page = documentObject?.pages?.[pageNumber - 1];
      if (!page) throw new Error(`Could not find redaction page ${pageNumber}.`);
      const applied = await taskToPromise(engine.applyAllRedactions(documentObject, page));
      if (!applied) throw new Error(`Could not apply redactions on page ${pageNumber}.`);
      onProgress?.({
        pageNumber: index + 1,
        pageCount: pageNumbers.length,
        sourcePageNumber: pageNumber,
      });
    }

    const redactedBytes = await taskToPromise(engine.saveAsCopy(documentObject));
    return restoreSelectedRedactionAppearanceAndEmbeddedFiles(annotatedPdfBytes, redactedBytes);
  } finally {
    if (documentObject) {
      try { await taskToPromise(engine.closeDocument(documentObject)); } catch { /* best effort */ }
    }
    try { await taskToPromise(engine.destroy?.()); } catch { /* best effort */ }
  }
}
