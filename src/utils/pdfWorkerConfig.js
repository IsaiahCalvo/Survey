/*
 * Lazy pdf.js loader + one-time worker configuration.
 *
 * pdfjs-dist (the main library, ~hundreds of KB) used to be imported eagerly by
 * viewerShared.js purely to run `GlobalWorkerOptions.workerSrc = ...` at module
 * load. Because viewerShared, Dashboard and PdfPageThumb are all reachable from
 * the first-paint shell, that dragged pdf.js into the entry chunk even though it
 * is only needed once a user actually opens / uploads a PDF.
 *
 * Call loadPdfjs() right before the first getDocument on each path instead. The
 * dynamic import() lets the bundler split pdf.js into its own chunk, and the
 * promise is memoised so the worker is configured exactly once per session.
 *
 * The live pdf.js viewer engine (PdfjsViewerContainer.jsx) and the PdfjsArm
 * prototype still set workerSrc themselves at module load; the `if (!workerSrc)`
 * guard makes any double-configure a harmless no-op.
 */
// iPhones can't read pdf.js's text stream without this. main.jsx installs it for
// the app; the public tool pages (src/tools) start from here instead.
import './readableStreamAsyncIterator.js';

let pdfjsPromise;

// pdf.js never forgets a worker that did not load: opened once with no
// internet, every later PDF failed until a reload, or was read on the main
// thread (KAL-1051). So the worker's file is brought down here first, and
// pdf.js only starts it once it is on the device. A web page only: the
// installed apps carry the file.
async function bringWorker(url, page = globalThis.location) {
  if (!/^https?:$/.test(page?.protocol || '') || typeof fetch !== 'function') return;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to fetch the PDF reader (${response.status})`);
  await response.arrayBuffer();
}

export const loadPdfjs = () => {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const { default: pdfWorker } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
      if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;
      }
      await bringWorker(pdfWorker);
      return pdfjsLib;
    })();
    // A failed load is not kept: the next PDF asks again.
    pdfjsPromise.catch(() => { pdfjsPromise = null; });
  }
  return pdfjsPromise;
};
