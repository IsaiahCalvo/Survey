import assert from 'node:assert/strict';
import test from 'node:test';
import { downloadSuiteTransfer, readSuiteTransferLink, suiteTransferUrl, uploadSuiteTransfer } from '../src/suite/suiteTransfer.js';

const projectId = '08cc8915-e786-40c5-b537-27cba03e3893';
const transferId = '85f41fc9-10e9-40bf-a106-fd082d6ba697';
const supabaseUrl = 'https://configured.supabase.co';
const blob = new Blob(['job']);

function transferClient(url) {
  const operations = [];
  const client = {
    supabaseUrl,
    functions: {
      async invoke(_name, { body }) {
        operations.push(body.op);
        return {
          data: {
            transferId, projectId, targetApp: 'survey', kind: 'kvjob', bytes: blob.size,
            uploadUrl: url, downloadUrl: url,
          },
        };
      },
    },
  };
  return { client, operations };
}

test('uploads and downloads use approved signed URLs without following redirects', async () => {
  for (const host of ['account.r2.cloudflarestorage.com', 'configured.supabase.co', 'storage.kalvoe.com']) {
    const url = `https://${host}/job?signature=abc%2Bdef`;
    const { client, operations } = transferClient(url);
    const fetchImpl = async (actual, options) => {
      assert.equal(actual, url);
      assert.equal(options.redirect, 'error');
      if (options.method === 'PUT') assert.equal(options.body, blob);
      return new Response(blob);
    };
    await uploadSuiteTransfer({ client, projectId, targetApp: 'plot', blob, fetchImpl });
    const { bytes } = await downloadSuiteTransfer({ client, projectId, transferId, fetchImpl });
    assert.equal(bytes.byteLength, blob.size);
    assert.deepEqual(operations, ['upload', 'commit', 'download']);
  }
});

test('both directions reject untrusted URLs before fetch', async () => {
  for (const url of [
    '/relative', 'https://storage.kalvoe.com.example/job', 'https://unconfigured.supabase.co/job',
    'https://user@storage.kalvoe.com/job', 'http://storage.kalvoe.com/job',
  ]) {
    const { client } = transferClient(url);
    const fetchImpl = () => assert.fail('An untrusted URL reached fetch');
    await assert.rejects(uploadSuiteTransfer({ client, projectId, targetApp: 'plot', blob, fetchImpl }), /untrusted storage URL/);
    await assert.rejects(downloadSuiteTransfer({ client, projectId, transferId, fetchImpl }), /untrusted storage URL/);
  }
});

test('loopback HTTP is only allowed in test or dev mode', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'));
  for (const host of ['localhost', '127.0.0.1']) {
    const { client } = transferClient(`http://${host}:54321/job`);
    const download = () => downloadSuiteTransfer({
      client, projectId, transferId, fetchImpl: async () => new Response(blob),
    });
    const prior = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      await assert.rejects(download(), /untrusted storage URL/);
      process.env.NODE_ENV = 'test';
      await download();
    } finally {
      if (prior === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prior;
    }
  }
});

test('a transfer opens the same channel of the other app (#2190)', () => {
  const open = (app, channel) => new URL(suiteTransferUrl(app, projectId, transferId, channel));
  assert.equal(open('walkthru', 'nightly').origin + open('walkthru', 'nightly').pathname, 'https://walkthru-nightly.kalvoe.com/import');
  assert.equal(open('walkthru', 'stable').origin, 'https://walkthru.kalvoe.com');
  assert.equal(open('plot', 'nightly').searchParams.get('nightly'), '1');
  assert.equal(open('plot', 'stable').searchParams.get('nightly'), '0');
  for (const app of ['walkthru', 'plot']) {
    assert.equal(open(app, 'nightly').searchParams.get('project'), projectId);
    assert.equal(open(app, 'nightly').searchParams.get('transfer'), transferId);
  }
});

test('a file sent on its own has no project in its link, its upload or its download (KAL-1001)', async () => {
  const bodies = [];
  const url = 'https://storage.kalvoe.com/job';
  const client = { supabaseUrl, functions: { async invoke(_name, { body }) {
    bodies.push(body);
    return { data: { transferId, projectId: null, targetApp: 'survey', kind: 'kvjob', bytes: blob.size, uploadUrl: url, downloadUrl: url } };
  } } };
  const fetchImpl = async () => new Response(blob);
  const link = await uploadSuiteTransfer({ client, projectId: null, targetApp: 'plot', blob, channel: 'stable', fetchImpl });
  assert.equal('projectId' in bodies[0], false);
  assert.equal(new URL(link).searchParams.has('project'), false);
  assert.deepEqual(readSuiteTransferLink(link), { projectId: null, transferId });
  assert.equal(readSuiteTransferLink(`https://survey.kalvoe.com/?project=bad&transfer=${transferId}`), null);
  await downloadSuiteTransfer({ client, projectId: null, transferId, fetchImpl });
  await assert.rejects(downloadSuiteTransfer({ client, projectId, transferId, fetchImpl }), /different project or app/);
});

// A send with the service down or no internet said "The project transfer could
// not be completed." and nothing about whose side it is on or what to do.
test('a transfer with no words of its own keeps its cause, so the window can say why', async () => {
  const { failureWords } = await import('../src/utils/failureWords.js');
  const { isNetworkFailure } = await import('../src/services/pdfOfflineCache.js').catch(() => ({}));
  const send = async (error) => {
    const client = { supabaseUrl: 'https://a.supabase.co', functions: { invoke: async () => ({ data: null, error }) } };
    return uploadSuiteTransfer({ client, projectId: null, targetApp: 'plot', title: 'A', blob: new Blob(['x']) }).catch((err) => err);
  };
  const down = await send(Object.assign(new Error('Edge Function returned a non-2xx status code'), { context: new Response('no', { status: 503 }) }));
  assert.equal(failureWords('Could not send the project to Plot', down), 'Could not send the project to Plot. The problem is on our side, not yours. Try again in a minute.');
  const offline = await send(Object.assign(new Error('Failed to send a request to the Edge Function'), { context: new TypeError('Failed to fetch') }));
  assert.match(failureWords('Could not send the project to Plot', offline, { isOnline: true }), /can’t reach the server/);
  if (isNetworkFailure) assert.equal(isNetworkFailure(offline, { navigatorRef: { onLine: true } }), true);
  const refused = await send(Object.assign(new Error('x'), { context: new Response(JSON.stringify({ error: 'not_allowed' }), { status: 403 }) }));
  assert.equal(refused.message, 'Your project role does not allow this transfer.');
});

test('a drawing out of a Survey job file keeps its own file name', async () => {
  const { pdfName } = await import('../src/suite/walkthruHandoffRun.js');
  assert.equal(pdfName('Sample School', { name: 'B01 First Floor Plan.pdf' }, 1), 'B01 First Floor Plan.pdf');
  assert.equal(pdfName('Sample School', { name: 'B01 First Floor Plan.pdf' }, 3), 'B01 First Floor Plan.pdf');
  assert.equal(pdfName('Sample School', { name: 'Level 1' }, 3), 'Sample School - Level 1.pdf');
  assert.equal(pdfName('Sample School', { name: 'Level 1' }, 1), 'Sample School.pdf');
});
