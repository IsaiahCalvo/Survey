// KAL-977: OneDrive / SharePoint import and export said the Graph SDK's own
// words ("Failed to list folders: Failed to fetch"), a dropped connection
// read as an ended sign-in, and saying no on Microsoft's page said nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isMicrosoftConflict, microsoftProblem } from '../src/services/microsoftProblem.js';
import { microsoftAnswerIn, microsoftGraphAccessToken } from '../src/utils/microsoftOAuthRouting.js';
import { checkFileExistsInDrive, listDriveItems, listFolders } from '../src/services/excelGraphService.js';

const failing = (error) => {
  const request = new Proxy({}, { get: (_t, name) => (name === 'get' ? async () => { throw error; } : () => request) });
  return { api: () => request };
};

test('each Graph failure reaches the person in plain words', async (t) => {
  t.mock.method(console, 'error', () => {});
  const said = async (error, run) => { try { await run(failing(error)); } catch (err) { return microsoftProblem(err); } return null; };
  const at = (statusCode, code) => Object.assign(new Error('raw graph words'), { statusCode, code });
  const folders = (graph) => listFolders(graph, '/Plans');
  assert.match(await said(Object.assign(new TypeError('Failed to fetch'), { statusCode: -1 }), folders), /^Could not reach Microsoft\. Check your connection/);
  assert.match(await said(new TypeError('Failed to fetch'), (g) => listDriveItems(g, 'd')), /^Could not reach Microsoft/);
  assert.match(await said(at(401), folders), /sign-in has ended/);
  assert.match(await said(at(403), (g) => checkFileExistsInDrive(g, 'd', 'root', 'a.pdf')), /does not have access/);
  assert.match(await said(at(404), folders), /moved or deleted/);
  assert.match(await said(at(429), folders), /busy/);
  assert.match(microsoftProblem(at(507, 'quotaLimitReached')), /no room left/);
  assert.match(microsoftProblem(at(423)), /open or locked/);
  assert.equal(microsoftProblem(at(500), 'Could not import this file. Try again.'), 'Could not import this file. Try again.');
  assert.equal(microsoftProblem(new Error('Use a OneDrive or SharePoint link.')), 'Use a OneDrive or SharePoint link.');
  assert.ok(isMicrosoftConflict(at(412)) && isMicrosoftConflict(at(409)) && !isMicrosoftConflict(at(404)));
});

test('a refresh that never reached Microsoft is a connection problem, not an ended sign-in', async () => {
  const options = { now: () => 100, readToken: () => 'old', readExpiry: () => 50, refresh: async () => false };
  await assert.rejects(microsoftGraphAccessToken({ ...options, ended: () => false }), (err) => /Check your connection/.test(microsoftProblem(err)) && err.statusCode === undefined);
  await assert.rejects(microsoftGraphAccessToken({ ...options, ended: () => true }), { statusCode: 401 });
  // Opening Survey offline keeps the account linked instead of asking to reconnect.
  const context = readFileSync(new URL('../src/contexts/MSGraphContext.jsx', import.meta.url), 'utf8');
  assert.match(context, /if \(!newTokens && refreshStateRef\.current\.hardBlockedUntil <= Date\.now\(\)\) \{[\s\S]{0,260}setNeedsReconnect\(false\)/);
});

test('a no on Microsoft’s page is heard, and only for the sign-in Survey started (#2559)', () => {
  assert.equal(microsoftAnswerIn('?error=access_denied&error_description=no&state=st1', 'st1'), 'error');
  assert.equal(microsoftAnswerIn('?error=access_denied&error_code=otp_expired', 'st1'), null);
  assert.equal(microsoftAnswerIn('?error=access_denied&state=', null), null);
  assert.equal(microsoftAnswerIn('?code=abc&state=st1', 'st1'), 'code');
  assert.equal(microsoftAnswerIn('?tab=home', 'st1'), null);
});

test('saving over a file that changed looks again, so Overwrite does not retry a version that is gone', () => {
  const dialog = readFileSync(new URL('../src/components/ExportPdfDialog.jsx', import.meta.url), 'utf8');
  const save = dialog.slice(dialog.indexOf('const save = async (selection, choice)'), dialog.indexOf('if (googleAsk)'));
  assert.match(save, /isMicrosoftConflict\(err\)[\s\S]*checkOfficeDestination\(graphClient, selection\)[\s\S]*setConflict\(existing\.exists/);
});

test('Import from OneDrive shows its folder path apart, marks files and folders, and a double-click opens a folder once', () => {
  const dialog = readFileSync(new URL('../src/components/OfficeDriveImportDialog.jsx', import.meta.url), 'utf8');
  assert.match(dialog, /aria-hidden="true"> › </);
  assert.match(dialog, /name=\{item\.kind === 'file' \? 'document' : 'folder'\}/);
  assert.match(dialog, /const items = listed\?\.location === location \? listed\.items : null/);
  assert.match(dialog, /now\.at\(-1\) === location \? \[\.\.\.now, item\] : now/);
});
