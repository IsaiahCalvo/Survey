// Many drawings open for anyone but were locked against changes by their
// maker (an owner password only). pdf-lib can't write such a file: it refuses
// it, or saves one no reader can open. So whatever is about to rewrite or copy
// from a stored PDF works on this copy with no lock on it. The stored file is
// never changed.
import { looksEncrypted, unlockPdf } from '../tools/qpdf.js';

/** The same PDF bytes, unlocked when they were locked. Throws words to show when it needs its password. */
export async function plainPdfBytes(bytes, run = null) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!looksEncrypted(data)) return bytes;
  const qpdf = run || (await import('../tools/browser.js')).runQpdf;
  // The same bytes every time, so a copy made twice is the same file.
  const out = await unlockPdf((input, args) => qpdf(input, ['--deterministic-id', ...args]), data);
  return new Uint8Array(out);
}

/** plainPdfBytes for a File or Blob: the one given when it has no lock. */
export async function plainPdfFile(file, run = null) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const plain = await plainPdfBytes(bytes, run);
  return plain === bytes ? file : new File([plain], file.name || 'document.pdf', { type: 'application/pdf' });
}
