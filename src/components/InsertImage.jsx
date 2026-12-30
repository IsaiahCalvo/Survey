// Nightly 'insert-image' (Drawboard parity): the Text group's Image button
// picks a picture file, then the picture follows the pointer and lands where
// the page is clicked (Esc or a click off the page lets go; a phone drops it
// mid-page, since a finger pans). A picture pasted from the clipboard (Ctrl/Cmd+V
// with no text field focused) lands where the pointer is over a page, else in
// the middle of the page in view. See utils/insertedImage.js for the mark.
import { useEffect } from 'react';
import { armLibraryItem, placeLibraryItem } from '../markLibrary/markLibraryPlacement.js';
import { decodePicture, holdPicture, isHeicFile } from '../utils/heicPhoto.js';
import { showToast } from '../utils/toast.js';
import { isTypingTarget } from '../utils/typingTarget.js';
import {
  INSERTED_IMAGE_MAX_BYTES,
  INSERTED_IMAGE_MAX_PX,
  fitPixels,
  insertedImageItem,
  openImageFilePicker,
} from '../utils/insertedImage.js';

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await decodePicture(file); } catch (error) { if (error?.readerMissing || error?.cutOff) throw error; /* fall back to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The picture as a PNG (kept for PNGs, GIFs, WebPs and SVGs, which may be see-through) or JPEG data URL within the size caps. */
export async function imageFileToDataUrl(file, { maxPx = INSERTED_IMAGE_MAX_PX, maxBytes = INSERTED_IMAGE_MAX_BYTES } = {}) {
  const bitmap = await decode(file);
  const natural = { width: bitmap.width || bitmap.naturalWidth, height: bitmap.height || bitmap.naturalHeight };
  let size = fitPixels(natural.width, natural.height, maxPx);
  const canvas = document.createElement('canvas');
  const draw = (fill) => {
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (fill) { ctx.fillStyle = 'white'; ctx.fillRect(0, 0, size.width, size.height); }
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  };
  try {
    if (/png|gif|webp|svg/i.test(file.type || '')) {
      draw(false);
      const png = canvas.toDataURL('image/png');
      if (png.length <= maxBytes) return { src: png, ...natural };
    }
    for (let tries = 0; tries < 6; tries += 1) {
      draw(true);
      for (const quality of [0.85, 0.72, 0.6]) {
        const jpeg = canvas.toDataURL('image/jpeg', quality);
        if (jpeg.length <= maxBytes) return { src: jpeg, ...natural };
      }
      size = { width: Math.max(1, Math.round(size.width * 0.75)), height: Math.max(1, Math.round(size.height * 0.75)) };
    }
    return null;
  } finally {
    bitmap.close?.();
  }
}

async function imageItemFromFile(file) {
  if (!file || !(/^image\//i.test(file.type || '') || isHeicFile(file))) return null;
  let picture = null;
  let reason = null;
  try { picture = await imageFileToDataUrl(await holdPicture(file)); } catch (error) {
    if (error?.readerMissing) reason = error.message;
    if (error?.notHandedOver) reason = 'Survey couldn’t get that photo from your device. Pick it again.';
    console.warn('[insert-image] could not read the picture', error);
  }
  if (!picture) {
    showToast(reason || `Survey can't read ${file.name ? `“${file.name}”` : 'that picture'}. Try a JPG or PNG.`, 'error');
    return null;
  }
  return insertedImageItem({
    src: picture.src,
    pixelWidth: picture.width,
    pixelHeight: picture.height,
    name: String(file.name || 'Image').replace(/\.[^.]+$/, '') || 'Image',
  });
}

/** Place a picture file on the page; `where` as placeLibraryItem takes it. */
export async function insertImageFile(file, where = { center: true }) {
  const item = await imageItemFromFile(file);
  return Boolean(item) && placeLibraryItem(item, where);
}

const DROP_STEP_PX = 24;

/** Pictures dropped on a page land where they were let go; several step down and right. */
export async function dropImageFiles(files, { clientX, clientY }) {
  let placed = 0;
  for (const file of files) {
    const item = await imageItemFromFile(file);
    if (!item) continue;
    const step = placed * DROP_STEP_PX;
    // A step past the page's edge goes back to the spot itself.
    if (placeLibraryItem(item, { clientX: clientX + step, clientY: clientY + step })
      || placeLibraryItem(item, { clientX, clientY })) placed += 1;
  }
  return placed;
}

// Only a mouse (or trackpad) as the main pointer aims: the picture waits on it for a click.
// A phone or tablet drops it mid-page at once. "Has a pen" is no answer: on a phone with
// one, nothing showed after a photo was taken or picked (KAL-1018).
function canAim() {
  try { return typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches === true; } catch { return false; }
}

/** Arm a picture file so the next click on a page places it there (tester report #1633). */
export async function armImageFile(file) {
  const item = await imageItemFromFile(file);
  if (!item) return false;
  armLibraryItem(item);
  return true;
}

/** Open the file picker; the picture chosen lands where the page is clicked next. */
export function pickImageToInsert() {
  return openImageFilePicker((file) => {
    if (canAim()) armImageFile(file);
    else insertImageFile(file);
  });
}

/** Mount once per open document: a pasted picture becomes an image mark. */
export default function InsertImagePasteHost({ enabled = false }) {
  useEffect(() => {
    if (!enabled) return undefined;
    let pointer = null;
    const onMove = (e) => { pointer = { clientX: e.clientX, clientY: e.clientY }; };
    const onPaste = (e) => {
      if (e.defaultPrevented || isTypingTarget(e.target) || isTypingTarget(document.activeElement)) return;
      if (document.body.getAttribute('data-readonly') === 'true') return;
      const file = [...(e.clipboardData?.files || [])].find((f) => /^image\//i.test(f.type || ''));
      if (!file) return;
      e.preventDefault();
      imageItemFromFile(file).then((item) => {
        if (!item || placeLibraryItem(item, pointer || { center: true })) return;
        // Not over a page: drop it in the middle of the page in view instead.
        if (pointer) placeLibraryItem(item, { center: true });
      });
    };
    window.addEventListener('pointermove', onMove, true);
    document.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('paste', onPaste);
    };
  }, [enabled]);
  return null;
}
