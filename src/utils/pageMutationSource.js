import { plainPdfBytes } from './plainPdf.js';

// Page operations accept the same local File or cloud descriptor as the viewer.
// Worker transfers must not detach a storage/cache adapter's retained bytes.
export async function readPageMutationBytes(file, readPdfBytes) {
  const value = typeof file?.arrayBuffer === 'function'
    ? await file.arrayBuffer()
    : typeof readPdfBytes === 'function'
    ? await readPdfBytes(file)
    : null;
  const stored = typeof value?.arrayBuffer === 'function' ? await value.arrayBuffer() : value;
  const bytes = stored instanceof ArrayBuffer || ArrayBuffer.isView(stored)
    ? await plainPdfBytes(stored instanceof ArrayBuffer ? stored : new Uint8Array(stored.buffer, stored.byteOffset, stored.byteLength))
    : stored;
  if (bytes instanceof ArrayBuffer) return bytes.slice(0);
  if (ArrayBuffer.isView(bytes)) return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  throw new Error('PDF source bytes are not available for this page change');
}

// Metadata-only refreshes of our saved cloud version keep its Undo baseline.
export function isSamePageMutationVersion(left, right) {
  if (!left?.id || left.id !== right?.id) return false;
  const sha = file => file.contentSha256 || file.content_sha256;
  return Boolean(sha(left) && sha(left) === sha(right));
}
