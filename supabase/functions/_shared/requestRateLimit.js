const encoder = new TextEncoder();

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function callerIp(req) {
  return req.headers.get('cf-connecting-ip')?.trim()
    || req.headers.get('x-real-ip')?.trim()
    || req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
    || 'unknown-ip';
}

export async function edgeRateLimit(db, namespace, value, limit) {
  const key = await sha256Hex(JSON.stringify([namespace, value]));
  const { data, error } = await db.rpc('consume_edge_rate_limit', { p_key: key, p_limit: limit });
  if (error || !Number.isInteger(data)) throw new Error('Rate limit unavailable');
  return data;
}

export function rateLimitResponse(cors, retryAfter, error = 'rate_limited') {
  return new Response(JSON.stringify({ error }), {
    status: 429,
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      'Retry-After': String(retryAfter), 'Access-Control-Expose-Headers': 'Retry-After' },
  });
}
