import { parseBody, s } from './inputSchema.js';

export const MAX_TRANSFER_BYTES = 150 * 1024 * 1024;
const apps = ['survey', 'walkthru', 'plot'];
const id = s.string({ pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i });
const bytes = s.integer({ min: 1 });
const schemas = {
  upload: {
    // No projectId: the file goes on its own, to the person who sends it (KAL-1001).
    projectId: { ...id, optional: true }, sourceApp: s.enum(apps), targetApp: s.enum(apps), bytes,
    title: s.string({ max: 200, optional: true }),
    kind: s.enum(['kvjob'], { optional: true }),
    metadata: s.record({ maxBytes: 24 * 1024, optional: true }),
  },
  commit: { transferId: id, bytes },
  download: { transferId: id },
  list: { projectId: id },
};

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};

const json = (status, body) => Response.json(body, { status, headers: cors });

export function createSuiteTransferHandler({ authenticate, r2, parseRequestBody = parseBody }) {
  return async (request) => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
    const bearer = request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!bearer) return json(401, { error: 'not_signed_in' });
    try {
      const caller = await authenticate(bearer);
      if (!caller) return json(401, { error: 'not_signed_in' });
      const raw = await request.json().catch(() => null);
      const op = raw?.op;
      if (typeof op !== 'string' || !Object.hasOwn(schemas, op)) return json(400, { error: 'invalid_operation' });
      const parsed = parseRequestBody(schemas[op], raw);
      if (!parsed.ok) return json(400, { error: 'invalid_request', detail: parsed.error });
      const body = parsed.value;
      if (body.bytes > MAX_TRANSFER_BYTES) return json(413, { error: 'too_big', max: MAX_TRANSFER_BYTES });

      if (op === 'list') {
        const transfers = await caller.rpc('suite_list_project_transfers', { p_project_id: body.projectId });
        return json(200, { transfers });
      }

      if (op === 'upload') {
        if (body.sourceApp === body.targetApp) return json(400, { error: 'same_app' });
        const row = await caller.rpc('suite_create_transfer', {
          p_project_id: body.projectId ?? null,
          p_source_app: body.sourceApp,
          p_target_app: body.targetApp,
          p_title: body.title || '',
          p_bytes: body.bytes,
          p_kind: body.kind || 'kvjob',
          p_metadata: body.metadata || {},
        });
        const uploadUrl = await r2.upload(row.r2_key, body.bytes);
        return json(200, { transferId: row.id, uploadUrl, key: row.r2_key, expiresAt: row.expires_at });
      }

      const row = await caller.rpc('suite_get_transfer', { p_transfer_id: body.transferId });
      if (!row?.id) return json(404, { error: 'no_transfer' });
      if (op === 'commit') {
        if (row.bytes !== body.bytes || !['pending', 'ready'].includes(row.status)) {
          return json(409, { error: 'upload_mismatch' });
        }
        const object = await r2.head(row.r2_key);
        if (!object.exists || object.size !== body.bytes) return json(409, { error: 'upload_mismatch' });
        await caller.commit(row.id, object.size);
        return json(200, { ok: true, transferId: row.id });
      }

      if (row.status !== 'ready') return json(409, { error: 'transfer_not_ready' });
      const seconds = Math.min(300, Math.floor((Date.parse(row.expires_at) - Date.now()) / 1000));
      if (seconds <= 0) return json(404, { error: 'no_transfer' });
      const downloadUrl = await r2.download(row.r2_key, seconds);
      return json(200, {
        transferId: row.id, projectId: row.project_id, sourceApp: row.source_app,
        targetApp: row.target_app, title: row.title, kind: row.kind, metadata: row.metadata,
        downloadUrl, bytes: row.bytes, status: row.status,
      });
    } catch (error) {
      if (error?.code === '42501' || error?.status === 403) return json(403, { error: 'not_allowed' });
      if (error?.status === 401) return json(401, { error: 'not_signed_in' });
      return json(503, { error: 'transfer_unavailable' });
    }
  };
}
