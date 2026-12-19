// Where the app calls edge functions. Normally `${VITE_SUPABASE_URL}/functions/v1`,
// which supabase-js works out itself. A local test stack started with
// E2E_EDGE_RUNTIME=off has nothing behind that path: the functions run on their
// own port (scripts/e2e-serve-functions.ts), so every call (Download my data,
// Delete account, checkout...) hung until the browser gave up (#2469, #2471).
// VITE_SUPABASE_FUNCTIONS_URL points the app there. Production builds never
// set it. Only an http(s) URL counts; anything else is ignored.
export function functionsUrlOverride(env = {}) {
  const raw = String(env.VITE_SUPABASE_FUNCTIONS_URL || '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return url.href.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

// supabase-js builds `client.functions` from `client.functionsUrl` on every
// read, so replacing that URL moves every functions.invoke call.
export function applyFunctionsUrlOverride(client, env = {}) {
  const override = functionsUrlOverride(env);
  if (client && override) client.functionsUrl = new URL(override);
  return client;
}
