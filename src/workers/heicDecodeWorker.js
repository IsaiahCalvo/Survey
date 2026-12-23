// Reads one iPhone photo (HEIC) off the main thread, so a 12-megapixel photo
// never holds the page still. Answers with an ImageBitmap.
import { decodeHeicPixels } from '../utils/heicPixels.js';

self.onmessage = async ({ data }) => {
  try {
    const { width, height, pixels } = await decodeHeicPixels(data.bytes);
    const bitmap = await createImageBitmap(new ImageData(pixels, width, height));
    self.postMessage({ requestId: data.requestId, bitmap }, [bitmap]);
  } catch (error) {
    self.postMessage({ requestId: data.requestId, error: error?.message || 'unreadable' });
  }
};
