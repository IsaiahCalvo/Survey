import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  FALLBACK_NAME,
  OPEN_FILE_EVENT,
  base64ToBytes,
  isOpenedFileUrl,
  looksLikePdf,
  openedFileName,
  receiveOpenedFile,
  resetOpenedFilesForTest,
  takeOpenedFiles,
} from '../src/mobile/nativeOpenFile.js';

const PDF_B64 = Buffer.from('%PDF-1.4\n%fake\n').toString('base64');

function fakeWin() {
  const events = [];
  return { events, dispatchEvent: (e) => events.push(e.type) };
}

test('only file and content urls count as opened files', () => {
  assert.equal(isOpenedFileUrl('file:///var/mobile/Documents/Inbox/A-101.pdf'), true);
  assert.equal(isOpenedFileUrl('content://com.android.providers.downloads.documents/document/12'), true);
  assert.equal(isOpenedFileUrl('https://surveytool.app/invite/abc'), false);
  assert.equal(isOpenedFileUrl('com.kalvoe.survey://sheet-connected?code=x'), false);
  assert.equal(isOpenedFileUrl(null), false);
});

test('file names come from the url, with a fallback for bare ids', () => {
  assert.equal(openedFileName('file:///private/var/Documents/Inbox/A-101%20Floor%20plan.pdf'), 'A-101 Floor plan.pdf');
  assert.equal(openedFileName('content://com.android.externalstorage.documents/document/primary%3ADownload%2FE-201.pdf'), 'E-201.pdf');
  assert.equal(openedFileName('content://com.google.android.gm.sapi/me/message_attachment_external/1/2'), FALLBACK_NAME);
  assert.equal(openedFileName('not a url'), FALLBACK_NAME);
  const long = `file:///x/${'a'.repeat(300)}.pdf`;
  assert.ok(openedFileName(long).length <= 200);
  assert.match(openedFileName(long), /\.pdf$/);
});

test('bytes are checked for the PDF header', () => {
  assert.equal(looksLikePdf(base64ToBytes(PDF_B64)), true);
  assert.equal(looksLikePdf(new TextEncoder().encode('junk\n%PDF-1.7')), true);
  assert.equal(looksLikePdf(new TextEncoder().encode('<html>')), false);
  assert.equal(looksLikePdf(new Uint8Array()), false);
});

test('a read PDF is parked as a File, once, and the iOS inbox copy is deleted', async () => {
  resetOpenedFilesForTest();
  const win = fakeWin();
  const deleted = [];
  const Filesystem = {
    readFile: async ({ path }) => { assert.match(path, /^file:/); return { data: PDF_B64 }; },
    deleteFile: async ({ path }) => { deleted.push(path); },
  };
  const url = 'file:///var/mobile/Documents/Inbox/A-101.pdf';
  assert.equal(await receiveOpenedFile(url, { Filesystem, win }), true);
  assert.equal(await receiveOpenedFile(url, { Filesystem, win }), false, 'the launch url and the event do not both upload it');
  assert.deepEqual(win.events, [OPEN_FILE_EVENT]);
  const [entry] = takeOpenedFiles();
  assert.equal(entry.file.name, 'A-101.pdf');
  assert.equal(entry.file.type, 'application/pdf');
  assert.deepEqual(deleted, [url]);
  assert.deepEqual(takeOpenedFiles(), []);
});

test('a non-PDF or an unreadable file is parked as a plain message', async () => {
  resetOpenedFilesForTest();
  const win = fakeWin();
  const notPdf = { readFile: async () => ({ data: Buffer.from('hello').toString('base64') }), deleteFile: async () => {} };
  await receiveOpenedFile('content://x/document/9', { Filesystem: notPdf, win });
  const broken = { readFile: async () => { throw new Error('denied'); }, deleteFile: async () => {} };
  await receiveOpenedFile('content://x/document/10', { Filesystem: broken, win });
  const entries = takeOpenedFiles();
  assert.deepEqual(entries.map((e) => e.error), [
    'That file is not a PDF.',
    'Survey could not read that file. Try again from Upload.',
  ]);
});

test('the deep link handler sends file urls to the reader before anything else', () => {
  const src = readFileSync(new URL('../src/mobile/nativeDeepLinks.js', import.meta.url), 'utf8');
  assert.match(src, /getLaunchUrl/);
  assert.match(src, /if \(openFile\(url\)\) return;/);
  assert.match(src, /import\('@capacitor\/filesystem'\)/);
});

// Beta flags never turn on in the stable phone apps, so a PDF handler there
// would list Survey under "Open with" only to refuse the file (Bugbot on
// #1381, bundle 1 audit 2026-11-10). The stable apps register for PDFs exactly
// when 'open-in-survey' has left beta. Survey Nightly turns beta flags on, so
// its Android app (-PsurveyNightly) gets the handler from a Nightly-only
// manifest while the flag is beta (Bugbot on #1383). There is no Nightly
// iPhone app yet.
const PDF_FILTER = /<data android:scheme="content" \/>\s*<data android:scheme="file" \/>\s*<data android:mimeType="application\/pdf" \/>/;
const stripXmlComments = (text) => text.replace(/<!--[\s\S]*?-->/g, '');

