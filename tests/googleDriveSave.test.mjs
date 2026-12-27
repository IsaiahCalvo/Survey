// Save an export to Google Drive (KAL-916; src/services/googleDriveSave.js):
// the server's drive.file token, the app's "Survey" folder at the top of My
// Drive (found, or made once), one resumable upload, and the answers that send
// the person to connect Google again, against a fake Drive v3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// The module without its one browser-side import (driveCall is passed in).
async function load() {
  const source = await readFile(new URL('../src/services/googleDriveSave.js', import.meta.url), 'utf8');
  const dir = await mkdtemp(path.join(tmpdir(), 'google-save-'));
  const file = path.join(dir, 'googleDriveSave.mjs');
  await writeFile(file, source.replace(/^import .*$/gm, ''));
  try { return await import(pathToFileURL(file).href); } finally { await rm(dir, { recursive: true, force: true }); }
}

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function fakeDrive({ folders = [] } = {}) {
  const d = { folders: [...folders], files: [], calls: [], uploads: new Map(), next: 1 };
  d.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method || 'GET';
    d.calls.push(`${method} ${url.pathname}`);
    if (url.href.startsWith('https://www.googleapis.com/upload/session/')) {
      const meta = d.uploads.get(url.href);
      const file = { id: `F${d.next++}`, name: meta.name, parents: meta.parents, size: init.body.byteLength, webViewLink: `https://drive.google.com/file/d/${meta.name}/view` };
      d.files.push(file);
      return json(200, { id: file.id, name: file.name, webViewLink: file.webViewLink });
    }
    if (init.headers?.Authorization !== 'Bearer good-token') return json(401, { error: { code: 401 } });
    if (url.pathname === '/drive/v3/files' && method === 'GET') {
      // The names already in the app's folder, before a new file takes one.
      const parent = /^name contains '.*' and '([^']*)' in parents and trashed = false$/.exec(url.searchParams.get('q'))?.[1];
      if (parent) return json(200, { files: d.files.filter((f) => f.parents.includes(parent)).map(({ name }) => ({ name })) });
      const name = /name = '([^']*)'/.exec(url.searchParams.get('q'))?.[1];
      assert.match(url.searchParams.get('q'), /'root' in parents and trashed = false/);
      return json(200, { files: d.folders.filter((f) => f.name === name).map(({ id }) => ({ id })) });
    }
    if (url.pathname === '/drive/v3/files' && method === 'POST') {
      const body = JSON.parse(init.body);
      assert.equal(body.mimeType, 'application/vnd.google-apps.folder');
      assert.deepEqual(body.parents, ['root']);
      const folder = { id: `D${d.next++}`, name: body.name };
      d.folders.push(folder);
      return json(200, { id: folder.id });
    }
    if (url.pathname === '/upload/drive/v3/files' && method === 'POST') {
      assert.equal(url.searchParams.get('uploadType'), 'resumable');
      const body = JSON.parse(init.body);
      const session = `https://www.googleapis.com/upload/session/${d.next++}`;
      d.uploads.set(session, body);
      return new Response(null, { status: 200, headers: { Location: session } });
    }
    return json(404, {});
  };
  return d;
}

const token = (answer) => async (action, body) => {
  assert.equal(action, 'drivePickerToken');
  assert.deepEqual(body, { provider: 'google' });
  return answer;
};

