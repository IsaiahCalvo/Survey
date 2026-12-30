/* Survey Hub — real PDF first-page thumbnail.

   Renders the actual first page of a PDF to an <img>. Byte resolution mirrors
   the app's own PDFThumbnail (App.jsx): a local File, an inline data URL, or a
   Supabase storage path (authenticated download for selected previews only).

   One HIGH-resolution render is done per document and cached by id, then
   reused everywhere — the big preview pane and the small file-row thumbnails
   share the same image. CSS `object-fit: contain` handles the fit, so the one
   crisp image looks right at any display size.

   variant="preview" — fills its container's width at a fixed height; the page
                       is drawn at its true shape and centred inside, with
                       no backdrop round it. The viewport never changes size
                       between documents.
   variant="row"     — fixed height, width set from the page's TRUE aspect
                       ratio, so the small thumbnail has the real page shape
                       (no backdrop margin). `maxWidth` caps a wide sheet.

   When a document has no usable source (or rendering fails) the `fallback`
   node is rendered instead — the existing stylised placeholder. */
import { useState, useEffect, useRef } from 'react';
import { loadPdfjs } from '../utils/pdfWorkerConfig';
import { useDialogGrow } from '../hooks/useDialogGrow.js';
import { pdfjsAssetOptions } from '../utils/pdfjsAssets.js';
import { readBlobAsArrayBuffer } from '../utils/blobArrayBuffer';
import { deviceFiles, isDeviceDocumentId } from '../services/deviceFiles.js';
import { thumbnailStore, thumbCacheKey } from '../services/thumbnailStore';
import { readThumbAspect, rememberThumbAspect, thumbAspectKey } from '../services/thumbnailAspects.js';
import {
  canResolveThumbnailBytes,
  createThumbnailRequestPool,
  requestThumbnailBackfill,
  subscribeThumbnailUpdates,
} from './thumbnailRequestPolicy';

/* Two tiers of cache.

   In-memory (this bounded LRU): keyed by document id, lives for the page.
   Stops a re-render on every search keystroke or re-selection without
   exhausting an iOS WebView on accounts with many documents.

   Durable (services/thumbnailStore, IndexedDB): survives reloads, so the
   download + rasterize is paid ONCE per document rather than once per visit.
   Before it existed, every reload re-downloaded the whole PDF for every
   visible row — 6.3s of transfer for a single 25MB drawing. The memory tier
   is checked synchronously first; the durable tier is checked before any
   network work happens. Value: { url, aspect } or the in-memory 'FAILED'
   sentinel. */
const thumbCache = new Map();
const thumbnailRequests = createThumbnailRequestPool();
const MAX_CACHE_ENTRIES = 24;
const readCachedThumb = (docId) => {
  if (!docId || !thumbCache.has(docId)) return null;
  const value = thumbCache.get(docId);
  thumbCache.delete(docId);
  thumbCache.set(docId, value);
  return value;
};
const cachedAspect = (docId) => {
  const value = docId ? thumbCache.get(docId) : null;
  return value && typeof value === 'object' ? value.aspect : null;
};
const cacheThumb = (docId, value) => {
  if (!docId) return;
  thumbCache.delete(docId);
  thumbCache.set(docId, value);
  while (thumbCache.size > MAX_CACHE_ENTRIES) {
    thumbCache.delete(thumbCache.keys().next().value);
  }
};

/* Cap concurrent renders so a long document list does not spawn many pdf.js
   workers at once.

   The queue is shared by every thumbnail in the app, so a screen the user has
   already left can leave dozens of waiters in it — a Documents ledger of 17
   files queues ~26. A `priority` waiter (the big preview pane: the one image
   the user is actually looking at, on a screen where it is the ONLY image)
   goes to the FRONT, so it waits for one in-flight render instead of the whole
   backlog and its box does not sit empty while off-screen rows render. */
