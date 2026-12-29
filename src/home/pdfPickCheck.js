// The check every PDF picked in the Create project dialog passes before it
// joins the list (KAL-925, tester report #2461). New / Import already refused
// a file Survey can't read (its page count, readPdfPageCount); Create project
// added a text file renamed .pdf and a password-protected PDF, and lost a
// 0-byte file without a word. Now a picked file is refused with a reason the
// person can act on, and the dialog names every file it did not add.
// Pure: the readers are passed in, so the tests need no pdf.js.

export const EMPTY_PDF_ERROR = 'This file is empty.';
export const NOT_PDF_ERROR = 'This file is not a PDF.';
export const LOCKED_PDF_ERROR = 'This PDF is locked with a password. Add it again and type the password.';
// Plot's words for the same thing (KAL-1001, E39), with what to do about it.
export const UNREADABLE_PDF_ERROR = 'Survey can’t read that PDF. It may be damaged. Open it in a PDF viewer, save it again, and try that copy.';

// The most the `documents` storage bucket takes in one file (its
// file_size_limit). Checked before anything is sent (#2525).
export const STORED_PDF_MAX_BYTES = 50 * 1024 * 1024;
export const STORED_PDF_SIZE_ERROR = 'This PDF is over 50 MB, the most Survey can store in one file. Split it or make it smaller.';
export const tooBigToStore = (file) => Number(file?.size) > STORED_PDF_MAX_BYTES;

export const PDF_READER_ERROR = 'Survey couldn’t load its PDF reader. Check your connection and try again.';
// Safari says "Load failed", Firefox "NetworkError".
const READER_NOT_LOADED = /fake worker|dynamically imported module|importing a module script|failed to fetch|^load failed|networkerror/i;
/** The PDF reader itself did not load: nothing is wrong with the file. */
export const readerDidNotLoad = (error) => READER_NOT_LOADED.test(String(error?.message || ''));

// A PDF starts with "%PDF-"; readers accept it anywhere in the first 1024 bytes.
const PDF_HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d];
const HEADER_WINDOW = 1024;

/** The picker's own test: a PDF type or a .pdf name. */
export function looksLikePdfName(file) {
  return file?.type === 'application/pdf' || String(file?.name || '').toLowerCase().endsWith('.pdf');
}

/** True when "%PDF-" is in the first 1024 bytes. */
export function hasPdfHeader(bytes) {
  if (!bytes || !bytes.length) return false;
  const end = Math.min(bytes.length, HEADER_WINDOW) - PDF_HEADER.length;
  for (let i = 0; i <= end; i += 1) {
    let match = true;
    for (let j = 0; j < PDF_HEADER.length; j += 1) {
      if (bytes[i + j] !== PDF_HEADER[j]) { match = false; break; }
    }
    if (match) return true;
  }
  return false;
}

/** pdf.js says "PasswordException" when a PDF needs a password to open. */
export function isPasswordError(error) {
  return error?.name === 'PasswordException' || /password/i.test(String(error?.message || ''));
}

/**
 * Why a file Survey could not open is refused, in the same words wherever it
 * is added (#2579): empty, not a PDF, needs a password, or unreadable.
 */
export function unreadablePdfReason(bytes, error = null) {
  if (!bytes?.byteLength) return EMPTY_PDF_ERROR;
  if (!hasPdfHeader(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))) return NOT_PDF_ERROR;
  if (isPasswordError(error)) return LOCKED_PDF_ERROR;
  // The reader itself did not load (no connection): nothing is wrong with the file.
  return readerDidNotLoad(error) ? PDF_READER_ERROR : UNREADABLE_PDF_ERROR;
}

/**
 * True when the error is about the file itself. A reader that could not load
 * (no signal, no pdf.js) says nothing about the file, so it is not refused.
 */
export function isDamagedPdfError(error) {
  return isPasswordError(error) || error?.name === 'InvalidPDFException' || /no readable pages/i.test(String(error?.message || ''));
}

/**
 * Checks one picked file. `readBytes(file)` gives its bytes (ArrayBuffer or
 * Uint8Array); `countPages(bytes, file)` is the upload path's page count, which
 * throws or gives nothing for a file Survey can't open.
 * Resolves { ok: true, pageCount } or { ok: false, error }. Never throws.
 */
