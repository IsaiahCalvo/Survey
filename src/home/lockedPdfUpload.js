// A PDF with a password, added to an account (KAL-1001). Survey asks for the
// password once, reads the pages from an unlocked copy, and opens that copy in
// the tab. The file that is stored keeps its password, as when the viewer
// opens one; the password itself is never kept or sent.
import { looksEncrypted } from '../tools/qpdf.js';
import { isPasswordError } from './pdfPickCheck.js';

// File -> its unlocked bytes, or null when the person skipped it.
const unlocked = new WeakMap();
// File -> the copy its tab opens, so opening it again finds the same tab.
const copies = new WeakMap();

/** A renamed copy of a picked file keeps what was asked about it. */
export function carryUnlocked(from, to) {
  if (from !== to && unlocked.has(from)) unlocked.set(to, unlocked.get(from));
  return to;
}

export const isUnlocked = (file) => Boolean(unlocked.get(file));

/** The person pressed "Skip this file" when asked for its password. */
export const isSkipped = (file) => unlocked.has(file) && !unlocked.get(file);

/**
 * The bytes to read `file` with: its own, or an unlocked copy.
 * `countPages(bytes)` rejects when the PDF needs a password; `ask(file, bytes)`
 * resolves to unlocked bytes, or null when the person skips the file.
 */
export async function readableBytes(file, bytes, { countPages, ask }) {
  if (unlocked.has(file)) return unlocked.get(file) || bytes;
  if (!looksEncrypted(bytes)) return bytes;
  try {
    await countPages(bytes);
    return bytes; // encrypted, but it opens without a password
  } catch (error) {
    if (!isPasswordError(error)) return bytes;
  }
  const copy = await ask(file, bytes);
  unlocked.set(file, copy || null);
  return copy || bytes;
}

/** What the new tab opens: the file, or its unlocked copy for this tab only. */
export function fileToOpen(file) {
  if (!isUnlocked(file)) return file;
  const copy = copies.get(file) || new File([unlocked.get(file)], file.name, { type: 'application/pdf', lastModified: file.lastModified });
  copies.set(file, copy);
  return Object.assign(copy, Object.fromEntries(Object.entries(file)), { unlockedForThisTab: true });
}
