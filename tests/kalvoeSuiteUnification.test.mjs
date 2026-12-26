import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { resolveSurveyDeepLink } from '../mobile-expo/src/nativeShellProtocol.js';
import { createKalvoeSharedAuthStorage, KALVOE_AUTH_KEY, LEGACY_AUTH_KEY } from '../src/utils/kalvoeSharedAuthStorage.js';
import { createLinkedIdentityActions } from '../src/utils/linkedIdentities.js';
import { clearSuiteTransferLink, downloadSuiteTransfer, readSuiteTransferLink, uploadSuiteTransfer } from '../src/suite/suiteTransfer.js';
import { exportSurveyJob } from '../src/suite/surveyJobExport.js';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { openJobFile, jobToWalk } from '../supabase/functions/_shared/suite/jobPackage.js';
import { createSuiteTransferHandler, MAX_TRANSFER_BYTES } from '../supabase/functions/_shared/suiteTransfer.js';

const projectId = '11111111-1111-1111-1111-111111111111';
const transferId = '22222222-2222-2222-2222-222222222222';

function fakeBrowser(hostname, local = new Map(), cookies = new Map()) {
  const writes = [];
  return {
    location: { hostname },
    localStorage: { getItem: (key) => local.get(key) ?? null, setItem: (key, value) => local.set(key, value), removeItem: (key) => local.delete(key) },
    document: {
      get cookie() { return [...cookies].map(([key, value]) => `${key}=${value}`).join('; '); },
      set cookie(line) {
        writes.push(line);
        const [pair] = line.split('; ');
        const ix = pair.indexOf('=');
        const name = pair.slice(0, ix);
        if (line.includes('Max-Age=0')) cookies.delete(name);
        else cookies.set(name, pair.slice(ix + 1));
      },
    },
    writes,
  };
}

test('shared storage migrates, chunks encoded text and clears stale chunks and the legacy session on sign-out', () => {
  const cookies = new Map();
  const legacy = JSON.stringify({ name: '💡, café%', token: 'x'.repeat(8500) });
  const local = new Map([[LEGACY_AUTH_KEY, legacy]]);
  const survey = fakeBrowser('survey.kalvoe.com', local, cookies);
  const storage = createKalvoeSharedAuthStorage(survey);
  assert.equal(storage.getItem(KALVOE_AUTH_KEY), legacy);
  assert.equal(local.has(LEGACY_AUTH_KEY), false);
  assert.deepEqual([...cookies.keys()], ['kv_sb_auth.0', 'kv_sb_auth.1', 'kv_sb_auth.2']);
  assert.ok([...cookies.values()].every((chunk) => chunk.length <= 3000));
  for (const line of survey.writes) {
    for (const part of ['Max-Age=34560000', 'Domain=.kalvoe.com', 'Path=/', 'SameSite=Lax', 'Secure']) {
      assert.ok(line.includes(part));
    }
  }
  const other = createKalvoeSharedAuthStorage(fakeBrowser('plot.kalvoe.com', new Map(), cookies));
  assert.equal(other.getItem(KALVOE_AUTH_KEY), legacy);
  other.setItem(KALVOE_AUTH_KEY, '{}');
  assert.deepEqual([...cookies.keys()], ['kv_sb_auth.0']);
  local.set(LEGACY_AUTH_KEY, legacy);
  cookies.set('kv_sb_auth.15', 'old');
  storage.removeItem(KALVOE_AUTH_KEY);
  assert.equal(other.getItem(KALVOE_AUTH_KEY), null);
  assert.equal(local.has(LEGACY_AUTH_KEY), false);
  assert.equal(survey.writes.filter((line) => line.includes('Max-Age=0')).slice(-17).length, 17);
});

test('local hosts and lookalike domains migrate locally and keep OAuth verifier keys local', () => {
  for (const hostname of ['localhost', 'survey.pages.dev', '', 'notkalvoe.com', 'kalvoe.com.evil.example']) {
    const local = new Map([[LEGACY_AUTH_KEY, 'session']]);
    const browser = fakeBrowser(hostname, local);
    const storage = createKalvoeSharedAuthStorage(browser);
    assert.equal(storage.getItem(KALVOE_AUTH_KEY), 'session');
    assert.equal(local.get(KALVOE_AUTH_KEY), 'session');
    storage.removeItem(KALVOE_AUTH_KEY);
    assert.equal(local.size, 0);
    assert.equal(browser.writes.length, 0);
  }
  const browser = fakeBrowser('kalvoe.com');
  const storage = createKalvoeSharedAuthStorage(browser);
  storage.setItem('kv_sb_auth-code-verifier', 'abc');
  assert.equal(storage.getItem('kv_sb_auth-code-verifier'), 'abc');
  assert.equal(browser.writes.length, 0);
});

