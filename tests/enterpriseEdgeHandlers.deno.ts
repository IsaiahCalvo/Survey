import assert from 'node:assert/strict';

type Handler = (req: Request) => Response | Promise<Response>;
const handlers: Handler[] = [];
const jobId = '10000000-0000-4000-8000-000000000001';
const sat = `sat_${'a'.repeat(64)}`;
const dbUrl = 'https://enterprise-unit.supabase.co';
const originalServe = Deno.serve;
const originalFetch = globalThis.fetch;

Deno.test('checkout, agent auth and Plot enforce their public request bounds', async (t) => {
  const settings = {
    SUPABASE_URL: dbUrl,
    SUPABASE_ANON_KEY: 'test-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    SURVEY_DEVICE_TOKEN_JWT_SECRET: 'test-signing-key',
    SUITE_ENTITLEMENT_KEY: 'test-suite-key',
    STRIPE_SECRET_KEY: 'sk_test_fake',
  };
  const previous = new Map(Object.keys(settings).map((key) => [key, Deno.env.get(key)]));
  try {
    for (const [key, value] of Object.entries(settings)) Deno.env.set(key, value);
    Deno.serve = ((fn: Handler) => handlers.push(fn)) as unknown as typeof Deno.serve;
    await import('../supabase/functions/suite-checkout/index.ts');
    await import('../supabase/functions/agent-auth/index.ts');
    await import('../supabase/functions/plot-job-file/index.ts');
    await import('../supabase/functions/suite-entitlement/index.ts');
    const [checkout, agentAuth, plot, entitlement] = handlers;
    const request = (body: object, token?: string) => new Request(dbUrl, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: JSON.stringify(body),
    });

    await t.step('public checkout uses customer_email, stable hourly key, and rate limits early', async () => {
      const sessions: { key: string | null; email: string | null }[] = [];
      let throttled = false;
      globalThis.fetch = async (input, init) => {
        const req = new Request(input, init);
        const path = new URL(req.url).pathname;
        if (path.includes('consume_edge_rate_limit')) return Response.json(throttled ? 22 : 0);
        if (path.endsWith('/suite_entitlements')) return Response.json([]);
        if (path === '/v1/customers' && req.method === 'GET') return Response.json({ data: [], has_more: false });
        if (path === '/v1/prices') return Response.json({ data: [{ id: 'price_test' }] });
        if (path === '/v1/checkout/sessions') {
          sessions.push({ key: req.headers.get('Idempotency-Key'), email: new URLSearchParams(await req.text()).get('customer_email') });
          return Response.json({ url: 'https://checkout.stripe.test/session' });
        }
        throw new Error(`Unexpected request ${req.method} ${path}`);
      };
      const body = { plan: 'survey', cycle: 'monthly', email: 'Test@Example.com' };
      assert.equal((await checkout(request(body))).status, 200);
      assert.equal((await checkout(request(body))).status, 200);
      assert.deepEqual(sessions[0], sessions[1]);
      assert.match(sessions[0].key!, /^suite-checkout:[a-f0-9]{64}$/);
      assert.equal(sessions[0].email, 'test@example.com');
      throttled = true;
      const response = await checkout(request(body));
      assert.equal(response.status, 429);
      assert.equal(response.headers.get('Retry-After'), '22');
      assert.equal(sessions.length, 2);
    });

    await t.step('agent auth hashes missing IP and returns a retry delay', async () => {
      const { sha256Hex } = await import('../supabase/functions/_shared/requestRateLimit.js');
      let ipHash;
      let requestedApps;
      let retry = 0;
      let pendingCap = false;
      globalThis.fetch = async (input, init) => {
        const req = new Request(input, init);
        if (req.url.includes('consume_edge_rate_limit')) return Response.json(retry);
        if (req.method === 'DELETE') return new Response(null, { status: 204 });
        const body = await req.json();
        ipHash = body.client_ip_hash;
        requestedApps = body.requested_apps;
        if (pendingCap) return Response.json({ message: 'agent_link_ip_limit' }, { status: 400 });
        return new Response(null, { status: 201 });
      };
      assert.equal((await agentAuth(request({ action: 'start', agent_name: 'Test' }))).status, 200);
      assert.deepEqual(requestedApps, ['survey']);
      const start = { action: 'start', agent_name: 'Test' };
      assert.equal((await agentAuth(request({ ...start, apps: ['survey', 'walkthru'] }))).status, 200);
      assert.deepEqual(requestedApps, ['survey', 'walkthru']);
      for (const apps of [[], ['survey', 'survey'], ['other']]) {
        assert.equal((await agentAuth(request({ ...start, apps }))).status, 400);
      }
      assert.equal(ipHash, await sha256Hex('agent-start:unknown-ip'));
      pendingCap = true;
      const cap = await agentAuth(request({ action: 'start', agent_name: 'Test' }));
      assert.equal(cap.status, 429);
      assert.equal(cap.headers.get('Retry-After'), '60');
      assert.deepEqual(await cap.json(), { error: 'slow_down' });
      retry = 7;
      const response = await agentAuth(request({ action: 'start', agent_name: 'Test' }));
      assert.equal(response.status, 429);
      assert.equal(response.headers.get('Retry-After'), '7');
    });

    await t.step('Plot keeps the exchanged JWT server-side and checks write scope', async () => {
      let scopes = ['read'];
      let allowedApps = ['survey'];
      const auth: (string | null)[] = [];
      globalThis.fetch = async (input, init) => {
        const req = new Request(input, init);
        const path = new URL(req.url).pathname;
        if (path.endsWith('/agent_links')) {
          if (req.method === 'PATCH') return new Response(null, { status: 204 });
          return Response.json({ id: jobId, user_id: jobId, scopes, allowed_apps: allowedApps, token_expires_at: new Date(Date.now() + 60000).toISOString() });
        }
        if (path.includes('/auth/v1/admin/users/')) return Response.json({ id: jobId, email: 'tester@example.com' });
        if (path.endsWith('/rpc/plot_job_role')) {
          auth.push(req.headers.get('Authorization'));
          return Response.json('editor');
        }
        throw new Error(`Unexpected request ${path}`);
      };
      const wrongApp = await plot(request({ op: 'download', jobId }, sat));
      assert.equal(wrongApp.status, 403);
      assert.equal((await wrongApp.json()).error, 'invalid_audience');
      allowedApps = ['plot'];
      const denied = await plot(request({ op: 'upload', jobId }, sat));
      assert.equal(denied.status, 403);
      assert.match(denied.headers.get('WWW-Authenticate')!, /insufficient_scope/);
      assert.equal(auth.length, 0);
      const download = await plot(request({ op: 'download', jobId }, sat));
      assert.equal(download.status, 200);
      assert.match(auth[0]!, /^Bearer eyJ/);
      assert.ok(!(await download.text()).includes('eyJ'));
      scopes = ['read', 'write'];
      assert.equal((await plot(request({ op: 'upload', jobId }, sat))).status, 200);
      assert.match(auth[1]!, /^Bearer eyJ/);

      const exchange = (key?: string) => entitlement(new Request(dbUrl + '/functions/v1/suite-entitlement/exchange', {
        method: 'POST',
        headers: key ? { 'x-kalvoe-suite-key': key } : {},
        body: JSON.stringify({ token: sat, app: 'walkthru' }),
      }));
      assert.equal((await exchange()).status, 401);
      assert.equal((await exchange('wrong')).status, 401);
      const wrongAudience = await exchange(settings.SUITE_ENTITLEMENT_KEY);
      assert.equal(wrongAudience.status, 403);
      assert.equal((await wrongAudience.json()).error, 'invalid_audience');
      allowedApps = ['plot', 'walkthru'];
      const exchanged = await exchange(settings.SUITE_ENTITLEMENT_KEY);
      assert.equal(exchanged.status, 200);
      assert.equal(exchanged.headers.get('Cache-Control'), 'no-store');
      const result = await exchanged.json();
      assert.equal(result.userId, jobId);
      assert.equal(result.access, 'write');
      assert.deepEqual(result.allowedApps, allowedApps);
      const { Buffer } = await import('node:buffer');
      const claims = JSON.parse(Buffer.from(result.jwt.split('.')[1], 'base64url').toString());
      assert.equal(claims.app_audience, 'walkthru');
      assert.equal(claims.role, 'authenticated');
      assert.equal(claims.sub, jobId);
      assert.equal(result.expiresIn, claims.exp - claims.iat);
      assert.ok(result.expiresIn > 0 && result.expiresIn <= 120);

      assert.equal((await plot(request({ op: 'download', jobId }, 'existing-user-jwt'))).status, 200);
      assert.equal(auth[2], 'Bearer existing-user-jwt');
    });
  } finally {
    Deno.serve = originalServe;
    globalThis.fetch = originalFetch;
    for (const [key, value] of previous) {
      if (value == null) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
