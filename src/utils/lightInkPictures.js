/**
 * Black ink on Dark pages, for marks that are pictures: a signature and a
 * black symbol stamp are see-through pictures of black ink, and could not be
 * seen on the near-black paper. They show in the soft white that black lines
 * get there (styles/darkPages.css). Only on screen: the saved mark, exports
 * and prints keep the picture as it is. A photo, or ink in a colour, stays.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { DARK_PAGES_ATTR, DARK_PAGES_EVENT } from './darkPages.js';

export const LIGHT_INK = '#e6e6e6';
const DARKEST = 64; // the darkest signature ink is #111111
const PROBE_SIDE = 200;

/** True for see-through pixels whose ink is all black: `data` is RGBA. */
export function isBlackInk(data) {
  let ink = 0;
  let clear = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] <= 8) clear += 1;
    else if (data[i + 3] > 128) {
      if (Math.max(data[i], data[i + 1], data[i + 2]) > DARKEST) return false;
      ink += 1;
    }
  }
  return ink > 0 && clear > data.length / 4 / 4;
}

const known = new Map(); // src -> its light copy, or null for one that stays
const listeners = new Set();
let version = 0;
const tell = () => { version += 1; listeners.forEach((listener) => listener()); };

const canvasOf = (image, width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
};

function lightCopy(image) {
  const width = image.naturalWidth || PROBE_SIDE;
  const height = image.naturalHeight || PROBE_SIDE;
  const shrink = Math.min(1, PROBE_SIDE / Math.max(width, height));
  const probe = canvasOf(image, width * shrink, height * shrink);
  if (!isBlackInk(probe.ctx.getImageData(0, 0, probe.canvas.width, probe.canvas.height).data)) return null;
  const { canvas, ctx } = canvasOf(image, width, height);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = LIGHT_INK;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

function lookAt(src) {
  known.set(src, null);
  const image = new Image();
  image.onload = () => {
    try {
      const light = lightCopy(image);
      if (light) { known.set(src, light); tell(); }
    } catch { /* it stays as it is */ }
  };
  image.src = src;
}

const darkPagesOn = () => typeof document !== 'undefined' && document.documentElement.getAttribute(DARK_PAGES_ATTR) === 'on';
const stateNow = () => (darkPagesOn() ? version : -1);
const subscribe = (listener) => {
  listeners.add(listener);
  window.addEventListener(DARK_PAGES_EVENT, listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener(DARK_PAGES_EVENT, listener);
  };
};

/** (mark) => what its <image> takes on top of its own: a light picture, or nothing. */
export function useLightInkPictures() {
  const state = useSyncExternalStore(subscribe, stateNow, () => -1);
  return useCallback((obj) => {
    const src = obj?.src || obj?.dataUrl;
    if (state < 0 || !/^data:image\/(png|svg)/i.test(src || '')) return undefined;
    if (!known.has(src)) lookAt(src);
    const light = known.get(src);
    return light ? { href: light } : undefined;
  }, [state]);
}
