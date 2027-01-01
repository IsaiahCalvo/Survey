// Is this really from Apple? (KAL-1087)
//
// The App Store signs every purchase and every notice about one as a JWS, with
// the certificates that vouch for the signature inside it (x5c). A plan is only
// ever given for a JWS that passes all of this:
//   - three certificates, the last of them Apple Root CA - G3, byte for byte
//     (its fingerprint is pinned below);
//   - each certificate signed by the next, and in date when Apple signed;
//   - the two marks Apple puts on the certificates of the App Store's servers,
//     so another certificate Apple hands out can't sign a purchase;
//   - the JWS signed by the first certificate.
// Plain WebCrypto with no package, so Deno, Node and the tests run one file.

/** SHA-256 of Apple Root CA - G3 (support.apple.com/126047). */
export const APPLE_ROOT_FINGERPRINT = '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179';

const LEAF_MARK = '1.2.840.113635.100.6.11.1';
const INTERMEDIATE_MARK = '1.2.840.113635.100.6.2.1';
const BASIC_CONSTRAINTS = '2.5.29.19';
const CURVES = { '1.2.840.10045.3.1.7': ['P-256', 32], '1.3.132.0.34': ['P-384', 48] };
const HASHES = { '1.2.840.10045.4.3.2': 'SHA-256', '1.2.840.10045.4.3.3': 'SHA-384' };
const MAX_JWS_CHARS = 64 * 1024;

export class AppleSignatureError extends Error {}
const refuse = (why) => { throw new AppleSignatureError(why); };

function bytesOfBase64(text) {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return refuse('not base64');
  }
}

const bytesOfBase64Url = (text) => {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) refuse('not base64url');
  return bytesOfBase64(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
};

function jsonOf(part) {
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytesOfBase64Url(part)));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch (error) {
    if (error instanceof AppleSignatureError) throw error;
  }
  return refuse('not a JSON object');
}

// ---- DER, as much of it as a certificate needs ----

/** One element: its tag, its whole bytes, and its content. */
function element(bytes, at) {
  if (at + 2 > bytes.length) refuse('certificate cut short');
  const tag = bytes[at];
  let length = bytes[at + 1];
  let start = at + 2;
  if (length & 0x80) {
    const count = length & 0x7f;
    if (count < 1 || count > 3 || start + count > bytes.length) refuse('bad length in certificate');
    length = 0;
    for (let i = 0; i < count; i += 1) length = length * 256 + bytes[start + i];
    start += count;
  }
  const end = start + length;
  if (end > bytes.length) refuse('certificate cut short');
  return { tag, end, whole: bytes.subarray(at, end), content: bytes.subarray(start, end) };
}

function childrenOf(node, tag = 0x30) {
  if (node?.tag !== tag) refuse('unexpected part in certificate');
  const list = [];
  for (let at = 0; at < node.content.length;) {
    const child = element(node.content, at);
    list.push(child);
    at = child.end;
  }
  return list;
}

function oidOf(node) {
  if (node?.tag !== 0x06 || !node.content.length) refuse('unexpected part in certificate');
  const numbers = [];
  let value = 0;
  for (const byte of node.content) {
    value = value * 128 + (byte & 0x7f);
    if (!(byte & 0x80)) { numbers.push(value); value = 0; }
  }
  const first = Math.min(2, Math.floor(numbers[0] / 40));
  return [first, numbers[0] - first * 40, ...numbers.slice(1)].join('.');
}