test('connected sign-in links both providers and refuses to unlink the last identity', async () => {
  const google = { identity_id: '1', provider: 'google', identity_data: { email: 'one@example.com' } };
  const azure = { identity_id: '2', provider: 'azure', identity_data: { email: 'two@example.com' } };
  let identities = [google];
  const calls = [];
  const actions = createLinkedIdentityActions({
    getUserIdentities: async () => ({ data: { identities } }),
    linkIdentity: async (opts) => { calls.push(opts); return { data: {} }; },
    unlinkIdentity: async (identity) => { identities = identities.filter((item) => item !== identity); return {}; },
  }, () => 'https://survey.kalvoe.com/');
  await assert.rejects(actions.unlinkIdentityAccount(google), /Link another sign-in method/);
  await assert.rejects(actions.unlinkIdentityAccount(azure), /no longer linked/);
  await actions.linkMicrosoftAccount();
  await actions.linkGoogleAccount();
  assert.deepEqual(calls.map((call) => call.provider), ['azure', 'google']);
  assert.equal(calls[0].options.scopes, 'email');
  assert.equal(calls[0].options.redirectTo, 'https://survey.kalvoe.com/');
  assert.equal(calls[1].options.queryParams.prompt, 'select_account');
  identities = [google, azure];
  assert.deepEqual(await actions.getLinkedIdentities(), [google, azure]);
  assert.deepEqual(await actions.unlinkIdentityAccount(google), [azure]);
});

test('canonical URLs move to Kal Voe while mobile still accepts old app links', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  assert.match(read('public/robots.txt'), /https:\/\/survey\.kalvoe\.com\/sitemap\.xml/);
  assert.match(read('public/sitemap.xml'), /<loc>https:\/\/survey\.kalvoe\.com/);
  assert.match(read('public/auth.md'), /https:\/\/survey\.kalvoe\.com\/mcp/);
  assert.match(read('public/kal-voe/buy/index.html'), /rel="canonical" href="https:\/\/kalvoe\.com/);
  assert.match(read('mobile-expo/App.tsx'), /https:\/\/survey\.kalvoe\.com\/mobile/);
  assert.ok(resolveSurveyDeepLink('https://surveytool.app/mobile'));
  assert.ok(resolveSurveyDeepLink('https://survey.kalvoe.com/mobile'));
  assert.equal(resolveSurveyDeepLink('https://survey.kalvoe.com.example.com/mobile'), null);
});

