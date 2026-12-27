export function toUint8Array(bytesLike) {
  if (!bytesLike) return null;
  if (bytesLike instanceof Uint8Array) return bytesLike;
  if (bytesLike instanceof ArrayBuffer) return new Uint8Array(bytesLike);
  if (ArrayBuffer.isView(bytesLike)) {
    return new Uint8Array(bytesLike.buffer, bytesLike.byteOffset, bytesLike.byteLength);
  }
  return null;
}

export function readPdfLibNumber(value) {
  if (!value) return null;
  try {
    if (typeof value.asNumber === 'function') {
      const numeric = value.asNumber();
      return Number.isFinite(numeric) ? numeric : null;
    }
  } catch {
    // Fall through to string coercion.
  }
  const parsed = Number(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

export function readPdfLibNumberArray(value) {
  if (!value || typeof value.asArray !== 'function') return null;
  const values = value.asArray();
  if (!Array.isArray(values) || values.length === 0) return null;
  const numbers = values.map(readPdfLibNumber).filter(Number.isFinite);
  return numbers.length === values.length ? numbers : null;
}

/**
 * `value.decodeText()` for a text of any length. pdf-lib turns the whole text
 * into characters with one function call, which overflows the stack past about
 * 120,000 of them: the note Survey keeps on a long pen mark is longer.
 */
export function decodePdfLibText(value) {
  if (typeof value?.decodeText !== 'function') return undefined;
  try {
    return value.decodeText();
  } catch (error) {
    if (!(error instanceof RangeError) || typeof value.asBytes !== 'function') throw error;
  }
  const bytes = value.asBytes();
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  // Plain bytes: Survey writes only ASCII this way, one byte a character.
  let text = '';
  for (let start = 0; start < bytes.length; start += 8192) {
    text += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return text;
}

export function readPdfLibText(value) {
  if (!value) return null;
  try {
    if (typeof value.decodeText === 'function') {
      const decoded = decodePdfLibText(value);
      return typeof decoded === 'string' && decoded.length > 0 ? decoded : null;
    }
  } catch {
    // Fall through to string coercion.
  }
  const text = String(value || '').trim();
  return text.length > 0 ? text : null;
}

export function normalizePdfNameToken(rawName) {
  if (typeof rawName !== 'string') return null;
  const trimmed = rawName.trim();
  if (!trimmed) return null;
  return trimmed.startsWith('/') ? trimmed.slice(1) : trimmed;
}

export function readPdfLibNameArray(value) {
  if (!value || typeof value.asArray !== 'function') return null;
  const values = value.asArray();
  if (!Array.isArray(values) || values.length === 0) return null;
  const names = values.map((item) => normalizePdfNameToken(readPdfLibText(item))).filter(Boolean);
  return names.length === values.length ? names : null;
}

export function readPdfLibDashArray(value) {
  if (!value || typeof value.asArray !== 'function') return null;
  const values = value.asArray();
  if (!Array.isArray(values) || values.length === 0) return null;
  const first = values[0];
  if (first && typeof first.asArray === 'function') return readPdfLibNumberArray(first);
  const numbers = values.map(readPdfLibNumber).filter(Number.isFinite);
  return numbers.length === values.length ? numbers : null;
}

export function normalizePdfLineEndings(lineEndings) {
  if (!lineEndings) return null;
  const raw = Array.isArray(lineEndings) ? lineEndings : [lineEndings];
  const normalized = raw
    .map((ending) => normalizePdfNameToken(typeof ending === 'string' ? ending : String(ending || '')))
    .filter(Boolean);
  if (normalized.length === 0) return null;
  if (normalized.length === 1) return [normalized[0], 'None'];
  return [normalized[0], normalized[1]];
}