function timeOf(node) {
  const text = new TextDecoder().decode(node?.content ?? new Uint8Array());
  const m = /^(\d{2}|\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(text);
  if (!m || (node.tag === 0x17) !== (m[1].length === 2) || ![0x17, 0x18].includes(node.tag)) refuse('bad date in certificate');
  const year = m[1].length === 4 ? Number(m[1]) : Number(m[1]) + (Number(m[1]) < 50 ? 2000 : 1900);
  return Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

/** An ECDSA signature as certificates write it (two integers) to the fixed-size pair WebCrypto takes. */
function rawSignature(der, size) {
  const parts = childrenOf(element(der, 0));
  if (parts.length !== 2) refuse('bad signature');
  const out = new Uint8Array(size * 2);
  parts.forEach((part, index) => {
    if (part.tag !== 0x02) refuse('bad signature');
    let number = part.content;
    while (number.length > 1 && number[0] === 0) number = number.subarray(1);
    if (number.length > size) refuse('bad signature');
    out.set(number, size * (index + 1) - number.length);
  });
  return out;
}

function readCertificate(bytes) {
  const outer = element(bytes, 0);
  if (outer.end !== bytes.length) refuse('extra bytes after certificate');
  const [tbs, algorithm, signature, ...rest] = childrenOf(outer);
  if (rest.length || signature?.tag !== 0x03 || signature.content[0] !== 0) refuse('unexpected part in certificate');
  const fields = childrenOf(tbs);
  if (fields[0]?.tag === 0xa0) fields.shift(); // version
  // serial, signature algorithm, issuer, validity, subject, public key
  const [, , issuer, validity, subject, spki, ...others] = fields;
  const [from, until] = childrenOf(validity).map(timeOf);
  const [keyKind] = childrenOf(spki);
  const curve = CURVES[oidOf(childrenOf(keyKind)[1])];
  if (!curve) refuse('unexpected key in certificate');
  const wrapped = others.find((node) => node.tag === 0xa3);
  const extensions = new Map();
  if (wrapped) {
    for (const extension of childrenOf(element(wrapped.content, 0))) {
      const parts = childrenOf(extension);
      extensions.set(oidOf(parts[0]), parts.at(-1).content);
    }
  }
  return {
    bytes, tbs: tbs.whole, hash: HASHES[oidOf(childrenOf(algorithm)[0])], signature: signature.content.subarray(1),
    issuer: hex(issuer.whole), subject: hex(subject.whole), from, until, spki: spki.whole, curve, extensions,
  };
}

const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

const keyOf = (certificate) => crypto.subtle.importKey(
  'spki', certificate.spki, { name: 'ECDSA', namedCurve: certificate.curve[0] }, false, ['verify'],
);

function mayIssue(certificate) {
  const value = certificate.extensions.get(BASIC_CONSTRAINTS);
  if (!value) return false;
  const [ca] = childrenOf(element(value, 0));
  return ca?.tag === 0x01 && ca.content[0] !== 0;
}

async function signedBy(certificate, issuer) {
  if (!certificate.hash || certificate.issuer !== issuer.subject || !mayIssue(issuer)) return false;
  return crypto.subtle.verify(
    { name: 'ECDSA', hash: certificate.hash }, await keyOf(issuer),
    rawSignature(certificate.signature, issuer.curve[1]), certificate.tbs,
  );
}

/**
 * The payload of a JWS the App Store signed. Throws AppleSignatureError for
 * anything else. `rootFingerprint` is only for the tests, which make their own
 * certificates; nothing that serves people passes it.
 */
export async function readAppleSigned(jws, options = {}) {
  try {
    return await readSigned(jws, options);
  } catch (error) {
    // WebCrypto has its own errors for a key or a signature it can't read.
    throw error instanceof AppleSignatureError ? error : new AppleSignatureError(`unreadable: ${error?.message ?? error}`);
  }
}

async function readSigned(jws, { rootFingerprint = APPLE_ROOT_FINGERPRINT, now = Date.now() }) {
  if (typeof jws !== 'string' || jws.length > MAX_JWS_CHARS) refuse('not a JWS');
  const parts = jws.split('.');
  if (parts.length !== 3) refuse('not a JWS');
  const header = jsonOf(parts[0]);
  if (header.alg !== 'ES256') refuse('unexpected signature kind');
  if (!Array.isArray(header.x5c) || header.x5c.length !== 3 || header.x5c.some((c) => typeof c !== 'string')) refuse('no certificates');

  const [leaf, intermediate, root] = header.x5c.map((text) => readCertificate(bytesOfBase64(text)));
  const fingerprint = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', root.bytes)));
  if (fingerprint !== rootFingerprint) refuse('not signed under Apple’s root');
  if (!leaf.extensions.has(LEAF_MARK) || !intermediate.extensions.has(INTERMEDIATE_MARK)) refuse('not an App Store certificate');
  if (!await signedBy(intermediate, root) || !await signedBy(leaf, intermediate)) refuse('broken certificate chain');
  if (leaf.curve[0] !== 'P-256') refuse('unexpected key in certificate');

  const signature = bytesOfBase64Url(parts[2]);
  const good = signature.length === 64 && await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' }, await keyOf(leaf), signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!good) refuse('bad signature');

  const payload = jsonOf(parts[1]);
  // A kept purchase is read long after Apple's certificate for it ran out, so
  // the dates are held against the day Apple signed, never a later one.
  const signedAt = Number(payload.signedDate);
  if (!Number.isFinite(signedAt) || signedAt > now + 24 * 60 * 60 * 1000) refuse('no signing date');
  for (const certificate of [leaf, intermediate, root]) {
    if (signedAt < certificate.from || signedAt > certificate.until) refuse('certificate out of date');
  }
  return payload;
}
