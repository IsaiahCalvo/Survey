// pageViewDocument — an instant, in-memory "page view" over a loaded pdf.js
// document, so the Pages panel's page operations (move, delete, insert blank,
// duplicate/copy, rotate) show in the viewer and the thumbnails in the same
// frame as the tap, while the real PDF rewrite (pdf-lib) and upload run in the
// background (usePageOperations).
//
// The view looks like a PDFDocumentProxy to every consumer (viewer canvases,
// text/link/form layers, thumbnails, print, search): `numPages` and
// `getPage(n)` follow the view's page order, and a page's `rotate` /
// `getViewport()` include the view's extra rotation. Every other property and
// method is the base document's own. Pages that only moved are the SAME
// PDFPageProxy objects, so nothing is parsed again, and `pageViewKey()` lets
// raster/thumbnail caches reuse what is already drawn.
//
// The operations mirror utils/pdfPageMutation.js exactly, so the view always
// shows what the rewritten bytes will contain.

import { blankPageReferencePage, blankPageSize } from './blankPageSize.js';
import { composeTransforms, drawPaperOnCanvas, pagePaper, pagePaperMarks } from './blankPagePaper.js';

const VIEW = Symbol('surveyPageView');
let viewSeq = 0;

const normRotation = (value) => ((Number(value) % 360) + 360) % 360;

export function isPageViewDocument(doc) {
  return Boolean(doc && doc[VIEW]);
}

export function getPageViewBase(doc) {
  return doc?.[VIEW]?.base || doc || null;
}

// Stable identity of what a view page shows (source page + extra rotation).
// The base document's own page n has key `${n - 1}`, matching the old
// per-index cache keys, so the first operation still hits warm caches.
const blankViewBaseKey = (blank) => (
  `blank:${Math.round(blank.width)}x${Math.round(blank.height)}${blank.paper ? `:${blank.paper}` : ''}`
);

export function pageViewKey(doc, pageIndex) {
  const entry = doc?.[VIEW]?.entries?.[pageIndex];
  if (!entry) return String(pageIndex);
  if (entry.blank) {
    const base = blankViewBaseKey(entry.blank);
    return entry.rot ? `${base}r${entry.rot}` : base;
  }
  return entry.rot ? `${entry.src - 1}r${entry.rot}` : String(entry.src - 1);
}

// The same source page at no extra rotation, plus how far the view turns it.
// Lets a cache paint a just-rotated page from its upright bitmap at once.
export function pageViewUprightKey(doc, pageIndex) {
  const entry = doc?.[VIEW]?.entries?.[pageIndex];
  if (!entry || !entry.rot) return null;
  const key = entry.blank ? blankViewBaseKey(entry.blank) : String(entry.src - 1);
  return { key, rotation: entry.rot };
}

// { [pageNumber]: { width, height } } at scale 1, rotation applied; pages
// whose size is not known yet are left out.
export function getPageViewSizes(doc) {
  const entries = doc?.[VIEW]?.entries;
  if (!entries) return null;
  const sizes = {};
  entries.forEach((entry, index) => {
    if (entry.size) sizes[index + 1] = { ...entry.size };
  });
  return sizes;
}

const swapSize = (size) => (size ? { width: size.height, height: size.width } : null);

// What page `pageNumber` of `doc` shows: { src, rot, blank, size, media,
// baseRotate } (a copy). For a base document (no operation yet) page n is
// its own page n, unturned. Undo of a page delete puts exactly this back
// (the 'restore' operation below and in utils/pdfPageMutation.js).
export function pageViewEntry(doc, pageNumber) {
  const entries = doc?.[VIEW]?.entries;
  const n = Number(pageNumber);
  if (!entries) return Number.isInteger(n) && n >= 1 ? { src: n, rot: 0, blank: null } : null;
  const entry = entries[n - 1];
  if (!entry) return null;
  return {
    ...entry,
    blank: entry.blank ? { ...entry.blank } : null,
    size: entry.size ? { ...entry.size } : null,
    media: entry.media ? { ...entry.media } : null,
  };
}