let activeRenders = 0;
const renderWaiters = [];
const MAX_CONCURRENT = 3;
const acquireSlot = (priority = false) => {
  if (activeRenders < MAX_CONCURRENT) { activeRenders += 1; return Promise.resolve(); }
  return new Promise((resolve) => {
    if (priority) renderWaiters.unshift(resolve);
    else renderWaiters.push(resolve);
  });
};
const releaseSlot = () => {
  const next = renderWaiters.shift();
  if (next) next();
  else activeRenders = Math.max(0, activeRenders - 1);
};

/* Resolve a document object to PDF bytes — faithful to App.jsx's PDFThumbnail.
   Returns an ArrayBuffer, or null when there is no usable source. */
const resolvePdfBytes = async (doc, downloadDocument) => {
  if (!doc) return null;

  // 1. A local File object (present right after an upload).
  if (doc.file) {
    return readBlobAsArrayBuffer(doc.file);
  }

  // 2. An inline data URL.
  if (doc.dataUrl) {
    const res = await fetch(doc.dataUrl);
    if (!res.ok) throw new Error(`thumbnail fetch failed (${res.status})`);
    return res.arrayBuffer();
  }

  // 3. A visitor's file kept on this device: its bytes are in IndexedDB. Without
  // this the preview drew a made-up page with made-up marks (the fallback).
  if (doc.device_file && isDeviceDocumentId(doc.id)) {
    const stored = await deviceFiles().read(doc.id);
    const bytes = stored?.bytes;
    if (!bytes) return null;
    if (bytes instanceof ArrayBuffer) return bytes;
    if (ArrayBuffer.isView(bytes)) return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return readBlobAsArrayBuffer(bytes);
  }

  // 4. A Supabase storage path via the authenticated download only. The bucket
  // is private, so a getPublicUrl() fetch can never succeed — no public fallback.
  const filePath = doc.file_path || doc.filePath;
  if (filePath) {
    const looksLocal = filePath.includes('/Users/') || filePath.includes('\\')
      || filePath.startsWith('/') || filePath.includes(':');
    if (!looksLocal && downloadDocument) {
      const blob = await downloadDocument(filePath);
      return await readBlobAsArrayBuffer(blob);
    }
  }

  return null;
};

/* Render page 1 to a high-resolution JPEG data URL. The page's longest side is
   rendered at TARGET px so the image stays crisp when CSS scales it down to
   any thumbnail size. Returns { url, aspect } (aspect = width / height).
   Recovery-mode fallback matches App.jsx for slightly corrupt PDFs. */
const TARGET = 1000;
const renderFirstPage = async (arrayBuffer) => {
  const pdfjsLib = await loadPdfjs();
  let loadingTask;
  let pdf;
  let page;
  let canvas;
  try {
    // Clone the buffer — pdf.js detaches it when transferring to the worker.
    loadingTask = pdfjsLib.getDocument({ isEvalSupported: false, ...pdfjsAssetOptions(pdfjsLib),
      data: arrayBuffer.slice(0),
      verbosity: pdfjsLib.VerbosityLevel.ERRORS,
    });
    pdf = await loadingTask.promise;
  } catch {
    await loadingTask?.destroy().catch(() => {});
    loadingTask = pdfjsLib.getDocument({ isEvalSupported: false, ...pdfjsAssetOptions(pdfjsLib),
      data: arrayBuffer.slice(0),
      verbosity: pdfjsLib.VerbosityLevel.ERRORS,
      stopAtErrors: false,
      disableAutoFetch: true,
      disableStream: true,
    });
    try {
      pdf = await loadingTask.promise;
    } catch (error) {
      await loadingTask.destroy().catch(() => {});
      throw error;
    }
  }

  try {
    page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const aspect = base.width / base.height;
    const scale = TARGET / Math.max(base.width, base.height);
    const viewport = page.getViewport({ scale });

    canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    // White paper backdrop so pages with transparent regions are not black.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: context, viewport }).promise;
    return { url: canvas.toDataURL('image/jpeg', 0.9), aspect };
  } finally {
    page?.cleanup();
    pdf?.cleanup();
    await loadingTask?.destroy().catch(() => {});
    if (canvas) { canvas.width = 1; canvas.height = 1; }
  }
};

