import { createClient } from 'npm:@supabase/supabase-js@2.110.8';
import { createSuiteTransferHandler } from '../_shared/suiteTransfer.js';
import { parseBody, s } from '../_shared/inputSchema.js';
import { headObject, presignGet, presignPut, putBucketCors, r2ConfigFromEnv } from '../_shared/r2.js';
import { needsSecondStep } from '../_shared/secondStep.js';

const env = (key: string) => Deno.env.get(key);
const url = env('SUPABASE_URL') || '';
const anonKey = env('SUPABASE_ANON_KEY') || '';
const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY') || '';
const auth = { persistSession: false, autoRefreshToken: false };
const config = r2ConfigFromEnv((name: string) =>
  env(`SUITE_TRANSFER_${name}`) || env(name),
);

const operation = s.string();
let corsReady: Promise<void> | undefined;

function storage() {
  if (!config) throw new Error('Transfer storage is unavailable');
  return config;
}

Deno.serve(createSuiteTransferHandler({
  parseRequestBody: (schema: Parameters<typeof parseBody>[0], body: unknown) =>
    parseBody({ op: operation, ...schema }, body),
  async authenticate(token: string) {
    const caller = createClient(url, anonKey, {
      auth, global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user }, error } = await caller.auth.getUser(token);
    if (error || !user || user.is_anonymous || needsSecondStep(token, user)) return null;
    return {
      async rpc(name: string, args: Record<string, unknown>) {
        const { data, error } = await caller.rpc(name, args);
        if (error) throw error;
        return data;
      },
      async commit(id: string, bytes: number) {
        const admin = createClient(url, serviceKey, { auth });
        const { error } = await admin.rpc('suite_commit_verified_transfer', {
          p_transfer_id: id, p_bytes: bytes, p_actor: user.id,
        });
        if (error) throw error;
      },
    };
  },
  r2: {
    async upload(key: string, bytes: number) {
      const bucket = storage();
      corsReady ??= putBucketCors(bucket, {
        methods: ['GET', 'HEAD', 'PUT'],
        headers: ['range', 'content-type'],
      }).catch((error) => {
        corsReady = undefined;
        throw error;
      });
      await corsReady;
      return presignPut(bucket, key, {
        expiresIn: 600, reservedBytes: bytes, contentType: 'application/zip',
      });
    },
    head: (key: string) => headObject(storage(), key),
    download: (key: string, expiresIn: number) => presignGet(storage(), key, { expiresIn }),
  },
}));
