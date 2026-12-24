// A page thumbnail's marks (#1687). The thumbnail image is the PDF page only,
// so a blank page with marks on it showed as a white sheet. Drawboard and
// Bluebeam draw a page's markup in its thumbnail; this lays the page's marks
// over the image on a canvas of its own, in the same box and transform, so the
// cached page image never changes and a mark edit repaints only this layer.
// It paints only while the card is on screen, and only when the page's marks
// change.

import { useEffect, useRef, useState } from 'react';
import { paintAnnotationCanvas } from '../utils/annotationCanvasPainter.js';
import { preloadAnnotationImages } from '../utils/annotationImageCache.js';
import { pageMarksPaintPlan, selectPageThumbnailMarkup } from './pageMarksPaintPlan.js';

export default function PageMarksOverlay({ pdfDoc, pageNumber, pageAnnotations, transform }) {
  const canvasRef = useRef(null);
  const [inView, setInView] = useState(false);
  const [painted, setPainted] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof IntersectionObserver === 'undefined') { setInView(true); return undefined; }
    const observer = new IntersectionObserver((entries) => {
      setInView(entries.some((entry) => entry.isIntersecting));
    }, { rootMargin: '200px 0px' });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inView || !pdfDoc) return undefined;
    const markup = selectPageThumbnailMarkup(pageAnnotations, pageNumber);
    if (!markup.objects.length && !markup.callouts.length) { setPainted(false); return undefined; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const canvas = canvasRef.current;
        const boxWidth = canvas?.parentElement?.clientWidth || 0;
        const plan = pageMarksPaintPlan({
          pageWidth: base.width,
          pageHeight: base.height,
          boxWidth,
          dpr: typeof window !== 'undefined' ? window.devicePixelRatio : 1,
          markup,
        });
        if (!plan || !canvas || cancelled) return;
        canvas.width = plan.width;
        canvas.height = plan.height;
        const context = canvas.getContext('2d');
        if (!context) return;
        // Stamps are pictures: they can't be drawn before they are decoded.
        await preloadAnnotationImages(markup.objects);
        if (cancelled) return;
        // Made this small the quick way, a stamp loses its thin lines.
        context.imageSmoothingQuality = 'high';
        paintAnnotationCanvas(context, plan.options);
        setPainted(true);
      } catch {
        // A page the panel can't open (a document closing) just shows no marks.
      }
    }, 120);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [inView, pdfDoc, pageNumber, pageAnnotations]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-page-marks={painted ? '' : undefined}
      style={{
        pointerEvents: 'none',
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        objectFit: 'contain',
        display: 'block',
        // Painted: no word of its own, so a card whose page is being dragged hides it.
        visibility: painted ? undefined : 'hidden',
        transform,
        transformOrigin: 'center center',
      }}
    />
  );
}
