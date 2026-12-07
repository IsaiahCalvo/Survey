import { createClient } from 'npm:@supabase/supabase-js@2.110.8';
import { createSuiteTransferHandler } from '../_shared/suiteTransfer.js';
import { headObject, presignGet, presignPut, r2ConfigFromEnv } from '../_shared/r2.js';

const env = (key: string) => Deno.env.get(key);
const url = env('SUPABASE_URL') || '';
const anonKey = env('SUPABASE_ANON_KEY') || '';
const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY') || '';
const auth = { persistSession: false, autoRefreshToken: false };
const config = r2ConfigFromEnv((name: string) =>
  env(`SUITE_TRANSFER_${name}`) || (name === 'R2_BUCKET' ? 'suite-transfers' : env(name)),
);

function storage() {
  if (!config) throw new Error('Transfer storage is unavailable');
  return config;
}

Deno.serve(createSuiteTransferHandler({
  async authenticate(token: string) {
    const caller = createClient(url, anonKey, {
      auth, global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user }, error } = await caller.auth.getUser(token);
    if (error || !user || user.is_anonymous) return null;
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
    upload: (key: string, bytes: number) => presignPut(storage(), key, {
      expiresIn: 600, reservedBytes: bytes, contentType: 'application/zip',
    }),
    head: (key: string) => headObject(storage(), key),
    download: (key: string, expiresIn: number) => presignGet(storage(), key, { expiresIn }),
  },
}));