const loadThumb = (docId, doc, downloadDocument, priority = false, isCancelled = () => false) =>
  thumbnailRequests.run(docId && `${docId}:${priority ? 'preview' : 'local'}`, isCancelled, (hasActiveConsumer) => {
  const promise = (async () => {
    const persistKey = thumbCacheKey(doc);
    if (persistKey) {
      const stored = await thumbnailStore().get(persistKey);
      if (stored) {
        // KAL-907: keep the page's shape where the next first paint can read it.
        rememberThumbAspect(persistKey, stored.aspect);
        return stored;
      }
    }

    // A missing cached row image is not a corrupt PDF. Leave a placeholder
    // without poisoning the cache: a selected preview can still render it.
    if (!hasActiveConsumer() || !canResolveThumbnailBytes(doc, priority)) return 'DEFERRED';
    await acquireSlot(priority);
    try {
      // Limit downloads as well as renders. Do not start a queued transfer
      // after every consumer has left this screen.
      if (!hasActiveConsumer()) return 'DEFERRED';
      const arrayBuffer = await resolvePdfBytes(doc, downloadDocument);
      if (!hasActiveConsumer()) return 'DEFERRED';
      if (!arrayBuffer) return 'FAILED';
      const result = await renderFirstPage(arrayBuffer);
      rememberThumbAspect(thumbAspectKey(doc), result.aspect);
      if (persistKey) void thumbnailStore().put(persistKey, result);
      return result;
    } finally {
      releaseSlot();
    }
  })();
  return promise;
});

/* US Letter portrait — the loading-state default aspect before the real
   page aspect is known (most documents are portrait letter). KAL-907: only
   for a page never drawn on this device; otherwise the box starts at the
   page's remembered shape (services/thumbnailAspects.js), so it does not
   change size when the picture arrives. */
const DEFAULT_ASPECT = 612 / 792;

