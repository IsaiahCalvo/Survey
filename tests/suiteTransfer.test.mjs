import assert from 'node:assert/strict';
import test from 'node:test';
import { downloadSuiteTransfer, uploadSuiteTransfer } from '../src/suite/suiteTransfer.js';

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
