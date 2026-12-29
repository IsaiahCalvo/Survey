// KAL-1046: See plans over an open document. Home is inert under the viewer,
// so Home's Settings showed there but took no click; the document's own must
// open, on Subscription, and Home's must not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBillingReturnUrl } from '../src/utils/accountPlatform.js';

const shell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
const dash = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');

const hub = readFileSync(new URL('../src/home/SurveyHub.jsx', import.meta.url), 'utf8');

test('over a document, the document opens Settings and Home does not', () => {
  const at = shell.indexOf('const isDocumentOpen = Boolean(isViewerVisible);');
  assert.ok(at > 0);
  const code = shell.slice(at, at + 700);
  assert.match(code, /if \(!isDocumentOpen\) return undefined;/);
  assert.match(code, /addEventListener\(OPEN_SETTINGS_EVENT, onOpen\);\s*setDocumentShown\(true\);/, 'it listens before it says it is up');
  assert.match(code, /setDocumentShown\(false\);/);
  assert.match(shell, /<AccountSettings isOpen initialTab=\{docSettingsTab\}/);
  assert.match(hub, /if \(!user \|\| isDocumentShown\(\)\) return;/);
});

test('a job that did not fit keeps its link for the way back from checkout', () => {
  const at = dash.indexOf('if (arrivalWantsPlan.current) {');
  assert.ok(at > 0);
  assert.ok(at < dash.indexOf('clearSuiteTransferLink(window, link);', at));
  assert.match(dash.slice(at, at + 260), /return;/);
  assert.match(dash, /arrivalWantsPlan\.current = true; closeArrivalAsk\(null\);/);
});

test('the way back from checkout carries the waiting job, and nothing else', () => {
  const id = '5ac6649d-f653-4491-9d41-a91975de8110';
  const back = (search) => buildBillingReturnUrl(new URL(`https://survey.kalvoe.com/${search}`));
  assert.equal(back(`?transfer=${id}&utm=1`), `https://survey.kalvoe.com/?transfer=${id}`);
  assert.equal(back(`?project=${id}&transfer=${id}`), `https://survey.kalvoe.com/?project=${id}&transfer=${id}`);
  assert.equal(back(`?project=${id}`), 'https://survey.kalvoe.com/');
  assert.equal(back(''), 'https://survey.kalvoe.com/');
});

test('a job that arrives brings Home forward, over a drawing left open', () => {
  const at = dash.indexOf('const showImported = (project, documentId) => {');
  assert.ok(at > 0);
  assert.match(dash.slice(at, at + 520), /onBack\?\.\(\);/);
});

test('a drawing that comes back over an open Settings takes it over', async () => {
  assert.match(hub, /const handOver = \(\) => \{\s*setSettingsOpen\(false\);[\s\S]{0,120}OPEN_SETTINGS_EVENT, \{ detail: \{ tab: settingsTab \} \}/);
  const sent = [];
  globalThis.window = { dispatchEvent: (event) => sent.push(event.type) };
  try {
    const { DOCUMENT_SHOWN_EVENT, isDocumentShown, setDocumentShown } = await import('../src/home/openSettings.js');
    setDocumentShown(true);
    assert.equal(isDocumentShown(), true);
    assert.deepEqual(sent, [DOCUMENT_SHOWN_EVENT]);
    setDocumentShown(false);
    assert.equal(isDocumentShown(), false);
    assert.equal(sent.length, 1);
  } finally { delete globalThis.window; }
});
