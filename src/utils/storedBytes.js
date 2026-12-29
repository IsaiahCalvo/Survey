/**
 * Big PDFs in the browser's store (KAL-1052). Chrome refuses one value of more
 * than about 127 MB ("The serialized value is too large"), but a Blob is not
 * counted, so big bytes are written as one. Writing them also takes longer
 * than a small file may.
 */
const BIG_BYTES = 64 * 1024 * 1024;

/** What to put in the store for these bytes: themselves, or a Blob when big. */
export const storableBytes = (buffer, bigBytes = BIG_BYTES) => (
  buffer.byteLength > bigBytes && typeof Blob === 'function' ? new Blob([buffer]) : buffer
);

/** The bytes as an ArrayBuffer, however they were stored. */
export const readStoredBytes = async (stored) => (
  typeof stored?.arrayBuffer === 'function' ? stored.arrayBuffer() : stored
);

/** Time to allow for writing `size` bytes: 5 MB a second on a slow disk. */
export const storeTimeFor = (timeoutMs, size) => timeoutMs + Math.round((Number(size) || 0) / 5_000);
