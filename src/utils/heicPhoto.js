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
 * True for a JPEG or PNG whose end is missing (a download that stopped).
 * Chrome refuses one. Safari and Firefox hand back a picture with nothing in
 * the missing part, so a new document from it was a blank page with no word
 * about it (KAL-1052).
 */
export function isCutOffPicture(bytes) {
  if (!bytes || bytes.length < 12) return false;
  if (bytes[0] === 0xFF && bytes[1] === 0xD8) {
    // Past the headers first: the small preview inside them has an end too.
    let at = 2;
    while (at + 4 <= bytes.length && bytes[at] === 0xFF && bytes[at + 1] !== 0xDA) {
      if (bytes[at + 1] === 0xFF) { at += 1; continue; }
      at += 2 + ((bytes[at + 2] << 8) | bytes[at + 3]);
    }
    if (at + 4 > bytes.length) return true;
    if (bytes[at] !== 0xFF) return false; // not laid out as expected: let the browser say
    for (let i = bytes.indexOf(0xFF, at + 2); i >= 0; i = bytes.indexOf(0xFF, i + 1)) {
      if (bytes[i + 1] === 0xD9) return false;
    }
    return true;
  }
  if (bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) {
    for (let i = bytes.lastIndexOf(0x49); i >= 0; i = i ? bytes.lastIndexOf(0x49, i - 1) : -1) {
      if (bytes[i + 1] === 0x45 && bytes[i + 2] === 0x4E && bytes[i + 3] === 0x44) return false;
    }
    return true;
  }
  return false;
}

const cutOffError = () => Object.assign(new Error('The picture is cut off'), { cutOff: true });

/**
 * Any picture this browser or Survey can read -> an ImageBitmap, upright.
 * Rejects when neither can, and when the picture's end is missing.
 */
export async function decodePicture(blob, options) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob, options);
  } catch (error) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (isCutOffPicture(bytes)) throw cutOffError();
    if (!isHeicBytes(bytes) || typeof Worker === 'undefined') throw error;
    return askWorker(bytes);
  }
  if (isCutOffPicture(new Uint8Array(await blob.arrayBuffer()))) {
    bitmap.close?.();
    throw cutOffError();
  }
  return bitmap;
}

/**
 * The picked photo, its bytes read once and held here. A phone lends a picked
 * file for a moment only, and each look at it asks the phone again: a later
 * one can fail on a good photo, and so can the first (seen on Android 15 and
 * 16). The same look then goes on failing, so each further try asks in another
 * way. When all fail the error says `notHandedOver`: the picture is not at
 * fault, and picking it again helps (KAL-1018).
 */
const WAYS_TO_READ = [
  [0, (file) => file.arrayBuffer()],
  // A cut of the file is a file of its own to the browser.
  [400, (file) => file.slice(0, file.size, file.type).arrayBuffer()],
  [1200, (file) => new Response(file).arrayBuffer()],
];

export async function holdPicture(file) {
  const failures = [];
  for (const [pause, read] of WAYS_TO_READ) {
    if (pause) await new Promise((done) => { setTimeout(done, pause); });
    try {
      const bytes = await read(file);
      if (bytes.byteLength) {
        if (failures.length) console.warn(`[picked photo] handed over on try ${failures.length + 1}`, failures.join('; '));
        return new File([bytes], file.name || 'picture', { type: file.type });
      }
      failures.push('no bytes');
    } catch (error) { failures.push(String(error)); }
  }
  throw Object.assign(new Error('The phone did not hand the photo over', { cause: failures.join('; ') }), { notHandedOver: true });
}
