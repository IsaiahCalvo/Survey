// KAL-977: with no connection, or with Survey's own sign-in ended, the drive
// dialogs said "Could not reach the sheet sync", "Failed to fetch" or
// "unauthorized". The real client modules, with only their browser parts faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function load(client) {
  const read = (name) => readFile(new URL(`../src/services/${name}.js`, import.meta.url), 'utf8');
  const bare = (source) => source.replace(/^import .*$/gm, '').replace(/^export \{.*$/gm, '');
  globalThis.__driveWordsClient = client;
  const source = `const supabase = globalThis.__driveWordsClient; const isFeatureOn = () => false;\n${bare(await read('sheetSyncClient'))}\n${bare(await read('driveFilesClient'))}`;
  const dir = await mkdtemp(path.join(tmpdir(), 'drive-words-'));
  const file = path.join(dir, 'client.mjs');
  await writeFile(file, source);
  try { return await import(pathToFileURL(file).href); } finally { await rm(dir, { recursive: true, force: true }); }
}
const client = (error) => ({ functions: { invoke: async () => ({ data: null, error }) } });

test('offline, the drive is named, and the answer has no code (so it may be tried again)', async () => {
  const { driveCall } = await load(client({ name: 'FunctionsFetchError' }));
  const one = await driveCall('driveBrowse', {});
  assert.equal(one.error, 'Could not reach OneDrive. Check your connection and try again.');
  assert.equal(one.code, undefined);
  assert.equal((await driveCall('drivePickerToken', { provider: 'google' })).error, 'Could not reach Google Drive. Check your connection and try again.');
});

test('signed out of Survey reads as Survey’s sign-in, not "unauthorized"', async () => {
  const { driveCall } = await load(client({ name: 'FunctionsHttpError', context: new Response('{"error":"unauthorized"}', { status: 401 }) }));
  assert.equal((await driveCall('driveBrowse', {})).error, 'Your Survey sign-in has ended. Sign in again.');
});

test('the connection dropping while a file comes down or goes up says so', async () => {
  const { fetchDrivePdf, uploadToDrive } = await load(client(null));
  const dead = async () => { throw new TypeError('Failed to fetch'); };
  const call = async () => ({ downloadUrl: 'https://x.test/1', name: 'A.pdf', eTag: 'e' });
  assert.deepEqual(await fetchDrivePdf({ driveId: 'd', itemId: 'i' }, { call, fetchImpl: dead }), { error: 'Could not reach OneDrive. Check your connection and try again.', code: 'offline' });
  assert.deepEqual(await fetchDrivePdf({ driveId: 'd', itemId: 'i' }, { call, fetchImpl: async () => new Response(null, { status: 404 }) }), { error: 'That file was moved or deleted.', code: null });
  await assert.rejects(uploadToDrive('https://x.test/up', new Uint8Array(3), dead), { message: 'Could not reach OneDrive. Check your connection and try again.' });
  await assert.rejects(uploadToDrive('https://x.test/up', new Uint8Array(3), async () => new Response(null, { status: 507 })), { status: 507, message: 'There is no room left in OneDrive for this file.' });
});
