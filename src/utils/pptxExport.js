import PptxGenJS from 'pptxgenjs';
import { loadPdfjs } from './pdfWorkerConfig.js';

export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

export async function buildPowerPoint(pdf, { title = 'Survey PDF', createCanvas = () => document.createElement('canvas') } = {}) {
  const deck = new PptxGenJS();
  deck.title = title.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
  const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
  const width = Math.max(1, 13.333 * Math.min(1, first.width / first.height));
  const height = Math.max(1, 13.333 * Math.min(1, first.height / first.width));
  deck.defineLayout({ name: 'Survey', width, height });
  deck.layout = 'Survey';

  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    const size = page.getViewport({ scale: 1 });
    const scale = Math.min(3, 2560 / Math.max(size.width, size.height));
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas();
    try {
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
      const fit = Math.min(width / size.width, height / size.height);
      const w = size.width * fit;
      const h = size.height * fit;
      deck.addSlide().addImage({
        data: canvas.toDataURL('image/png'),
        x: (width - w) / 2,
        y: (height - h) / 2,
        w,
        h,
        altText: `Survey PDF page ${number}`,
      });
    } finally {
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
    }
  }

  return deck.write({ outputType: 'uint8array', compression: true });
}

export async function pdfToPowerPoint(bytes, title) {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes) });
  try {
    return await buildPowerPoint(await task.promise, { title });
  } finally {
    await task.destroy();
  }
}