export async function checkPickedPdf(file, { readBytes, countPages }) {
  if (!looksLikePdfName(file)) return { ok: false, error: NOT_PDF_ERROR };
  if (!(Number(file?.size) > 0)) return { ok: false, error: EMPTY_PDF_ERROR };
  if (tooBigToStore(file)) return { ok: false, error: STORED_PDF_SIZE_ERROR };
  let bytes;
  try {
    const data = await readBytes(file);
    bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  } catch {
    return { ok: false, error: UNREADABLE_PDF_ERROR };
  }
  if (!bytes.byteLength) return { ok: false, error: EMPTY_PDF_ERROR };
  if (!hasPdfHeader(bytes)) return { ok: false, error: NOT_PDF_ERROR };
  try {
    const pageCount = await countPages(bytes, file);
    if (!Number.isInteger(pageCount) || pageCount < 1) return { ok: false, error: UNREADABLE_PDF_ERROR };
    return { ok: true, pageCount };
  } catch (error) {
    return { ok: false, error: unreadablePdfReason(bytes, error) };
  }
}

/**
 * Checks each picked file in turn (one parse at a time keeps a big batch from
 * holding every file in memory at once).
 * Resolves { accepted: [{ file, pageCount }], refused: [{ file, error }] }.
 */
export async function checkPickedPdfs(files, readers) {
  const accepted = [];
  const refused = [];
  for (const file of files || []) {
    const result = await checkPickedPdf(file, readers);
    if (result.ok) accepted.push({ file, pageCount: result.pageCount });
    else refused.push({ file, error: result.error });
  }
  return { accepted, refused };
}

/** The dialog's message naming every file that was not added, or ''. */
export function refusedFilesMessage(refused) {
  const list = (refused || []).filter(Boolean);
  if (!list.length) return '';
  const nameOf = (entry) => entry.file?.name || 'A file';
  if (list.length === 1) return `“${nameOf(list[0])}” was not added. ${list[0].error}`;
  return `${list.length} files were not added:${list.map((entry) => `\n• ${nameOf(entry)}: ${entry.error}`).join('')}`;
}

/**
 * Saves the extra names (name_aliases) of documents, one write at a time per
 * document, each write carrying every name saved before it in this run:
 * identical files uploaded side by side share one row, and two writes of the
 * whole list at once would keep only the last name.
 * `update(id, patch)` writes the row; `onError(error, name)` is told of a
 * failed write. save(doc, name) resolves true when the name is on the row
 * (already there, or written), false when the write failed. Never rejects.
 */
export function makeAliasSaver(update, onError = () => {}) {
  const chains = new Map();
  const saved = new Map();
  return (doc, name) => {
    const run = (chains.get(doc.id) || Promise.resolve()).then(async () => {
      const current = [...new Set([...(saved.get(doc.id) || []), ...(doc.name_aliases || [])])];
      if (current.includes(name)) return true;
      const next = [...current, name];
      try {
        await update(doc.id, { name_aliases: next });
      } catch (error) {
        onError(error, name);
        return false;
      }
      saved.set(doc.id, next);
      return true;
    });
    chains.set(doc.id, run);
    return run;
  };
}

/**
 * What Create project tells the person after the project exists, or '':
 * files that did not upload, and picked files with the same bytes as another
 * one, which became an extra name of that file (Survey keeps one copy).
 * `outcome` is { failed: [{ fileName, error }], merged: [{ name, into }] }.
 */
export function createProjectOutcomeNote(outcome) {
  const parts = [];
  const failed = (outcome?.failed || []).filter(Boolean);
  const merged = (outcome?.merged || []).filter(Boolean);
  if (failed.length === 1) parts.push(`“${failed[0].fileName}” could not be uploaded.`);
  else if (failed.length > 1) parts.push(`${failed.length} files could not be uploaded: ${failed.map((f) => f.fileName).join(', ')}.`);
  for (const { name, into } of merged) {
    parts.push(`“${name}” is identical to “${into}”, so it was kept as an extra name of that file.`);
  }
  return parts.join(' ');
}
