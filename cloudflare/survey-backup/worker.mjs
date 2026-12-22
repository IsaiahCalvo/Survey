// The only way into the private R2 bucket `suite-backups` for Survey's backup
// jobs on GitHub (KAL-980). The bucket is bound to this Worker, so no R2 key
// exists for anyone to hold, paste or leak. A job proves who it is with the
// short-lived identity token GitHub signs for each run (OpenID Connect).
//
// The bucket holds the whole database, so everything not named here is turned
// away: another repo, branch, workflow or event (pull requests included), a
// token made for another service, and any key outside survey/.
//
// It answers the few S3 calls supabase/functions/_shared/r2.js makes (GET,
// HEAD, PUT, DELETE and multipart), at /suite-backups/<key>, so the backup
// scripts run the same against it, R2 itself or MinIO.
const ISSUER = 'https://token.actions.githubusercontent.com';
export const AUDIENCE = 'survey-backup';
// GitHub never reuses these ids, unlike names. isaiahcalvo/survey:
const REPOSITORY_ID = '1103513632';
const OWNER_ID = '44847762';
const REF = 'refs/heads/main';
const EVENTS = new Set(['schedule', 'workflow_dispatch']);
// Which workflow files may call, and whether they may write.
const WORKFLOWS = {
  '.github/workflows/database-backup.yml': { write: true },
  '.github/workflows/storage-backup.yml': { write: true },
  '.github/workflows/backup-drill.yml': { write: false },
};
const PATH = '/suite-backups/';
const KEY_PREFIX = 'survey/';
const SKEW = 30;
const KEYS_FOR = 3600;

const decoder = new TextDecoder();
const unbase64url = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const readJson = (part) => JSON.parse(decoder.decode(unbase64url(part)));

let signingKeys = { at: 0, keys: [] };
async function signingKey(kid, now) {
  const find = () => signingKeys.keys.find((key) => key.kid === kid && key.kty === 'RSA');
  // A kid we don't hold may be a new one; ask again, but at most once a minute.
  const age = now - signingKeys.at;
  if (age > KEYS_FOR || (!find() && age > 60)) {
    const res = await fetch(`${ISSUER}/.well-known/jwks`);
    if (!res.ok) throw new Error('GitHub signing keys unavailable');
    signingKeys = { at: now, keys: (await res.json()).keys ?? [] };
  }
  return find();
}

/** What the caller may do ({ write }), or null when it may do nothing. */
export async function permission(authorization, now = Math.floor(Date.now() / 1000)) {
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(authorization ?? '')?.[1];
  if (!token) return null;
  const [head, body, signature] = token.split('.');
  let header;
  let claims;
  let signed;
  try {
    header = readJson(head);
    claims = readJson(body);
    signed = unbase64url(signature);
  } catch {
    return null;
  }
  // Cheap checks first, so junk never makes us ask GitHub for its keys.
  if (header?.alg !== 'RS256' || typeof header.kid !== 'string') return null;
  if (claims?.iss !== ISSUER || claims.aud !== AUDIENCE) return null;
  if (!(claims.exp > now - SKEW) || !(claims.nbf <= now + SKEW)) return null;
  if (claims.repository_id !== REPOSITORY_ID || claims.repository_owner_id !== OWNER_ID) return null;
  if (claims.ref !== REF || !EVENTS.has(claims.event_name)) return null;
  // "<owner>/<repo>/.github/workflows/<file>@refs/heads/main". workflow_ref is
  // the workflow that started the run, job_workflow_ref the file the job is in:
  // both must be ours, so nothing gets in by being called from elsewhere.
  if (claims.workflow_ref !== claims.job_workflow_ref) return null;
  const file = /^[^/]+\/[^/]+\/([^@]+)@refs\/heads\/main$/.exec(claims.workflow_ref ?? '')?.[1];
  if (!file || !Object.hasOwn(WORKFLOWS, file)) return null;

  const jwk = await signingKey(header.kid, now);
  if (!jwk) return null;
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, algorithm, false, ['verify']);
  const valid = await crypto.subtle.verify(algorithm, key, signed, new TextEncoder().encode(`${head}.${body}`));
  return valid ? WORKFLOWS[file] : null;
}

const plain = (status, text = '') => new Response(text || null, { status, headers: { 'cache-control': 'no-store' } });
const xml = (text) => new Response(text, { headers: { 'content-type': 'application/xml', 'cache-control': 'no-store' } });

function objectHeaders(object) {
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  for (const [name, value] of Object.entries(object.customMetadata ?? {})) headers.set(`x-amz-meta-${name}`, value);
  headers.set('etag', object.httpEtag);
  headers.set('content-length', String(object.size));
  headers.set('cache-control', 'no-store, no-transform');
  return headers;
}

function uploadOptions(request) {
  const customMetadata = {};
  for (const [name, value] of request.headers) {
    if (name.startsWith('x-amz-meta-')) customMetadata[name.slice(11)] = value;
  }
  return { httpMetadata: { contentType: request.headers.get('content-type') ?? 'application/octet-stream' }, customMetadata };
}

const unescapeXml = (text) => text.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

async function handle(request, bucket, url, key) {
  const uploadId = url.searchParams.get('uploadId');
  const partNumber = Number(url.searchParams.get('partNumber'));
  switch (request.method) {
    case 'HEAD': {
      const object = await bucket.head(key);
      return object ? new Response(null, { headers: objectHeaders(object) }) : plain(404);
    }
    case 'GET': {
      const object = await bucket.get(key);
      return object ? new Response(object.body, { headers: objectHeaders(object) }) : plain(404);
    }
    case 'PUT': {
      if (uploadId) {
        if (!Number.isInteger(partNumber) || partNumber < 1) return plain(400);
        const part = await bucket.resumeMultipartUpload(key, uploadId).uploadPart(partNumber, request.body);
        return new Response(null, { headers: { etag: part.etag } });
      }
      const object = await bucket.put(key, request.body ?? new Uint8Array(0), uploadOptions(request));
      return new Response(null, { headers: { etag: object.httpEtag } });
    }
    case 'POST': {
      if (url.searchParams.has('uploads')) {
        const upload = await bucket.createMultipartUpload(key, uploadOptions(request));
        return xml(`<InitiateMultipartUploadResult><UploadId>${upload.uploadId}</UploadId></InitiateMultipartUploadResult>`);
      }
      if (!uploadId) return plain(400);
      const parts = [...(await request.text()).matchAll(/<PartNumber>(\d+)<\/PartNumber><ETag>([^<]*)<\/ETag>/g)]
        .map((match) => ({ partNumber: Number(match[1]), etag: unescapeXml(match[2]) }));
      await bucket.resumeMultipartUpload(key, uploadId).complete(parts);
      return xml('<CompleteMultipartUploadResult/>');
    }
    case 'DELETE': {
      if (uploadId) await bucket.resumeMultipartUpload(key, uploadId).abort();
      else await bucket.delete(key);
      return plain(204);
    }
    default:
      return plain(405);
  }
}

export default {
  async fetch(request, env) {
    try {
      const allowed = await permission(request.headers.get('authorization'));
      if (!allowed) return plain(401);
      if (!allowed.write && request.method !== 'GET' && request.method !== 'HEAD') return plain(403);
      const url = new URL(request.url);
      const key = url.pathname.startsWith(PATH) ? decodeURIComponent(url.pathname.slice(PATH.length)) : '';
      if (!key.startsWith(KEY_PREFIX)) return plain(403);
      return await handle(request, env.BACKUPS, url, key);
    } catch (error) {
      console.error(error?.message);
      return plain(500);
    }
  },
};