test('an export goes into the Survey folder, made the first time only', async () => {
  const { saveToGoogleDrive } = await load();
  const drive = fakeDrive();
  const call = token({ accessToken: 'good-token', appId: '123' });
  const bytes = new Uint8Array([37, 80, 68, 70]);
  const first = await saveToGoogleDrive({ bytes, fileName: 'A-201.pdf', contentType: 'application/pdf' }, { call, fetchImpl: drive.fetch });
  assert.equal(first.name, 'A-201.pdf');
  assert.equal(first.folder, 'Survey');
  assert.match(first.webViewLink, /^https:\/\/drive\.google\.com\//);
  assert.equal(drive.folders.length, 1);
  assert.deepEqual(drive.files[0].parents, [drive.folders[0].id]);
  assert.equal(drive.files[0].size, 4);

  await saveToGoogleDrive({ bytes, fileName: 'A-202.pdf', contentType: 'application/pdf' }, { call, fetchImpl: drive.fetch });
  assert.equal(drive.folders.length, 1, 'the folder is found, not made again');
  assert.deepEqual(drive.files[1].parents, [drive.folders[0].id]);
});

test('another app keeps its own folder', async () => {
  const { saveToGoogleDrive } = await load();
  const drive = fakeDrive({ folders: [{ id: 'SURVEY', name: 'Survey' }] });
  await saveToGoogleDrive({ bytes: new Uint8Array(1), fileName: 'deck.pptx', contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', folderName: "Bob's jobs" },
    { call: token({ accessToken: 'good-token' }), fetchImpl: drive.fetch });
  assert.deepEqual(drive.folders.map((f) => f.name), ['Survey', "Bob's jobs"]);
});

test('no Google sign-in, or an ended one, asks to connect', async () => {
  const { saveToGoogleDrive } = await load();
  const drive = fakeDrive();
  const args = { bytes: new Uint8Array(1), fileName: 'x.pdf', contentType: 'application/pdf' };
  await assert.rejects(saveToGoogleDrive(args, { call: token({ error: 'Connect Google first.', code: 'not_connected' }), fetchImpl: drive.fetch }), { code: 'not_connected' });
  await assert.rejects(saveToGoogleDrive(args, { call: token({ accessToken: 'stale-token' }), fetchImpl: drive.fetch }), { code: 'reconnect' });
  await assert.rejects(saveToGoogleDrive(args, { call: token({ error: 'Server down' }), fetchImpl: drive.fetch }), /Server down/);
  assert.equal(drive.files.length, 0);
});

test('an upload link that is not Google’s is refused', async () => {
  const { saveToGoogleDrive } = await load();
  const drive = fakeDrive({ folders: [{ id: 'SURVEY', name: 'Survey' }] });
  const fetchImpl = async (input, init) => (String(input).includes('uploadType=resumable')
    ? new Response(null, { status: 200, headers: { Location: 'https://evil.example/upload' } })
    : drive.fetch(input, init));
  await assert.rejects(saveToGoogleDrive({ bytes: new Uint8Array(1), fileName: 'x.pdf', contentType: 'application/pdf' },
    { call: token({ accessToken: 'good-token' }), fetchImpl }), /did not start the upload/);
});

test('saving the same name twice numbers the second file, as OneDrive does', async () => {
  const { saveToGoogleDrive } = await load();
  const drive = fakeDrive();
  const args = [{ bytes: new Uint8Array(1), fileName: "Bob's A-201.pdf", contentType: 'application/pdf' }, { call: token({ accessToken: 'good-token' }), fetchImpl: drive.fetch }];
  const names = [];
  for (let i = 0; i < 3; i += 1) names.push((await saveToGoogleDrive(...args)).name);
  assert.deepEqual(names, ["Bob's A-201.pdf", "Bob's A-201 1.pdf", "Bob's A-201 2.pdf"]);
  assert.deepEqual(drive.files.map((f) => f.name), names);
});

test('offline, a full Drive and a busy Google each say so, with no status number', async () => {
  const { saveToGoogleDrive } = await load();
  const args = { bytes: new Uint8Array(1), fileName: 'x.pdf', contentType: 'application/pdf' };
  const save = (fetchImpl) => saveToGoogleDrive(args, { call: token({ accessToken: 'good-token' }), fetchImpl });
  const refuse = (status, reason) => async () => json(status, { error: { message: 'raw google words', errors: [{ reason }] } });
  await assert.rejects(save(async () => { throw new TypeError('Failed to fetch'); }), { message: 'Could not reach Google Drive. Check your connection and try again.' });
  await assert.rejects(save(refuse(403, 'storageQuotaExceeded')), { message: 'Your Google Drive is full. Free some space and try again.' });
  await assert.rejects(save(refuse(403, 'userRateLimitExceeded')), { message: 'Google Drive is busy. Try again in a moment.' });
  await assert.rejects(save(refuse(403, 'insufficientFilePermissions')), { message: "Google Drive doesn't let you do that. Ask the file's owner for access, or connect another Google account." });
  await assert.rejects(save(refuse(500, '')), { message: 'Google Drive did not answer. Try again in a moment.' });
  // The connection drops during the upload itself: nothing is kept in Drive.
  const drive = fakeDrive();
  await assert.rejects(save(async (input, init) => {
    if (init?.method === 'PUT') throw new TypeError('Failed to fetch');
    return drive.fetch(input, init);
  }), { message: 'Could not reach Google Drive. Check your connection and try again.' });
  assert.equal(drive.files.length, 0);
});
