// Draws page previews (small thumbnails) off the main thread.
//
// Why (2026-11-09): on heavy drawing sets a page preview cost as much as the
// full page draw (most of a draw is parsing and stroking every line, not
// filling pixels: se011 sheet 8 took ~2.2 s at 256 px and at 2400 px alike),
// and the viewer drew previews one at a time on the main thread, in the same
// line as the pages on screen. Right after opening a 99-sheet set, pages
// scrolled into view stayed white for ~3 s. Here pdf.js parses and paints on
// this worker's own thread (its "fake worker" runs the parser in-thread), into
// an OffscreenCanvas, so previews come in beside the page draws.
//
// Messages in:
//   { type: 'open', file, bytes, workerSrc, options }   options: getDocument assets
//   { type: 'thumb', id, file, pageNumber, scale, rotation, encode, annotations, uniform }
//   { type: 'close', file }   no file: all of them
// Messages out:
//   { type: 'opened', file, numPages } | { type: 'open-failed', file, message }
//   { type: 'thumb', id, bitmap, blob } | { type: 'thumb-failed', id, message }
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pageRenderOptions } from '../utils/pdfFormPaint.js';
import { wrapUniformStroke } from '../utils/uniformStroke.js';

// pdf.js's own factories create DOM canvases and SVG filters, which a worker
// does not have.
class OffscreenCanvasFactory {
  constructor() { /* pdf.js passes { enableHWA }; nothing to keep */ }

  create(width, height) {
    if (width <= 0 || height <= 0) throw new Error('Invalid canvas size');
    const canvas = new OffscreenCanvas(width, height);
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) };
  }

  reset(entry, width, height) {
    if (!entry?.canvas) throw new Error('Canvas is not specified');
    entry.canvas.width = width;
    entry.canvas.height = height;
  }

  destroy(entry) {
    if (entry?.canvas) {
      entry.canvas.width = 0;
      entry.canvas.height = 0;
    }
    if (entry) {
      entry.canvas = null;
      entry.context = null;
    }
  }
}

// Transfer-function filters (rare in drawings) are skipped in a preview.
class NoFilterFactory {
  addFilter() { return 'none'; }
  addHCMFilter() { return 'none'; }
  addAlphaFilter() { return 'none'; }
  addLuminosityFilter() { return 'none'; }
  addKnockoutFilter() { return 'none'; }
  addHighlightHCMFilter() { return 'none'; }
  addSelectionHCMFilter() { return 'none'; }
  addSelectionFilter() { return 'none'; }
  createSelectionStyle() { return null; }
  destroy() { /* nothing kept */ }
}

// Open files: file key -> { task, doc }. A set can come from several files
// (Walkthru: one per floor).
const files = new Map();

async function close(file) {
  const closing = files.get(file);
  files.delete(file);
  try { await closing?.task?.destroy?.(); } catch { /* already gone */ }
}

async function encode(canvas) {
  // WebP where the browser can write it (PNG otherwise): kept on the device.
  try {
    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
  } catch {
    return null;
  }
}

self.onmessage = async ({ data }) => {
  const message = data || {};
  if (message.type === 'open') {
    const { file } = message;
    try {
      await close(file);
      pdfjsLib.GlobalWorkerOptions.workerSrc = message.workerSrc;
      const task = pdfjsLib.getDocument({
        ...(message.options || {}),
        data: message.bytes,
        isEvalSupported: false,
        // Glyphs are drawn as paths: a worker has no document.fonts.
        disableFontFace: true,
        // Fonts, CMaps and image decoders are fetched by the parser itself
        // (from the absolute asset URLs): the page-side fetch reads
        // document.baseURI, which a worker does not have.
        useWorkerFetch: true,
        CanvasFactory: OffscreenCanvasFactory,
        FilterFactory: NoFilterFactory,
        verbosity: pdfjsLib.VerbosityLevel?.ERRORS,
      });
      files.set(file, { task, doc: null });
      const doc = await task.promise;
      if (files.get(file)?.task !== task) return; // closed while it opened
      files.set(file, { task, doc });
      self.postMessage({ type: 'opened', file, numPages: doc.numPages });
    } catch (error) {
      await close(file);
      self.postMessage({ type: 'open-failed', file, message: String(error?.message || error) });
    }
    return;
  }
  if (message.type === 'thumb') {
    const { id } = message;
    try {
      const doc = files.get(message.file)?.doc;
      if (!doc) throw new Error('No document');
      const page = await doc.getPage(message.pageNumber);
      const rotation = (((page.rotate || 0) + (Number(message.rotation) || 0)) % 360 + 360) % 360;
      const viewport = page.getViewport({ scale: message.scale, rotation });
      const canvas = new OffscreenCanvas(Math.max(1, Math.floor(viewport.width)), Math.max(1, Math.floor(viewport.height)));
      const context = canvas.getContext('2d', { alpha: false });
      if (message.uniform) wrapUniformStroke(context);
      await page.render({
        canvasContext: context,
        canvas,
        viewport,
        // The viewer draws the file's marks itself; a page list that shows
        // the file as it is asks for them.
        ...(message.annotations ? { annotationMode: pdfjsLib.AnnotationMode.ENABLE } : await pageRenderOptions(page)),
      }).promise;
      page.cleanup?.();
      const blob = message.encode ? await encode(canvas) : null;
      const bitmap = canvas.transferToImageBitmap();
      self.postMessage({ type: 'thumb', id, bitmap, blob }, [bitmap]);
    } catch (error) {
      self.postMessage({ type: 'thumb-failed', id, message: String(error?.message || error) });
    }
    return;
  }
  if (message.type === 'close') {
    const closing = message.file == null ? [...files.keys()] : [message.file];
    await Promise.all(closing.map(close));
  }
};