test('edge transfer checks sign-in, project access, the upload cap, object size and readiness', async () => {
  const calls = [];
  const row = {
    id: transferId, project_id: projectId, source_app: 'plot', target_app: 'survey', status: 'pending',
    r2_key: `suite-transfers/${projectId}/${transferId}.kvjob`, bytes: 12, title: 'Drawing', kind: 'kvjob',
    metadata: { mode: 'import' }, expires_at: new Date(Date.now() + 600_000).toISOString(),
  };
  let size = 11;
  const handler = createSuiteTransferHandler({
    authenticate: async (token) => token === 'invalid' ? null : ({
      async rpc(name, args) {
        calls.push([name, args]);
        if (name === 'suite_list_project_transfers' && token !== 'member') throw { code: '42501' };
        if (name === 'suite_create_transfer' && token !== 'editor') throw { code: '42501' };
        if (name === 'suite_get_transfer' && token === 'external') return null;
        return name === 'suite_list_project_transfers' ? [row] : row;
      },
      async commit(id, bytes) {
        assert.equal(id, transferId);
        assert.equal(bytes, row.bytes);
        if (token !== 'editor') throw { code: '42501' };
        row.status = 'ready';
      },
    }),
    r2: {
      upload: async (key, bytes) => { assert.equal(key, row.r2_key); assert.equal(bytes, 12); return 'https://storage.example/upload'; },
      head: async () => ({ exists: true, size }),
      download: async (_key, ttl) => { assert.ok(ttl <= 300); return 'https://storage.example/download'; },
    },
  });
  const post = (body, token) => handler(new Request('https://edge.example', {
    method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body),
  }));
  const upload = { op: 'upload', projectId, bytes: 12, sourceApp: 'plot', targetApp: 'survey' };
  const commit = { op: 'commit', transferId, bytes: 12 };
  const download = { op: 'download', transferId };
  const list = { op: 'list', projectId };
  const preflight = await handler(new Request('https://edge.example', { method: 'OPTIONS' }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal((await post(upload)).status, 401);
  assert.equal((await post(upload, 'invalid')).status, 401);
  assert.equal((await post({ ...upload, bytes: MAX_TRANSFER_BYTES + 1 }, 'editor')).status, 413);
  assert.equal((await post({ ...upload, projectId: 'bad' }, 'editor')).status, 400);
  assert.equal(calls.length, 0);
  assert.equal((await post(upload, 'member')).status, 403);
  assert.equal((await post(download, 'external')).status, 404);
  assert.equal((await post(download, 'member')).status, 409);
  assert.equal((await post(commit, 'editor')).status, 409);
  assert.equal((await (await post(upload, 'editor')).json()).uploadUrl, 'https://storage.example/upload');
  size = row.bytes;
  assert.equal((await post(commit, 'member')).status, 403);
  assert.deepEqual(await (await post(commit, 'editor')).json(), { ok: true, transferId });
  assert.equal((await (await post(download, 'member')).json()).downloadUrl, 'https://storage.example/download');
  assert.equal((await (await post(list, 'member')).json()).transfers.length, 1);
  assert.equal((await post(list, 'external')).status, 403);
});

test('direct sender commits with the ZIP byte count before opening each target', async () => {
  for (const [targetApp, hostPath] of [['plot', 'plot.kalvoe.com/?nightly=0&'], ['walkthru', 'walkthru.kalvoe.com/import?']]) {
    const ops = [];
    const blob = new Blob(['job']);
    const url = await uploadSuiteTransfer({
      projectId, targetApp, blob,
      client: { functions: { async invoke(name, { body }) {
        assert.equal(name, 'suite-transfer');
        ops.push(body.op);
        assert.equal(body.bytes, blob.size);
        return { data: { transferId, uploadUrl: 'https://acct.r2.cloudflarestorage.com/upload' } };
      } } },
      fetchImpl: async (url, request) => {
        assert.equal(url, 'https://acct.r2.cloudflarestorage.com/upload');
        assert.equal(request.headers['Content-Type'], 'application/zip');
        assert.equal(request.body, blob);
        ops.push(request.method);
        return new Response(null, { status: 200 });
      },
    });
    assert.equal(url, `https://${hostPath}project=${projectId}&transfer=${transferId}`);
    assert.deepEqual(ops, ['upload', 'PUT', 'commit']);
  }
});

test('direct receiver checks transfer ID, project, target and bytes, and removes only its own URL parameters', async () => {
  const location = { href: `https://survey.kalvoe.com/?project=${projectId}&transfer=${transferId}&mobileNav=tabs#view` };
  const link = readSuiteTransferLink(location.href);
  assert.deepEqual(link, { projectId, transferId });
  const data = { transferId, projectId, targetApp: 'survey', kind: 'kvjob', downloadUrl: 'https://acct.r2.cloudflarestorage.com/file', bytes: 3 };
  const clientFor = (data) => ({ functions: { invoke: async (_name, { body }) => {
    assert.deepEqual(body, { op: 'download', transferId });
    return { data };
  } } });
  for (const sourceApp of ['plot', 'walkthru']) {
    const result = await downloadSuiteTransfer({
      ...link,
      client: clientFor({ ...data, sourceApp }),
      fetchImpl: async () => new Response('job'),
    });
    assert.equal(new TextDecoder().decode(result.bytes), 'job');
    assert.equal(result.transfer.sourceApp, sourceApp);
  }
  await assert.rejects(downloadSuiteTransfer({
    ...link,
    client: clientFor(data),
    fetchImpl: async () => new Response('short'),
  }), /incomplete/);
  const invalidDestinations = [
    { transferId: undefined }, { transferId: projectId }, { projectId: transferId }, { targetApp: 'plot' },
  ];
  for (const wrongDestination of invalidDestinations) {
    await assert.rejects(downloadSuiteTransfer({
      ...link,
      client: clientFor({ ...data, ...wrongDestination }),
      fetchImpl: () => assert.fail('A mismatched transfer reached fetch'),
    }), /different project or app/);
  }
  const history = { state: { tab: 1 }, replaceState: (...params) => {
    assert.deepEqual(params, [{ tab: 1 }, '', '/?mobileNav=tabs#view']);
  } };
  clearSuiteTransferLink({ location, history }, link);
});

test('a Survey PDF, marker and markup travel in the same package', async () => {
  const blob = await exportSurveyJob({
    project: { id: projectId, name: 'Survey project' },
    documents: [{ id: projectId, name: 'Plan.pdf' }],
    pageSizes: async () => (index) => index === 1 ? { width: 100, height: 200 } : null,
    categoryOf: () => ({ categoryName: 'Camera' }),
    readDocument: async () => ({
      pdf: new Blob(['test PDF bytes']),
      markers: {
        a: { id: 'a', name: 'C1', pageNumber: 1, bounds: { x: 20, y: 40, width: 10, height: 10 }, note: { text: 'Inspect' } },
        b: { id: 'b', deleted: true, pageNumber: 1, bounds: { x: 20, y: 40, width: 10, height: 10 } },
      },
      annotationsByPage: { 1: [{ type: 'rect', id: 'redline', left: 10, top: 20, width: 20, height: 10, stroke: '#ff0000' }] },
    }),
  });
  const { manifest, zip } = await openJobFile(await blob.arrayBuffer());
  assert.equal(manifest.sourceApp, 'survey');
  assert.equal(await zip.file(manifest.pages[0].file).async('string'), 'test PDF bytes');
  assert.equal(manifest.items.length, 1);
  assert.deepEqual(manifest.items[0].position, { x: 0.25, y: 0.225 });
  assert.equal(manifest.items[0].notes, 'Inspect');
  assert.equal(manifest.annotations[0].kind, 'markup');
  const walk = jobToWalk(manifest);
  // With no Template here the device comes in and waits under its Category's name.
  const { markers } = buildWalkMarkers({ nodes: walk.floors[0].nodes, nodeTypes: walk.nodeTypes, keepWaiting: true, newId: () => 'm1', pageSize: () => null });
  assert.equal(markers.m1.suiteCategory.name, 'Camera');
  assert.equal(markers.m1.moduleId, 'suite-transfer');
});
