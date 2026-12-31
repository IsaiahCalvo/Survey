/**
 * signaturePicture.js — a drawn or typed signature as a see-through PNG
 * (Nightly 'signature-tool'). The picture is drawn at 2x and trimmed to the
 * ink, so it lands tight around the signature.
 */
export const SIGNATURE_INKS = Object.freeze([
  { id: 'black', label: 'Black', hex: '#111111' },
  { id: 'blue', label: 'Blue', hex: '#1f3fbf' },
  { id: 'red', label: 'Red', hex: '#c62828' },
]);
// The line a drawn one is written with, and the size a typed one is set in
// (owner 2026-12-31: any color, "a slider and an input field for the font size").
// `stops` are the numbers under the slider.
export const SIGNATURE_WIDTH = Object.freeze({ stops: Object.freeze([1, 2, 3, 4, 6, 8]), start: 2.5, decimals: 1 });
export const SIGNATURE_SIZE = Object.freeze({ stops: Object.freeze([16, 24, 36, 48, 72, 96]), start: 48, decimals: 0 });
export const isOwnInk = (hex) => !SIGNATURE_INKS.some((ink) => ink.hex.toLowerCase() === String(hex).toLowerCase());
// Typed styles, in fonts the app carries (signatureFonts.css). `grow` evens
// them out: one hand is drawn smaller in its font than the others.
export const SIGNATURE_FONTS = Object.freeze([
  { id: 'flowing', label: 'Flowing', family: "Allura, 'Snell Roundhand', cursive", grow: 1.1 },
  { id: 'quick', label: 'Quick', family: "'Mrs Saint Delafield', 'Segoe Script', cursive", grow: 1.25 },
  { id: 'neat', label: 'Neat', family: "Caveat, 'Bradley Hand', cursive", grow: 1 },
]);
const PAD = 6;

/** The box around every pixel with ink (alpha > 8), or null when there is none. */
export function inkBounds(data, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] <= 8) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** A canvas cut down to its ink (plus a little room) as { src, width, height } in CSS px; null when empty. */
export function trimmedPicture(canvas, scale = 2) {
  const ctx = canvas.getContext('2d');
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const b = inkBounds(data, canvas.width, canvas.height);
  if (!b) return null;
  const x = Math.max(0, b.x - PAD);
  const y = Math.max(0, b.y - PAD);
  const w = Math.min(canvas.width - x, b.w + PAD * 2);
  const h = Math.min(canvas.height - y, b.h + PAD * 2);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h);
  const src = out.toDataURL('image/png');
  out.width = 1;
  out.height = 1;
  return { src, width: Math.max(1, Math.round(w / scale)), height: Math.max(1, Math.round(h / scale)) };
}

/** Strokes ([[{x,y}...]...] in CSS px of a w x h pad) drawn in `ink` at `lineWidth`. */
export function drawnSignature(strokes, { width, height, ink, lineWidth, scale = 2 }) {
  if (!Array.isArray(strokes) || !strokes.some((s) => s?.length)) return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  paintStrokes(ctx, strokes, { ink, lineWidth });
  return trimmedPicture(canvas, scale);
}

/** The pad's own paint (the live pad and the saved picture draw the same way). */
export function paintStrokes(ctx, strokes, { ink, lineWidth }) {
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of strokes) {
    if (!stroke?.length) continue;
    if (stroke.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke[0].x, stroke[0].y, lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(stroke[0].x, stroke[0].y);
    for (let i = 1; i < stroke.length - 1; i += 1) {
      const mid = { x: (stroke[i].x + stroke[i + 1].x) / 2, y: (stroke[i].y + stroke[i + 1].y) / 2 };
      ctx.quadraticCurveTo(stroke[i].x, stroke[i].y, mid.x, mid.y);
    }
    const last = stroke[stroke.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }
}

export const fontCss = (fontId, size) => {
  const font = SIGNATURE_FONTS.find((f) => f.id === fontId) || SIGNATURE_FONTS[0];
  return `400 ${Math.round(size * font.grow)}px ${font.family}`;
};

/** Waits for a style's font, so the picture is never drawn in a stand-in. A font that won't come holds nothing up. */
export async function signatureFontReady(fontId, text) {
  await Promise.race([
    Promise.resolve(document.fonts?.load(fontCss(fontId, 40), text)).catch(() => {}),
    new Promise((resolve) => { setTimeout(resolve, 1500); }),
  ]);
}

/** Typed text in one of the styles, as a trimmed picture; null for blank text. */
export function typedSignature(text, { fontId, ink, size = SIGNATURE_SIZE.start, scale = 2 }) {
  const value = String(text || '').trim();
  if (!value) return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = fontCss(fontId, size * scale);
  ctx.font = font;
  // Room for the loops these hands throw past the letters' own box.
  const box = ctx.measureText(value);
  const edge = size * scale;
  const above = Math.ceil((box.actualBoundingBoxAscent || edge) + edge / 2);
  canvas.width = Math.min(4000, Math.ceil(box.width + edge * 2));
  canvas.height = above + Math.ceil((box.actualBoundingBoxDescent || edge / 2) + edge / 2);
  ctx.font = font;
  ctx.fillStyle = ink;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(value, edge, above);
  return trimmedPicture(canvas, scale);
}
