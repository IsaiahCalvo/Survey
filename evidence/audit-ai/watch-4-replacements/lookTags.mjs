// Sketch: Look without a vision model. OCR/PDF text → extractTags.
// Product Look still POSTs the JPEG. Not a product PR.
import { extractTags } from './extractTags.mjs';

/** Squeeze "D- 104" / "310H - R1409" the way a raster OCR line comes out. */
export function squeezeOcr(text) {
  return String(text || '')
    .replace(/([A-Za-z])\s*-\s*/g, '$1-')
    .replace(/(\d)\s+-\s+/g, '$1-')
    .replace(/\bD-\s+(\d)/g, 'D-$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function lookTagsFromOcr(ocrText, dict) {
  const squeezed = squeezeOcr(ocrText);
  return extractTags(squeezed, dict);
}

/** Empty OCR, or a scene with no printed tag, still needs a tiny vision model. */
export function lookNeedsVision(ocrText, dict) {
  return lookTagsFromOcr(ocrText, dict).tags.length === 0;
}