function openInSurveyStage() {
  const flags = readFileSync(new URL('../src/featureFlags.js', import.meta.url), 'utf8');
  const block = flags.slice(flags.indexOf("'open-in-survey': Object.freeze({"));
  return /stage: '(\w+)'/.exec(block)?.[1];
}

test('the stable phone apps register for PDFs only once open-in-survey leaves beta', () => {
  const stage = openInSurveyStage();
  assert.ok(stage, 'open-in-survey has a stage');
  const manifest = stripXmlComments(readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8'));
  const plist = stripXmlComments(readFileSync(new URL('../ios/App/App/Info.plist', import.meta.url), 'utf8'));
  const android = PDF_FILTER.test(manifest);
  const ios = /<key>CFBundleDocumentTypes<\/key>[\s\S]*com\.adobe\.pdf/.test(plist);
  assert.equal(android, stage !== 'beta', `Android PDF handler while the flag is ${stage}`);
  assert.equal(ios, stage !== 'beta', `iOS PDF document type while the flag is ${stage}`);
  if (ios) assert.match(plist, /<key>LSSupportsOpeningDocumentsInPlace<\/key>\s*<false\/>/);
});

test('the Survey Nightly Android app registers for PDFs while open-in-survey is beta', () => {
  const stage = openInSurveyStage();
  const gradle = readFileSync(new URL('../android/app/build.gradle', import.meta.url), 'utf8');
  const nightlyUrl = new URL('../android/app/src/nightly/AndroidManifest.xml', import.meta.url);
  if (stage !== 'beta') {
    assert.equal(existsSync(nightlyUrl), false, 'once the flag leaves beta the handler lives in the main manifest; delete the Nightly one');
    return;
  }
  const nightly = stripXmlComments(readFileSync(nightlyUrl, 'utf8'));
  assert.match(nightly, PDF_FILTER);
  assert.match(nightly, /<activity android:name="\.MainActivity"/);
  const wiring = /if \(project\.hasProperty\("surveyNightly"\)\) \{\s*sourceSets \{([\s\S]*?)\n    \}/.exec(gradle)?.[1] || '';
  for (const type of ['debug', 'release']) {
    assert.match(wiring, new RegExp(`${type} \\{ manifest\\.srcFile 'src/nightly/AndroidManifest\\.xml' \\}`), `Nightly ${type} builds take the Nightly manifest`);
  }
});

test('an Android url that ends in a bare id takes the name the phone gives', async () => {
  resetOpenedFilesForTest();
  const win = fakeWin();
  const Filesystem = {
    readFile: async () => ({ data: PDF_B64 }),
    stat: async ({ path }) => {
      if (path.endsWith('/33')) return { name: 'Level 2 plan.pdf' };
      if (path.endsWith('/34')) return { name: '../../etc/x' };
      throw new Error('no name');
    },
  };
  for (const id of [33, 34, 35]) await receiveOpenedFile(`content://downloads/document/${id}`, { Filesystem, win });
  assert.deepEqual(takeOpenedFiles().map((entry) => entry.file.name), ['Level 2 plan.pdf', 'Shared PDF.pdf', 'Shared PDF.pdf']);
});

test('with the flag off an opened file is neither read nor deleted', async () => {
  resetOpenedFilesForTest();
  const win = fakeWin();
  const calls = [];
  const Filesystem = { readFile: async () => { calls.push('read'); return { data: PDF_B64 }; }, deleteFile: async () => { calls.push('delete'); } };
  assert.equal(await receiveOpenedFile('file:///var/mobile/Documents/Inbox/Off.pdf', { Filesystem, win, enabled: false }), true);
  assert.deepEqual(calls, []);
  assert.deepEqual(takeOpenedFiles(), [{ disabled: true }]);
});

test('the deep link handler passes the open-in-survey flag to the reader', () => {
  const src = readFileSync(new URL('../src/mobile/nativeDeepLinks.js', import.meta.url), 'utf8');
  assert.match(src, /receiveOpenedFile\(url, \{ Filesystem, win, enabled: isFeatureOn\('open-in-survey'\) \}\)/);
});

test('the same Inbox url opened again later is a new open, not a repeat', async (t) => {
  resetOpenedFilesForTest();
  const win = fakeWin();
  const Filesystem = { readFile: async () => ({ data: PDF_B64 }), deleteFile: async () => {} };
  const url = 'file:///var/mobile/Documents/Inbox/A-101.pdf';
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  assert.equal(await receiveOpenedFile(url, { Filesystem, win }), true);
  now += 1000;
  assert.equal(await receiveOpenedFile(url, { Filesystem, win }), false);
  now += 10_000;
  assert.equal(await receiveOpenedFile(url, { Filesystem, win }), true);
  assert.equal(takeOpenedFiles().length, 2);
});

// KAL-1018: Android ends the page's process when the phone runs short of
// memory. With no answer from the app, Android then closes the whole app.
test('the Android app opens its page afresh when the phone has ended it', () => {
  const main = readFileSync('android/app/src/main/java/com/kalvoe/survey/MainActivity.java', 'utf8');
  assert.match(main, /onRenderProcessGone\([\s\S]*?if \(inFront\) recreate\(\);\s*return true;/);
  assert.match(main, /inFront = true;\s*if \(pageEnded\) recreate\(\);/);
});
