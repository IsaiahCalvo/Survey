// iPhone photos are HEIC. Safari draws them; Chrome, Edge, Firefox and the
// desktop app can't, so there Survey reads them itself (#2496). Every place
// that opens a picture goes through decodePicture().

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']);

/** By the file's first bytes, since Windows gives a .heic file no type. */
export function isHeicBytes(bytes) {
  if (!bytes || bytes.length < 12) return false;
  const word = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
  return word(4) === 'ftyp' && HEIC_BRANDS.has(word(8));
}

/** True for a file named or typed as HEIC. */
export function isHeicFile(file) {
  return /^image\/hei[cf]/i.test(file?.type || '') || /\.(heic|heif)$/i.test(file?.name || '');
}

let worker = null;
let idle = null;
let nextRequestId = 1;
const pending = new Map();

// The reader itself did not come down (no internet the first time): nothing is
// wrong with the photo, and the message says so (KAL-1051).
function readerError(message) {
  if (!/failed to fetch|load failed|networkerror/i.test(message)) return new Error(message);
  return Object.assign(new Error('Survey couldn’t load what it reads iPhone photos (HEIC) with. Check your connection and try again.'), { readerMissing: true });
}

function retire(message) {
  worker?.terminate();
  worker = null;
  for (const entry of pending.values()) entry.reject(readerError(message));
  pending.clear();
}

function askWorker(bytes) {
  clearTimeout(idle);
  if (!worker) {
    worker = new Worker(new URL('../workers/heicDecodeWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const entry = pending.get(data?.requestId);
      if (!entry) return;
      pending.delete(data.requestId);
      if (data.error) entry.reject(readerError(data.error)); else entry.resolve(data.bitmap);
      // The reader keeps a photo's worth of memory: give it back when done.
      if (!pending.size) idle = setTimeout(() => retire('stopped'), 20_000);
    };
    worker.onerror = () => retire('Failed to fetch the photo reader');
  }
  return new Promise((resolve, reject) => {
    const requestId = nextRequestId;
    nextRequestId += 1;
    pending.set(requestId, { resolve, reject });
    worker.postMessage({ requestId, bytes }, [bytes.buffer]);
  });
}

/**
 * Any picture this browser or Survey can read -> an ImageBitmap, upright.
 * Rejects when neither can.
 */
export async function decodePicture(blob, options) {
  try {
    return await createImageBitmap(blob, options);
  } catch (error) {
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    if (!isHeicBytes(head) || typeof Worker === 'undefined') throw error;
    return askWorker(new Uint8Array(await blob.arrayBuffer()));
  }
}