function makeBlankPage(entry, pageNumber, getViewportImpl) {
  const { width, height } = entry.blank;
  const page = {
    pageNumber,
    rotate: entry.rot || 0,
    view: [0, 0, width, height],
    userUnit: 1,
    ref: null,
    isPureXfa: false,
    getViewport(opts = {}) {
      const viewport = getViewportImpl
        ? getViewportImpl.call(
          { view: page.view, userUnit: 1, rotate: page.rotate },
          { ...opts, rotation: opts.rotation ?? page.rotate },
        )
        : null;
      if (viewport) return viewport;
      const scale = Number(opts.scale) || 1;
      const turned = normRotation(opts.rotation ?? page.rotate) % 180 !== 0;
      return {
        width: (turned ? height : width) * scale,
        height: (turned ? width : height) * scale,
        scale,
        rotation: normRotation(opts.rotation ?? page.rotate),
        viewBox: page.view,
        transform: [scale, 0, 0, -scale, 0, height * scale],
        clone(next = {}) { return page.getViewport({ ...opts, ...next }); },
        convertToViewportPoint: (x, y) => [x * scale, (height - y) * scale],
        convertToViewportRectangle: (r) => [r[0] * scale, (height - r[1]) * scale, r[2] * scale, (height - r[3]) * scale],
        convertToPdfPoint: (x, y) => [x / scale, height - y / scale],
      };
    },
    render({ canvasContext, viewport, transform } = {}) {
      try {
        if (canvasContext && viewport) {
          canvasContext.save();
          canvasContext.setTransform(1, 0, 0, 1, 0, 0);
          canvasContext.fillStyle = '#ffffff';
          canvasContext.fillRect(0, 0, canvasContext.canvas.width, canvasContext.canvas.height);
          canvasContext.restore();
          // A template page (Nightly 'page-templates') draws its paper too.
          const marks = pagePaperMarks(entry.blank.paper, entry.blank);
          if (marks.length && Array.isArray(viewport.transform)) {
            const outer = Array.isArray(transform) && transform.length === 6 ? transform : [1, 0, 0, 1, 0, 0];
            drawPaperOnCanvas(canvasContext, marks, composeTransforms(outer, viewport.transform));
          }
        }
      } catch { /* a blank page never fails to render */ }
      return { promise: Promise.resolve(), cancel() {}, onContinue: null };
    },
    getTextContent: async () => ({ items: [], styles: {}, lang: null }),
    streamTextContent() {
      return new ReadableStream({ start(controller) { controller.close(); } });
    },
    getAnnotations: async () => [],
    getStructTree: async () => null,
    getJSActions: async () => ({}),
    getOperatorList: async () => ({ fnArray: [], argsArray: [], lastChunk: true }),
    cleanup: () => true,
  };
  return page;
}

