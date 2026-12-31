// A passkey made in code: what navigator.credentials would answer.
import crypto from 'node:crypto';
const b64u = (b) => Buffer.from(b).toString('base64url');
const sha = (b) => crypto.createHash('sha256').update(b).digest();
function cborHead(major, n) { return n < 24 ? Buffer.from([major << 5 | n]) : n < 256 ? Buffer.from([major << 5 | 24, n]) : Buffer.from([major << 5 | 25, n >> 8, n & 255]); }
function cbor(v) {
  if (typeof v === 'number') return v >= 0 ? cborHead(0, v) : cborHead(1, -1 - v);
  if (typeof v === 'string') return Buffer.concat([cborHead(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (Buffer.isBuffer(v)) return Buffer.concat([cborHead(2, v.length), v]);
  const e = [...v.entries()];
  return Buffer.concat([cborHead(5, e.length), ...e.flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}
export function softPasskey({ rpId, origin }) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const id = crypto.randomBytes(16); let count = 0; let userHandle = null;
  const authData = (flags, extra = Buffer.alloc(0)) => { const c = Buffer.alloc(4); c.writeUInt32BE(++count); return Buffer.concat([sha(rpId), Buffer.from([flags]), c, extra]); };
  const client = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    create(options) {
      userHandle = options.user.id;
      const key = cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]));
      const len = Buffer.alloc(2); len.writeUInt16BE(id.length);
      const data = authData(0x5d, Buffer.concat([Buffer.alloc(16), len, id, key]));
      return { id: b64u(id), rawId: b64u(id), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(client('webauthn.create', options.challenge)), attestationObject: b64u(cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', data]]))), transports: ['internal'] } };
    },
    get(options) {
      const data = authData(0x1d); const c = client('webauthn.get', options.challenge);
      return { id: b64u(id), rawId: b64u(id), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(c), authenticatorData: b64u(data), signature: b64u(crypto.sign('sha256', Buffer.concat([data, sha(c)]), privateKey)), userHandle } };
    },
  };
}
export function totp(secret, at = Date.now()) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const ch of secret.replace(/=+$/, '')) bits += A.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = crypto.createHmac('sha1', key).update(m).digest(); const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