export default function PdfPageThumb({
  doc,
  downloadDocument,
  variant = 'preview',
  height = variant === 'row' ? 30 : 460,
  fill = false,
  // Preview only: the box takes the page's own shape (full width, height
  // from the page) and may shrink inside a flex column. The side pane uses
  // it, so no gap opens above or below the page.
  fit = false,
  // Row only: the widest the page may draw. A wide sheet that would run past
  // it shrinks to fit, keeping its true shape.
  maxWidth = null,
  fallback = null,
  // Set only on a selected preview: permits a cloud download on cache miss
  // and moves the request to the front of the shared queue.
  priority = false,
}) {
  const docId = doc?.id;
  const hostRef = useRef(null);
  // The preview takes the page's true shape once the file is read; what stands under it glides.
  useDialogGrow(hostRef, fit);
  const [nearViewport, setNearViewport] = useState(() => typeof IntersectionObserver === 'undefined');
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  /* Bumped when this document's cached thumbnail is replaced — by the open
     viewer after an edit settles, or by the idle backfill — in this tab or a
     sibling tab. Pushed via services/thumbnailEvents.js; rows never poll. */
  const [refreshTick, setRefreshTick] = useState(0);
  const shownDocRef = useRef(null);

  useEffect(() => {
    if (!docId) return undefined;
    return subscribeThumbnailUpdates((message) => {
      if (message.docId !== String(docId)) return;
      thumbCache.delete(docId);
      setRefreshTick((tick) => tick + 1);
    });
  }, [docId]);

  useEffect(() => {
    const node = hostRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setNearViewport(entry.isIntersecting),
      { rootMargin: '320px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [docId]);

  useEffect(() => {
    if (!nearViewport) {
      shownDocRef.current = null;
      setData(null);
      setFailed(false);
      return undefined;
    }
    let cancelled = false;

    const existing = readCachedThumb(docId);
    if (existing === 'FAILED') { setData(null); setFailed(true); return undefined; }
    if (existing) { shownDocRef.current = docId; setData(existing); setFailed(false); return undefined; }

    // A refresh of the image already on screen keeps it up until the new one
    // is read (a local IndexedDB read), so an update never flashes.
    const refreshingShown = shownDocRef.current === docId;
    if (!refreshingShown) {
      setData(null);
      setFailed(false);
    }

    (async () => {
      try {
        /* loadThumb checks IndexedDB before downloading or entering the
           shared render queue, then persists newly rendered thumbnails. */
        const result = await loadThumb(docId, doc, downloadDocument, priority, () => cancelled);
        if (cancelled) return;
        if (result === 'DEFERRED') {
          setFailed(true);
          // Not cached on this device: ask the idle backfill to make it next
          // (this row still downloads nothing itself).
          requestThumbnailBackfill(doc);
          return;
        }
        cacheThumb(docId, result);
        if (result === 'FAILED') { setFailed(true); return; }
        shownDocRef.current = docId;
        setFailed(false);
        setData(result);
      } catch (error) {
        // Corrupt PDF, missing storage file, etc.: show the placeholder and
        // do not retry this document.
        console.warn('[PdfPageThumb] thumbnail render failed:', error?.message || error);
        if (!cancelled) {
          // No internet is not a broken file: picking it again tries again.
          const noSignal = navigator.onLine === false || /fetch|network|load failed|timed? ?out/i.test(String(error?.message || error));
          if (!noSignal) cacheThumb(docId, 'FAILED');
          setFailed(true);
        }
      }
    })();

    return () => { cancelled = true; };
  }, [nearViewport, refreshTick, docId, doc?.file, doc?.file_path, doc?.filePath, doc?.dataUrl, downloadDocument, priority]);

  const isRow = variant === 'row';
  // Remembered shape first (memory, then localStorage; both synchronous),
  // so the first paint already has the page's own box (KAL-907).
  const aspect = data?.aspect || cachedAspect(docId) || readThumbAspect(doc) || DEFAULT_ASPECT;
  // Row: fixed height, width follows the page's true aspect ratio.
  // Preview: fills the pane's width; `fill` lets it also fill the available
  // height (flexing inside a column) so the pane needs no scroll.
  const rowWidth = maxWidth ? Math.min(maxWidth, height * aspect) : height * aspect;
  const box = isRow
    ? { width: Math.round(rowWidth), height: Math.round(rowWidth / aspect), borderRadius: 2, flex: 'none' }
    : fit
      ? { width: '100%', aspectRatio: String(aspect), flex: '0 1 auto', minHeight: 0, borderRadius: 2 }
      : { width: '100%', height: fill ? '100%' : height, borderRadius: 6 };

  if (failed) {
    // Keep the observed element mounted in every state. Replacing it with
    // the fallback would report "offscreen" and strand later preview loads.
    return (
      <div ref={hostRef} style={{ ...box, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {fallback}
      </div>
    );
  }

  if (!data) {
    // Loading — same box dimensions as the final state, so no reflow.
    return (
      <div
        ref={hostRef}
        style={{
        ...box,
        /* The loading box is a well on the card, so it takes the well surface
           (--ink-700 is the hub's alias of --surface-2) rather than the
           retired warm cream at 5% alpha. */
        background: 'var(--ink-700)',
        border: '1px solid var(--ink-500)',
        boxSizing: 'border-box',
        }}
      />
    );
  }

  if (!isRow) {
    // Preview: the page itself is the picture, at its true shape, centred in
    // the pane. No backdrop round it: the old slate box showed as bands above
    // and below every page ("thumbnails without margins", owner, Nov 16).
    return (
      <div ref={hostRef} style={{ ...box, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 0 }}>
        <img
          src={data.url}
          alt=""
          data-preview-page=""
          style={{ maxWidth: '100%', maxHeight: '100%', width: 'auto', height: 'auto', display: 'block', boxSizing: 'border-box', border: '1px solid var(--ink-500)', borderRadius: 2 }}
        />
      </div>
    );
  }

  return (
    <div ref={hostRef} style={{
      ...box,
      background: 'var(--ink-800)',
      border: '1px solid var(--ink-500)',
      boxSizing: 'border-box',
      overflow: 'hidden',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <img
        src={data.url}
        alt=""
        style={{ maxWidth: '100%', maxHeight: '100%', display: 'block', objectFit: 'contain' }}
      />
    </div>
  );
}