function wrapPage(page, entry, pageNumber) {
  const rotate = normRotation((page.rotate || 0) + (entry.rot || 0));
  if (!entry.rot && page.pageNumber === pageNumber) return page;
  return new Proxy(page, {
    get(target, prop) {
      if (prop === 'rotate') return rotate;
      if (prop === 'pageNumber') return pageNumber;
      if (prop === 'getViewport') {
        return (opts = {}) => target.getViewport({ ...opts, rotation: opts.rotation ?? rotate });
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function buildView(base, entries) {
  const state = {
    base,
    entries,
    version: ++viewSeq,
    pages: new Map(),
    getViewportImpl: null,
  };
  const baseFingerprint = (base.fingerprints && base.fingerprints[0]) || base.fingerprint || 'doc';
  const fingerprints = [`${baseFingerprint}~pv${state.version}`, null];

  const getPage = (pageNumber) => {
    const n = Number(pageNumber);
    const entry = entries[n - 1];
    if (!Number.isInteger(n) || !entry) {
      return Promise.reject(new Error(`Invalid page request: ${pageNumber}`));
    }
    if (state.pages.has(n)) return state.pages.get(n);
    let promise;
    if (entry.blank) {
      promise = (state.getViewportImpl
        ? Promise.resolve(state.getViewportImpl)
        : base.getPage(1).then((first) => {
          state.getViewportImpl = Object.getPrototypeOf(first)?.getViewport || null;
          return state.getViewportImpl;
        }).catch(() => null)
      ).then((impl) => makeBlankPage(entry, n, impl));
    } else {
      promise = base.getPage(entry.src).then((page) => wrapPage(page, entry, n));
    }
    promise.catch(() => state.pages.delete(n));
    state.pages.set(n, promise);
    return promise;
  };

  const getPageIndex = async (ref) => {
    const baseIndex = await base.getPageIndex(ref);
    const viewIndex = entries.findIndex((entry) => !entry.blank && entry.src === baseIndex + 1);
    if (viewIndex < 0) throw new Error('The linked page was removed.');
    return viewIndex;
  };

  return new Proxy(base, {
    get(target, prop) {
      if (prop === VIEW) return state;
      if (prop === 'numPages') return entries.length;
      if (prop === 'getPage') return getPage;
      if (prop === 'getPageIndex') return getPageIndex;
      if (prop === 'fingerprints') return fingerprints;
      if (prop === 'fingerprint') return fingerprints[0];
      if (prop === '__pageViewVersion') return state.version;
      // The view never owns the worker document: PDFViewer destroys the base
      // when a different document loads.
      if (prop === 'destroy' || prop === 'cleanup') return async () => {};
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

// Identity view over a freshly loaded document. `sizesByPage` is the viewer's
// { [page]: { width, height } } (scale 1, rotation applied); `pagesByNumber`
// the loaded PDFPageProxy objects when known (for blank-page sizing).
export function createPageView(baseDoc, { sizesByPage = {}, pagesByNumber = {} } = {}) {
  const base = getPageViewBase(baseDoc);
  const entries = Array.from({ length: base.numPages }, (_, index) => {
    const n = index + 1;
    const size = sizesByPage?.[n];
    const page = pagesByNumber?.[n];
    return {
      src: n,
      rot: 0,
      size: size && Number.isFinite(size.width) && Number.isFinite(size.height)
        ? { width: size.width, height: size.height }
        : null,
      // Unrotated media size of the source page (pdf-lib's getSize() for an
      // inserted blank page uses exactly this).
      media: page?.view ? { width: page.view[2] - page.view[0], height: page.view[3] - page.view[1] } : null,
      baseRotate: Number.isFinite(page?.rotate) ? normRotation(page.rotate) : null,
    };
  });
  return buildView(base, entries);
}

const pageIndexOf = (value, count, label) => {
  const page = Number(value);
  if (!Number.isInteger(page) || page < 1 || page > count) {
    throw new RangeError(`${label} must be between 1 and ${count}`);
  }
  return page - 1;
};

// An insertion slot as an index: -1 = before the first page.
const slotIndexOf = (value, count, label) => {
  const slot = Number(value);
  if (!Number.isInteger(slot) || slot < 0 || slot > count) {
    throw new RangeError(`${label} must be between 0 and ${count}`);
  }
  return slot - 1;
};

// Returns a NEW view with `operation` applied (same op shapes as
// mutatePdfPages). `doc` may be the base document or a previous view.
export function applyPageViewOperation(doc, operation, options = {}) {
  if (operation?.type === 'presentation') return doc;
  // Several pages at once (utils/pageSelectionOperations.js): its steps in
  // order, shown as ONE new view.
  if (operation?.type === 'batch') {
    let view = isPageViewDocument(doc) ? doc : createPageView(doc, options);
    for (const step of operation.operations || []) view = applyPageViewOperation(view, step, options);
    return view;
  }
  const view = isPageViewDocument(doc) ? doc : createPageView(doc, options);
  const { base, entries: current } = view[VIEW];
  const entries = current.map((entry) => ({ ...entry }));
  const count = entries.length;
  const type = operation?.type;

  if (type === 'delete') {
    if (count <= 1) throw new Error('A PDF must keep at least one page.');
    entries.splice(pageIndexOf(operation.page, count, 'page'), 1);
  } else if (type === 'insert') {
    // Sized like the page above it as shown, stored unturned
    // (utils/blankPageSize.js, the same rule as the pdf-lib rewrite).
    const after = slotIndexOf(operation.afterPage, count, 'afterPage');
    const reference = entries[blankPageReferencePage(after + 1, count) - 1];
    const media = reference.blank || reference.media;
    // How far the reference is turned on screen (null when its own
    // rotation is not known yet; then its displayed size is used).
    let turn = null;
    if (reference.blank) turn = reference.rot || 0;
    else if (reference.baseRotate != null) turn = reference.baseRotate + (reference.rot || 0);
    let blank;
    if (operation.size) blank = { ...operation.size };
    else if (media && turn != null) blank = blankPageSize({ ...media, rotation: turn });
    else if (reference.size) blank = { width: reference.size.width, height: reference.size.height };
    else blank = blankPageSize({ ...(media || {}), rotation: reference.rot || 0 });
    const paper = pagePaper(operation.paper);
    if (paper) blank = { ...blank, paper };
    entries.splice(after + 1, 0, {
      src: null, rot: 0, blank, size: { width: blank.width, height: blank.height },
      media: { width: blank.width, height: blank.height }, baseRotate: 0, sheetId: operation.sheetId,
    });
  } else if (type === 'restore') {
    // Restore a removed page as it was (pageViewEntry).
    const after = slotIndexOf(operation.afterPage, count, 'afterPage');
    if (operation.appendOnly && after + 1 !== count) throw new Error('A recovered sheet must be appended.');
    const entry = operation.entry;
    if (!entry || (!entry.blank && !Number.isInteger(entry.src))) throw new Error('restore requires the removed page');
    entries.splice(after + 1, 0, {
      src: entry.blank ? null : entry.src,
      rot: normRotation(entry.rot || 0),
      blank: entry.blank ? { ...entry.blank } : null,
      size: entry.size ? { ...entry.size } : null,
      media: entry.media ? { ...entry.media } : null,
      baseRotate: entry.baseRotate ?? null,
      sheetId: entry.sheetId,
    });
  } else if (type === 'duplicate' || type === 'copy') {
    const source = pageIndexOf(operation.page ?? operation.source, count, 'source');
    const after = slotIndexOf(operation.afterPage ?? operation.page ?? operation.target, count, 'afterPage');
    entries.splice(after + 1, 0, { ...entries[source], sheetId: operation.sheetId });
  } else if (type === 'move' || type === 'reorder') {
    const from = pageIndexOf(operation.from, count, 'from');
    const to = pageIndexOf(operation.to, count, 'to');
    if (from !== to) {
      const [moved] = entries.splice(from, 1);
      entries.splice(to, 0, moved);
    }
  } else if (type === 'rotate') {
    const index = pageIndexOf(operation.page, count, 'page');
    const delta = Number(operation.delta ?? 90);
    if (!Number.isFinite(delta) || delta % 90 !== 0) throw new Error('rotation delta must be a multiple of 90');
    const entry = entries[index];
    entry.rot = normRotation((entry.rot || 0) + delta);
    if (entry.blank) {
      // A blank page has no source to turn; the view rotates the stub itself.
      entry.blank = { ...entry.blank };
    }
    if (normRotation(delta) % 180 !== 0) entry.size = swapSize(entry.size);
  } else {
    throw new Error(`Unsupported PDF page mutation: ${type}`);
  }

  return buildView(base, entries);
}

// The records a document shows (utils/pageRecords.js): `{ src, rot, blank }`
// per page in view order. A base document shows its own pages, unturned.
export function pageViewRecords(doc) {
  const entries = doc?.[VIEW]?.entries;
  if (!entries) {
    const count = Number(doc?.numPages) || 0;
    return Array.from({ length: count }, (_, index) => ({ src: index + 1, rot: 0, blank: null }));
  }
  return entries.map((entry) => ({
    src: entry.blank ? null : entry.src,
    rot: normRotation(entry.rot || 0),
    // A template page keeps its paper (Nightly 'page-templates').
    blank: entry.blank
      ? { width: entry.blank.width, height: entry.blank.height, ...(entry.blank.paper ? { paper: entry.blank.paper } : {}) }
      : null,
    ...(entry.sheetId ? { sheetId: entry.sheetId } : {}),
  }));
}

// How each page shown is turned, with its size as shown when that is known:
// { rot, width, height } in view order (utils/pinTurns.js).
export function pageViewTurns(doc) {
  const sizes = getPageViewSizes(doc) || {};
  return pageViewRecords(doc).map(({ rot }, index) => ({ rot, ...sizes[index + 1] }));
}

// A NEW view over `doc`'s base document that shows `records` (another
// window's page list, or the list saved with the document). What is known
// about each source page (its unturned size, media box and own rotation) is
// carried over from `doc`'s entries, or from `options` for a base document.
export function pageViewFromRecords(doc, records, options = {}) {
  const base = getPageViewBase(doc);
  if (!base || !Array.isArray(records) || records.length === 0) throw new Error('No pages to show.');
  const known = new Map();
  const current = isPageViewDocument(doc) ? doc[VIEW].entries : createPageView(base, options)[VIEW].entries;
  for (const entry of current) {
    if (entry.blank || !Number.isInteger(entry.src) || known.has(entry.src)) continue;
    const turned = normRotation(entry.rot || 0) % 180 !== 0;
    known.set(entry.src, {
      size: entry.size ? (turned ? swapSize(entry.size) : { ...entry.size }) : null,
      media: entry.media ? { ...entry.media } : null,
      baseRotate: entry.baseRotate ?? null,
    });
  }
  const entries = records.map((record) => {
    const rot = normRotation(record?.rot || 0);
    if (record?.blank) {
      const box = { width: Number(record.blank.width), height: Number(record.blank.height) };
      const blank = record.blank.paper ? { ...box, paper: String(record.blank.paper) } : box;
      const size = rot % 180 !== 0 ? swapSize(box) : { ...box };
      return { src: null, rot, blank, size, media: { ...box }, baseRotate: 0, sheetId: record.sheetId };
    }
    const src = Number(record?.src);
    if (!Number.isInteger(src) || src < 1 || src > base.numPages) throw new RangeError(`Page ${record?.src} is not in this PDF.`);
    const info = known.get(src) || { size: null, media: null, baseRotate: null };
    return {
      src,
      rot,
      blank: null,
      size: info.size ? (rot % 180 !== 0 ? swapSize(info.size) : { ...info.size }) : null,
      media: info.media ? { ...info.media } : null,
      baseRotate: info.baseRotate,
      sheetId: record.sheetId,
    };
  });
  return buildView(base, entries);
}
