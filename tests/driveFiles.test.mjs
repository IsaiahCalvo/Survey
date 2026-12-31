// OneDrive files that save back (Nightly 'drive-sync-back';
// supabase/functions/_shared/driveFiles/service.js): browse, open, link, push
// with If-Match, conflicts, a moved or deleted file, a read-only file, and
// who may do what, against a fake Microsoft Graph and an in-memory database.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createDriveClient, driveAction, DriveError } from '../supabase/functions/_shared/driveFiles/service.js';
import { handleSheetSync } from '../supabase/functions/_shared/sheetSync/service.js';
import { placeToken, shareIdOf } from '../supabase/functions/_shared/sheetSync/providers/msgraph.js';

import { encryptToken } from '../supabase/functions/_shared/sheetSync/tokenCrypto.js';
import { dropAccessTokens } from '../supabase/functions/_shared/sheetSync/accessTokens.js';

// Every test here is the same made-up person, and the server keeps a person's
// token in memory between requests.
test.beforeEach(() => { for (const provider of ['msgraph', 'google']) dropAccessTokens(provider, 'owner-1'); });

const BASE = 'https://graph.test/v1.0';
const DRIVE = 'b!drive1';

function fakeGraph() {
  const g = { items: new Map(), uploads: new Map(), calls: [], next: 1 };
  g.add = (id, { name, bytes = 'pdf-1', readOnly = false, folder = '' } = {}) => {
    g.items.set(id, { name, bytes, version: 1, meta: 0, readOnly, folder });
    return id;
  };
  g.editAtSource = (id, bytes) => { const it = g.items.get(id); it.bytes = bytes; it.version += 1; };
  // A rename (or a move, or a SharePoint column edit): a new eTag, same cTag.
  g.renameAtSource = (id, name) => { const it = g.items.get(id); it.name = name; it.meta += 1; };
  const eTagOf = (id, it) => (it.meta ? `"{${id}},${it.version}.${it.meta}"` : `"{${id}},${it.version}"`);
  const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  // How a tenant hands out the short download link: 'select' (in a $select
  // answer), 'whole' (only with no $select), 'content' (only as the redirect
  // of /content), 'none' (/content sends the bytes itself) or 'blocked'.
  g.linkBy = 'select';
  const itemJson = (id, it, { selected = true } = {}) => {
    const out = fullItemJson(id, it);
    const gives = g.linkBy === 'select' || (g.linkBy === 'whole' && !selected);
    if (!gives) delete out['@microsoft.graph.downloadUrl'];
    return out;
  };
  const fullItemJson = (id, it) => ({
    id, name: it.name, eTag: eTagOf(id, it), cTag: `"c:{${id}},${it.version}"`, size: it.bytes.length, webUrl: `https://contoso.example/${it.name}`,
    file: { mimeType: 'application/pdf' }, parentReference: { driveId: DRIVE }, lastModifiedDateTime: '2026-11-10T12:00:00Z',
    lastModifiedBy: { user: { displayName: 'Pat Manager' } },
    '@microsoft.graph.downloadUrl': `https://dl.test/${id}?v=${it.version}`,
  });
  g.fetch = async (url, init = {}) => {
    const method = init.method || 'GET';
    g.calls.push(`${method} ${url}`);
    if (url.startsWith('https://up.test/')) {
      // The app's PUT to the upload link (no token needed).
      const up = g.uploads.get(url);
      if (!up) return json(404, { error: { code: 'itemNotFound' } });
      const it = g.items.get(up.id);
      it.bytes = String(init.body);
      it.version += 1;
      g.uploads.delete(url);
      return json(200, itemJson(up.id, it));
    }
    if (!/^Bearer tok-/.test(init.headers?.Authorization || '')) return json(401, { error: { code: 'InvalidAuthenticationToken' } });
    const path = decodeURIComponent(url.slice(BASE.length + 1)).replace(/\?.*$/, '');
    if (method === 'GET' && path === 'me/drive/root/children' && g.noDrive) {
      // What Graph really answers a guest with no OneDrive licence (11-14).
      return json(403, { error: { code: 'notAllowed', innerError: { code: 'provisioningNotAllowed' }, message: 'You do not have access to create this personal site or you do not have a valid license' } });
    }
    if (method === 'GET' && path === 'me/drive/root/children') {
      const value = [
        { name: 'Jobs', folder: { childCount: 1 } },
        { name: 'Library', remoteItem: { id: 'LIB', folder: {}, parentReference: { driveId: 'b!sp' } } },
        { name: 'notes.docx', id: 'DOCX', file: {}, parentReference: { driveId: DRIVE } },
        ...[...g.items].filter(([, it]) => !it.folder).map(([id, it]) => itemJson(id, it)),
      ];
      return json(200, { value });
    }
    const share = /^shares\/u!([^/]+)\/driveItem$/.exec(path);
    if (method === 'GET' && share) {
      const target = Buffer.from(share[1].replace(/_/g, '/').replace(/-/g, '+'), 'base64').toString();
      const id = /\/f\/([A-Z0-9]+)$/.exec(target)?.[1];
      return id && g.items.has(id) ? json(200, itemJson(id, g.items.get(id))) : json(404, { error: { code: 'itemNotFound' } });
    }
    const content = /^drives\/([^/]+)\/items\/([^/]+)\/content$/.exec(path);
    if (method === 'GET' && content) {
      const it = content[1] === DRIVE ? g.items.get(content[2]) : null;
      if (!it) return json(404, { error: { code: 'itemNotFound' } });
      if (g.linkBy === 'blocked') return json(403, { error: { code: 'accessDenied' } });
      if (g.linkBy === 'none') return new Response(it.bytes, { status: 200 });
      assert.equal(init.redirect, 'manual', 'the redirect is read, not followed');
      return new Response(null, { status: 302, headers: { Location: `https://dl.test/${content[2]}?v=${it.version}&via=content` } });
    }
    const m = /^drives\/([^/]+)\/items\/([^/]+)(\/createUploadSession)?$/.exec(path);
    if (!m || m[1] !== DRIVE || !g.items.has(m[2])) return json(404, { error: { code: 'itemNotFound' } });
    const it = g.items.get(m[2]);
    if (method === 'GET' && !m[3]) return json(200, itemJson(m[2], it, { selected: /[?&]\$select=/.test(url) }));
    if (method === 'POST' && m[3]) {
      if (it.readOnly) return json(403, { error: { code: 'accessDenied' } });
      const ifMatch = init.headers?.['If-Match'];
      if (ifMatch && ifMatch !== eTagOf(m[2], it)) return json(412, { error: { code: 'resourceModified' } });
      const uploadUrl = `https://up.test/${m[2]}/${g.next++}`;
      g.uploads.set(uploadUrl, { id: m[2] });
      return json(200, { uploadUrl, expirationDateTime: '2026-11-10T13:00:00Z' });
    }
    return json(400, { error: { code: 'BadRequest' } });
  };
  return g;
}

/** Just enough of supabase-js for the service: one table and two RPCs. */
function fakeDb({ roles = {}, flags = {}, nightly = false, userId }) {
  const tables = { document_drive_links: new Map() };
  const query = (name) => {
    const table = tables[name];
    const q = { filters: [], patch: null, op: 'select' };
    const rows = () => [...table.values()].filter((row) => q.filters.every(([k, v]) => row[k] === v));
    const run = () => {
      if (q.op === 'update') for (const row of rows()) Object.assign(row, q.patch);
      if (q.op === 'delete') for (const row of rows()) table.delete(row.document_id);
      return { data: null, error: null };
    };
    const api = {
      select() { return api; },
      eq(k, v) { q.filters.push([k, v]); return api; },
      maybeSingle: async () => ({ data: rows()[0] ? { ...rows()[0] } : null, error: null }),
      upsert: async (row) => { table.set(row.document_id, { ...(table.get(row.document_id) || {}), ...row }); return { error: null }; },
      update(patch) { q.op = 'update'; q.patch = patch; return api; },
      delete() { q.op = 'delete'; return api; },
      then(resolve, reject) { try { resolve(run()); } catch (e) { reject(e); } },
    };
    return api;
  };
  return {
    tables,
    service: { from: query },
    userDbFor: (uid) => ({
      rpc: async (fn, args) => {
        if (fn === 'get_my_feature_flags') return { data: flags[uid] || {} };
        if (fn === 'can_use_nightly') return { data: nightly };
        if (fn === 'get_my_document_role') return { data: roles[uid]?.[args.doc_id] || null, error: null };
        return { data: null, error: { message: 'no rpc' } };
      },
    }),
    userId,
  };
}

function setup({ roles, flags = {}, connected = ['owner-1', 'editor-1'] } = {}) {
  const graph = fakeGraph();
  const db = fakeDb({ roles, flags });
  const call = async (userId, body) => driveAction({
    user: { id: userId },
    body,
    service: db.service,
    userDb: db.userDbFor(userId),
    env: {},
    driveClientFor: async (uid) => {
      if (!connected.includes(uid)) throw new DriveError('Connect Microsoft first.', 409, 'not_connected');
      return createDriveClient({ getAccessToken: async () => `tok-${uid}`, fetch: graph.fetch, baseUrl: BASE });
    },
  });
  return { graph, db, call };
}

const DOC = '11111111-1111-4111-8111-111111111111';
const BETA = { 'owner-1': { 'drive-sync-back': true }, 'editor-1': { 'drive-sync-back': true } };
const ROLES = { 'owner-1': { [DOC]: 'owner' }, 'editor-1': { [DOC]: 'editor' }, 'viewer-1': { [DOC]: 'viewer' } };

async function rejects(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code, err.message);
    return true;
  });
}

test('browse lists folders, SharePoint shortcuts and only the PDFs; a pasted link opens a folder or a PDF', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A-201 Plan.pdf' });
  const top = await call('owner-1', { action: 'driveBrowse' });
  assert.deepEqual(top.folders, ['Jobs']);
  assert.deepEqual(top.places, [{ name: 'Library', folder: placeToken('b!sp', 'LIB') }]);
  assert.deepEqual(top.files.map((f) => [f.name, f.itemId, f.driveId]), [['A-201 Plan.pdf', 'PDF1', DRIVE]]);
  const pasted = await call('owner-1', { action: 'driveBrowse', folderLink: 'https://contoso.example/f/PDF1' });
  assert.equal(pasted.file.itemId, 'PDF1');
  // A file link copied in Teams names the SharePoint file in objectUrl.
  const teams = await call('owner-1', { action: 'driveBrowse', folderLink: `https://teams.microsoft.com/l/file/5E0DE993?tenantId=t1&fileType=pdf&objectUrl=${encodeURIComponent('https://contoso.example/f/PDF1')}` });
  assert.equal(teams.file.itemId, 'PDF1');
  await rejects(call('owner-1', { action: 'driveBrowse', folderLink: 'http://plain' }), 'bad_link');
  await rejects(call('owner-1', { action: 'driveBrowse', folderLink: 'https://contoso.example/f/NOPE' }), 'bad_link');
});

test('an account with no OneDrive of its own is told so, and a pasted SharePoint link still opens', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A-201 Plan.pdf' });
  graph.noDrive = true;
  await assert.rejects(call('owner-1', { action: 'driveBrowse' }), (err) => {
    assert.equal(err.code, 'no_onedrive');
    assert.match(err.message, /no OneDrive/);
    return true;
  });
  const pasted = await call('owner-1', { action: 'driveBrowse', folderLink: 'https://contoso.example/f/PDF1' });
  assert.equal(pasted.file.itemId, 'PDF1');
});

test('a rename in OneDrive is no conflict: the push goes again with the new eTag; a content change still is', async () => {
  const { graph, db, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A.pdf' });
  const opened = await call('owner-1', { action: 'driveOpen', driveId: DRIVE, itemId: 'PDF1' });
  assert.equal(opened.cTag, '"c:{PDF1},1"');
  await call('owner-1', { action: 'driveLink', documentId: DOC, driveId: DRIVE, itemId: 'PDF1', eTag: opened.eTag, cTag: opened.cTag });
  assert.equal(db.tables.document_drive_links.get(DOC).ctag, '"c:{PDF1},1"');

  graph.renameAtSource('PDF1', 'A-201 Plan (rev B).pdf');
  const status = await call('owner-1', { action: 'driveStatus', documentId: DOC, check: true });
  assert.equal(status.changedAtSource, false, 'a rename is not a change to the PDF');
  const { uploadUrl } = await call('owner-1', { action: 'drivePush', documentId: DOC });
  assert.equal(db.tables.document_drive_links.get(DOC).name, 'A-201 Plan (rev B).pdf', 'the new name is kept');
  const answer = await (await graph.fetch(uploadUrl, { method: 'PUT', body: 'survey-v2' })).json();
  await call('owner-1', { action: 'drivePushed', documentId: DOC, sha: 'v2' });
  assert.equal(graph.items.get('PDF1').bytes, 'survey-v2');
  assert.equal(db.tables.document_drive_links.get(DOC).ctag, answer.cTag);

  // A late confirm after a rename that came after Survey's upload: still Survey's write.
  const second = await call('owner-1', { action: 'drivePush', documentId: DOC });
  const up = await (await graph.fetch(second.uploadUrl, { method: 'PUT', body: 'survey-v3' })).json();
  graph.renameAtSource('PDF1', 'A-201.pdf');
  await call('owner-1', { action: 'drivePushed', documentId: DOC, sha: 'v3', late: true, eTag: up.eTag, cTag: up.cTag });
  assert.equal(db.tables.document_drive_links.get(DOC).ctag, up.cTag);
  assert.ok((await call('owner-1', { action: 'drivePush', documentId: DOC })).uploadUrl, 'no conflict after the rename');

  // Rename and edit: a real conflict, nothing overwritten.
  graph.renameAtSource('PDF1', 'A-201 final.pdf');
  graph.editAtSource('PDF1', 'someone-else');
  assert.equal((await call('owner-1', { action: 'driveStatus', documentId: DOC, check: true })).changedAtSource, true);
  await rejects(call('owner-1', { action: 'drivePush', documentId: DOC }), 'conflict');
  assert.equal(graph.items.get('PDF1').bytes, 'someone-else');
});

test('a link made before cTags were kept still raises a conflict on any eTag change', async () => {
  const { graph, db, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A.pdf' });
  await call('owner-1', { action: 'driveLink', documentId: DOC, driveId: DRIVE, itemId: 'PDF1', eTag: '"{PDF1},1"' });
  db.tables.document_drive_links.get(DOC).ctag = null;
  graph.renameAtSource('PDF1', 'B.pdf');
  await rejects(call('owner-1', { action: 'drivePush', documentId: DOC }), 'conflict');
});

test('search finds PDFs across drives with one Graph search, and falls back to OneDrive search for personal accounts', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A-201 Plan.pdf' });
  const real = graph.fetch;
  const sent = [];
  graph.fetch = async (url, init = {}) => {
    if (url === `${BASE}/search/query`) {
      sent.push(JSON.parse(init.body).requests[0].query.queryString);
      // The shape Graph answered live (11-14), with a workbook that must be left out.
      return new Response(JSON.stringify({ value: [{ hitsContainers: [{ hits: [
        { resource: { id: 'PDF1', name: 'A-201 Plan.pdf', size: 5, webUrl: 'https://kalvoe.sharepoint.com/sites/Jobs/Shared%20Documents/Tower%20A/A-201%20Plan.pdf', parentReference: { driveId: 'b!sp' } } },
        { resource: { id: 'XL1', name: 'survey.xlsx', webUrl: 'https://x/y.xlsx', parentReference: { driveId: 'b!sp' } } },
      ] }] }] }), { status: 200 });
    }
    return real(url, init);
  };
  const found = await call('owner-1', { action: 'driveBrowse', search: ' A-201 "plan" (rev) ' });
  assert.deepEqual(sent, ['A-201 plan rev filetype:pdf'], 'quotes and brackets are not search syntax');
  assert.deepEqual(found.files.map((f) => [f.name, f.driveId, f.itemId, f.where]), [['A-201 Plan.pdf', 'b!sp', 'PDF1', 'Shared Documents › Tower A']]);
  assert.deepEqual((await call('owner-1', { action: 'driveBrowse', search: '' })).files.length, 1);
  assert.equal(sent[1], 'filetype:pdf', 'empty: everything shared or reachable');

  // A personal Microsoft account: no search service, so its own OneDrive is searched.
  graph.fetch = async (url, init = {}) => {
    if (url === `${BASE}/search/query`) return new Response(JSON.stringify({ error: { code: 'BadRequest' } }), { status: 400 });
    if (url.startsWith(`${BASE}/me/drive/root/search(q='A-201')`)) return new Response(JSON.stringify({ value: [{ id: 'PDF1', name: 'A-201 Plan.pdf', file: {}, parentReference: { driveId: DRIVE }, webUrl: 'https://onedrive.live.com/Plans/A-201%20Plan.pdf' }] }), { status: 200 });
    return real(url, init);
  };
  const personal = await call('owner-1', { action: 'driveBrowse', search: 'A-201' });
  assert.deepEqual(personal.files.map((f) => f.itemId), ['PDF1']);
});

test('recent lists the newest PDFs first with a sorted search, and still lists them when the sort is refused', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A.pdf' });
  const real = graph.fetch;
  const asked = [];
  let refuseSort = false;
  graph.fetch = async (url, init = {}) => {
    if (url === `${BASE}/search/query`) {
      const req = JSON.parse(init.body).requests[0];
      asked.push({ size: req.size, sort: req.sortProperties || null, q: req.query.queryString });
      if (refuseSort && req.sortProperties) return new Response(JSON.stringify({ error: { code: 'BadRequest' } }), { status: 400 });
      return new Response(JSON.stringify({ value: [{ hitsContainers: [{ hits: [
        { resource: { id: 'OLD', name: 'Old.pdf', lastModifiedDateTime: '2026-10-01T00:00:00Z', webUrl: 'https://kalvoe.sharepoint.com/sites/Jobs/Shared%20Documents/Old.pdf', parentReference: { driveId: 'b!sp' } } },
        { resource: { id: 'NEW', name: 'New.pdf', lastModifiedDateTime: '2026-11-16T00:00:00Z', webUrl: 'https://kalvoe-my.sharepoint.com/personal/a/Documents/Survey/New.pdf', parentReference: { driveId: 'b!me' } } },
      ] }] }] }), { status: 200 });
    }
    return real(url, init);
  };
  const got = await call('owner-1', { action: 'driveBrowse', search: '', recent: true });
  assert.equal(got.recent, true);
  assert.deepEqual(got.files.map((f) => [f.itemId, f.where]), [['NEW', 'Documents › Survey'], ['OLD', 'Jobs › Shared Documents']]);
  assert.deepEqual(asked[0], { size: 25, sort: [{ name: 'lastModifiedDateTime', isDescending: true }], q: 'filetype:pdf' });

  refuseSort = true;
  const again = await call('owner-1', { action: 'driveBrowse', search: '', recent: true });
  assert.deepEqual(again.files.map((f) => f.itemId), ['NEW', 'OLD'], 'sorted here when Microsoft will not');
  assert.deepEqual(asked.slice(1).map((a) => Boolean(a.sort)), [true, false]);

  // Words in the box are a search, not the recent list.
  const typed = await call('owner-1', { action: 'driveBrowse', search: 'New', recent: true });
  assert.equal(typed.recent, undefined);
  assert.equal(asked.at(-1).size, 50);
  assert.equal(asked.at(-1).sort, null);
});

test('browse and open need a Microsoft sign-in, not the beta (KAL-916)', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: {} });
  graph.add('PDF1', { name: 'A.pdf' });
  // Walkthru's stable OneDrive and Plot's Google Drive ride these actions.
  assert.ok(await call('owner-1', { action: 'driveBrowse' }));
  await rejects(call('viewer-1', { action: 'driveBrowse' }), 'not_connected');
  await rejects(call('viewer-1', { action: 'driveOpen', driveId: DRIVE, itemId: 'PDF1' }), 'not_connected');
});

test('open gives a download link; link records the version downloaded; push and pushed save back', async () => {
  const { graph, db, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A-201 Plan.pdf' });
  const opened = await call('owner-1', { action: 'driveOpen', driveId: DRIVE, itemId: 'PDF1' });
  assert.match(opened.downloadUrl, /^https:\/\/dl\.test\/PDF1/);
  assert.equal(opened.eTag, '"{PDF1},1"');
  const { link } = await call('owner-1', { action: 'driveLink', documentId: DOC, driveId: DRIVE, itemId: 'PDF1', eTag: opened.eTag });
  assert.equal(link.name, 'A-201 Plan.pdf');
  assert.equal(link.syncMinutes, 5);
  assert.equal(db.tables.document_drive_links.get(DOC).etag, '"{PDF1},1"');

  // An editor with no Microsoft account of their own saves back with the linker's.
  const { uploadUrl } = await call('editor-1', { action: 'drivePush', documentId: DOC });
  await graph.fetch(uploadUrl, { method: 'PUT', body: 'pdf-with-marks' });
  const after = await call('editor-1', { action: 'drivePushed', documentId: DOC, sha: 'abc' });
  assert.equal(graph.items.get('PDF1').bytes, 'pdf-with-marks');
  assert.equal(db.tables.document_drive_links.get(DOC).etag, '"{PDF1},2"');
  assert.equal(after.link.lastPushedSha, 'abc');
  assert.ok(graph.calls.some((c) => c.startsWith('POST') && c.includes('createUploadSession')));

  // A second push sends the new version as If-Match and goes through.
  const again = await call('owner-1', { action: 'drivePush', documentId: DOC });
  assert.ok(again.uploadUrl);
});

test('open still gets a download link from a tenant that leaves it out of the first answer', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A-201 Plan.pdf' });
  const open = () => call('owner-1', { action: 'driveOpen', driveId: DRIVE, itemId: 'PDF1' });
  // Only the whole item (no $select) carries the link.
  graph.linkBy = 'whole';
  assert.equal((await open()).downloadUrl, 'https://dl.test/PDF1?v=1');
  // Only the file's own address gives it, as a redirect Survey reads.
  graph.linkBy = 'content';
  const viaContent = await open();
  assert.equal(viaContent.downloadUrl, 'https://dl.test/PDF1?v=1&via=content');
  assert.equal(viaContent.eTag, '"{PDF1},1"');
  // The tenant blocks downloads: said plainly, not "could not be reached".
  graph.linkBy = 'blocked';
  await rejects(open(), 'read_only');
  // No link anywhere: the old plain refusal.
  graph.linkBy = 'none';
  await assert.rejects(open(), (err) => {
    assert.equal(err.code, 'graph');
    assert.match(err.message, /did not give a download link/);
    return true;
  });
  // A tenant that answers the first ask is asked once only.
  graph.linkBy = 'select';
  graph.calls.length = 0;
  await open();
  assert.equal(graph.calls.length, 1);
});

test('a change made in OneDrive since the last save is a conflict; "keep Survey\'s version" overwrites', async () => {
  const { graph, db, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A.pdf' });
  await call('owner-1', { action: 'driveLink', documentId: DOC, driveId: DRIVE, itemId: 'PDF1', eTag: '"{PDF1},1"' });
  graph.editAtSource('PDF1', 'someone-else');
  const status = await call('owner-1', { action: 'driveStatus', documentId: DOC, check: true });
  assert.equal(status.changedAtSource, true);
  assert.equal(status.source.modifiedBy, 'Pat Manager');
  await rejects(call('owner-1', { action: 'drivePush', documentId: DOC }), 'conflict');
  assert.equal(db.tables.document_drive_links.get(DOC).last_error, 'conflict');
  assert.equal(graph.items.get('PDF1').bytes, 'someone-else', 'nothing overwritten');
  const forced = await call('owner-1', { action: 'drivePush', documentId: DOC, force: true });
  await graph.fetch(forced.uploadUrl, { method: 'PUT', body: 'survey-version' });
  await call('owner-1', { action: 'drivePushed', documentId: DOC, force: true });
  assert.equal(graph.items.get('PDF1').bytes, 'survey-version');
  assert.equal(db.tables.document_drive_links.get(DOC).last_error, null);
});

test('a late confirm keeps the old eTag when the drive changed after Survey\'s upload, and stamps the push start time', async () => {
  const { graph, db, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A.pdf' });
  await call('owner-1', { action: 'driveLink', documentId: DOC, driveId: DRIVE, itemId: 'PDF1', eTag: '"{PDF1},1"' });
  const { uploadUrl } = await call('owner-1', { action: 'drivePush', documentId: DOC });
  await graph.fetch(uploadUrl, { method: 'PUT', body: 'survey-v2' });
  // Survey's write made version 2; then someone edits in OneDrive before the confirm lands.
  graph.editAtSource('PDF1', 'someone-else');
  const startedAt = new Date(Date.now() - 10 * 60_000).toISOString();
  const late = await call('owner-1', { action: 'drivePushed', documentId: DOC, sha: 'v2', late: true, eTag: '"{PDF1},2"', pushedAt: startedAt });
  assert.equal(db.tables.document_drive_links.get(DOC).etag, '"{PDF1},1"', 'not stamped with their version');
  assert.equal(late.link.lastPushedAt, startedAt, 'the time the push started, not now');
  await rejects(call('owner-1', { action: 'drivePush', documentId: DOC }), 'conflict');
  assert.equal(graph.items.get('PDF1').bytes, 'someone-else', 'their change is not overwritten');

  // "Keep Survey's version", then a late confirm with no change since: the drive's version is taken.
  const forced = await call('owner-1', { action: 'drivePush', documentId: DOC, force: true });
  await graph.fetch(forced.uploadUrl, { method: 'PUT', body: 'survey-v4' });
  await call('owner-1', { action: 'drivePushed', documentId: DOC, sha: 'v4', force: true, late: true, eTag: '"{PDF1},4"' });
  assert.equal(db.tables.document_drive_links.get(DOC).etag, '"{PDF1},4"');
});

test('a moved or deleted file, a read-only file and "syncing off" each say so', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A.pdf' });
  graph.add('RO', { name: 'RO.pdf', readOnly: true });
  await call('owner-1', { action: 'driveLink', documentId: DOC, driveId: DRIVE, itemId: 'RO', eTag: '"{RO},1"' });
  await rejects(call('owner-1', { action: 'drivePush', documentId: DOC }), 'read_only');
  await call('owner-1', { action: 'driveLink', documentId: DOC, driveId: DRIVE, itemId: 'PDF1', eTag: '"{PDF1},1"' });
  graph.items.delete('PDF1');
  await rejects(call('owner-1', { action: 'drivePush', documentId: DOC }), 'gone');
  const status = await call('owner-1', { action: 'driveStatus', documentId: DOC, check: true });
  assert.equal(status.problem.code, 'gone');
  await call('owner-1', { action: 'driveSettings', documentId: DOC, syncOff: true, syncMinutes: 15 });
  const off = await call('owner-1', { action: 'driveStatus', documentId: DOC });
  assert.equal(off.link.syncOff, true);
  assert.equal(off.link.syncMinutes, 15);
  await rejects(call('owner-1', { action: 'drivePush', documentId: DOC }), 'sync_off');
});

test('viewers can read the link but not push, change settings or unlink; the owner can unlink', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A.pdf' });
  await call('editor-1', { action: 'driveLink', documentId: DOC, driveId: DRIVE, itemId: 'PDF1', eTag: '"{PDF1},1"' });
  const seen = await call('viewer-1', { action: 'driveStatus', documentId: DOC });
  assert.equal(seen.link.name, 'A.pdf');
  assert.equal(seen.canPush, false);
  await rejects(call('viewer-1', { action: 'drivePush', documentId: DOC }), 'not_editor');
  await rejects(call('viewer-1', { action: 'driveSettings', documentId: DOC, syncOff: true }), 'not_editor');
  await rejects(call('viewer-1', { action: 'driveUnlink', documentId: DOC }), 'not_linker');
  await rejects(call('stranger', { action: 'driveStatus', documentId: DOC }), 'no_access');
  await rejects(call('viewer-1', { action: 'driveLink', documentId: DOC, driveId: DRIVE, itemId: 'PDF1' }), 'beta');
  assert.deepEqual(await call('owner-1', { action: 'driveUnlink', documentId: DOC }), { link: null });
  assert.equal((await call('owner-1', { action: 'driveStatus', documentId: DOC })).link, null);
});

test('the sharing-link id matches Graph\'s u! form', () => {
  assert.match(shareIdOf('https://contoso.example/f/PDF1'), /^u![A-Za-z0-9_-]+$/);
});

test('every field the app sends to the drive actions passes the sheet-sync request check', async () => {
  // handleSheetSync keeps only the keys its schema lists; a missing key is
  // silently dropped before driveAction sees it.
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../supabase/functions/_shared/sheetSync/service.js', import.meta.url), 'utf8');
  const listed = new Set([...src.matchAll(/^\s+(\w+): s\.\w+\(/gm)].map((m) => m[1]));
  const sent = ['action', 'documentId', 'driveId', 'itemId', 'eTag', 'kind', 'cTag', 'sha', 'force', 'late', 'pushedAt', 'appOrigin', 'provider', 'check', 'syncMinutes', 'syncOff', 'search', 'recent', 'shared', 'macros', 'office', 'taken'];
  for (const key of sent) assert.ok(listed.has(key), `sheet-sync schema is missing "${key}"`);
});

test('driveCreate opens an upload for a new file in a folder or a shared place, and refuses odd names', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  const seen = [];
  const inner = graph.fetch;
  graph.fetch = async (url, init = {}) => {
    const path = decodeURIComponent(url.slice(BASE.length + 1));
    if ((init.method || 'GET') === 'POST' && /:\/createUploadSession$/.test(path)) {
      seen.push({ path, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ uploadUrl: 'https://up.test/new/1', expirationDateTime: '2026-11-16T18:00:00Z' }), { status: 200 });
    }
    return inner(url, init);
  };
  const made = await call('owner-1', { action: 'driveCreate', folder: 'Jobs/Collier', title: 'Level 2 nodes.xlsx' });
  assert.deepEqual(made, { provider: 'msgraph', uploadUrl: 'https://up.test/new/1', expiresAt: '2026-11-16T18:00:00Z' });
  assert.equal(seen[0].path, 'me/drive/root:/Jobs/Collier/Level 2 nodes.xlsx:/createUploadSession');
  assert.equal(seen[0].body.item['@microsoft.graph.conflictBehavior'], 'rename');
  await call('owner-1', { action: 'driveCreate', folder: placeToken('b!sp', 'LIB'), title: 'Nodes.csv' });
  assert.equal(seen[1].path, 'drives/b!sp/items/LIB:/Nodes.csv:/createUploadSession');
  assert.deepEqual(await call('owner-1', { action: 'driveCreate', folder: placeToken('b!sp', 'LIB'), title: 'Progress.PPTX' }), made);
  assert.equal(seen[2].path, 'drives/b!sp/items/LIB:/Progress.PPTX:/createUploadSession');
  await rejects(call('owner-1', { action: 'driveCreate', title: 'Progress.pptm' }), 'bad_name');
  await rejects(call('owner-1', { action: 'driveCreate', title: 'run.exe' }), 'bad_name');
  await rejects(call('owner-1', { action: 'driveCreate', title: '../x.xlsx' }), 'bad_name');
  await rejects(call('owner-1', { action: 'driveCreate', title: 'x.xlsx', provider: 'google' }), 'msgraph_only');
  await rejects(call('nobody', { action: 'driveCreate', title: 'x.xlsx' }), 'not_connected');
});

test('driveCreate asks about a name in use, writes over it, or numbers the new file, as the app says', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  const inner = graph.fetch;
  graph.fetch = async (url, init = {}) => {
    if (!/createUploadSession$/.test(url)) return inner(url, init);
    // Graph's own answer for a name in use.
    if (JSON.parse(init.body).item['@microsoft.graph.conflictBehavior'] === 'fail') {
      return Response.json({ error: { code: 'nameAlreadyExists', message: 'An item with the same name already exists.' } }, { status: 409 });
    }
    return Response.json({ uploadUrl: `https://up.test/${JSON.parse(init.body).item['@microsoft.graph.conflictBehavior']}` });
  };
  const save = (taken) => call('owner-1', { action: 'driveCreate', title: 'Plan.pdf', ...(taken ? { taken } : {}) });
  await rejects(save('ask'), 'taken');
  assert.equal((await save('replace')).uploadUrl, 'https://up.test/replace');
  assert.equal((await save('copy')).uploadUrl, 'https://up.test/rename');
  assert.equal((await save()).uploadUrl, 'https://up.test/rename', 'an app that does not say still gets a numbered copy');
});

test('an app that opens Excel sees workbooks and Visio drawings in folders, search and links; others see none', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF1', { name: 'A-201 Plan.pdf' });
  graph.add('XL1', { name: 'Nodes.xlsx' });
  graph.add('DOC1', { name: 'Letter.docx' });
  const inner = graph.fetch;
  const asked = [];
  graph.fetch = async (url, init = {}) => {
    if (url !== `${BASE}/search/query`) return inner(url, init);
    asked.push(JSON.parse(init.body).requests[0].query.queryString);
    const hit = (id, name) => ({ resource: { id, name, webUrl: `https://x/${name}`, parentReference: { driveId: 'b!sp' } } });
    return Response.json({ value: [{ hitsContainers: [{ hits: [hit('PDF1', 'A.pdf'), hit('XL1', 'N.xlsx'), hit('V1', 'V.vsdx'), hit('DOC1', 'L.docx')] }] }] });
  };
  const names = (listing) => listing.files.map((f) => [f.itemId, f.kind || 'pdf']);
  const browse = (more) => call('owner-1', { action: 'driveBrowse', ...more });
  assert.deepEqual(names(await browse()), [['PDF1', 'pdf']]);
  assert.deepEqual(names(await browse({ office: true })), [['PDF1', 'pdf'], ['XL1', 'xlsx']]);
  assert.deepEqual(names(await browse({ search: 'A' })), [['PDF1', 'pdf']]);
  assert.deepEqual(names(await browse({ search: 'A', office: true })), [['PDF1', 'pdf'], ['XL1', 'xlsx'], ['V1', 'vsdx']]);
  assert.deepEqual(asked, ['A filetype:pdf', 'A (filetype:pdf OR filetype:vsdx OR filetype:xlsx)']);
  const link = 'https://contoso.example/f/XL1';
  await rejects(browse({ folderLink: link }), 'not_pdf');
  assert.equal((await browse({ folderLink: link, office: true })).file.kind, 'xlsx');
});

test('a workbook opens with kind xlsx and is replaced only with the eTag the app read', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('XL1', { name: 'Level 2 nodes.xlsx', bytes: 'xlsx-1' });
  graph.add('PDF9', { name: 'Plan.pdf' });
  const opened = await call('owner-1', { action: 'driveOpen', kind: 'xlsx', driveId: DRIVE, itemId: 'XL1' });
  assert.equal(opened.name, 'Level 2 nodes.xlsx');
  assert.match(opened.downloadUrl, /^https:\/\/dl\.test\/XL1/);
  // A PDF is not a workbook, and a workbook is not a PDF.
  await rejects(call('owner-1', { action: 'driveOpen', kind: 'xlsx', driveId: DRIVE, itemId: 'PDF9' }), 'not_xlsx');
  await rejects(call('owner-1', { action: 'driveOpen', driveId: DRIVE, itemId: 'XL1' }), 'not_pdf');
  await rejects(call('owner-1', { action: 'driveReplace', driveId: DRIVE, itemId: 'PDF9', eTag: opened.eTag }), 'not_xlsx');

  const session = await call('owner-1', { action: 'driveReplace', driveId: DRIVE, itemId: 'XL1', eTag: opened.eTag });
  assert.match(session.uploadUrl, /^https:\/\/up\.test\/XL1\//);
  // Someone saved the workbook after the app read it: Microsoft refuses.
  graph.editAtSource('XL1', 'xlsx-by-hand');
  await rejects(call('owner-1', { action: 'driveReplace', driveId: DRIVE, itemId: 'XL1', eTag: opened.eTag }), 'conflict');
  await rejects(call('owner-1', { action: 'driveReplace', driveId: DRIVE, itemId: 'XL1', provider: 'google' }), 'msgraph_only');
  await rejects(call('nobody', { action: 'driveReplace', driveId: DRIVE, itemId: 'XL1' }), 'not_connected');
});

test('a plan PDF is replaced with kind pdf, only with the eTag the app read', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('PDF9', { name: 'Level 2 plan.pdf', bytes: 'pdf-1' });
  graph.add('XL1', { name: 'Level 2 nodes.xlsx' });
  const opened = await call('owner-1', { action: 'driveOpen', driveId: DRIVE, itemId: 'PDF9' });
  const session = await call('owner-1', { action: 'driveReplace', kind: 'pdf', driveId: DRIVE, itemId: 'PDF9', eTag: opened.eTag });
  assert.match(session.uploadUrl, /^https:\/\/up\.test\/PDF9\//);
  // Kind pdf takes only a PDF; a workbook stays a workbook.
  await rejects(call('owner-1', { action: 'driveReplace', kind: 'pdf', driveId: DRIVE, itemId: 'XL1' }), 'not_pdf');
  // Someone saved the PDF after the app read it: Microsoft refuses, unless the app saves over it.
  graph.editAtSource('PDF9', 'pdf-by-hand');
  await rejects(call('owner-1', { action: 'driveReplace', kind: 'pdf', driveId: DRIVE, itemId: 'PDF9', eTag: opened.eTag }), 'conflict');
  const over = await call('owner-1', { action: 'driveReplace', kind: 'pdf', driveId: DRIVE, itemId: 'PDF9' });
  assert.match(over.uploadUrl, /^https:\/\/up\.test\/PDF9\//);
  await rejects(call('owner-1', { action: 'driveReplace', kind: 'pdf', driveId: DRIVE, itemId: 'PDF9', provider: 'google' }), 'msgraph_only');
});

const SITE = 'contoso.sharepoint.com,11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222';

test('SharePoint discovery refreshes with Sites.Read.All and file browsing keeps its file scopes', async () => {
  const userId = 'owner-1';
  const db = fakeDb({ flags: BETA });
  const env = {
    SUPABASE_URL: 'https://unit.test',
    SHEET_SYNC_TOKEN_KEY: 'test-encryption-key',
    MS_GRAPH_CLIENT_SECRET: 'test-client-secret',
    MS_GRAPH_TOKEN_URL: 'https://login.test/token',
    MS_GRAPH_API_BASE: BASE,
  };
  db.tables.sheet_sync_connections = new Map([[userId, {
    user_id: userId,
    provider: 'msgraph',
    refresh_token_enc: await encryptToken('refresh-token', env.SHEET_SYNC_TOKEN_KEY),
  }]]);
  const fileScopes = ['offline_access', 'User.Read', 'Files.ReadWrite.All'];
  for (const [action, path, scopes] of [
    ['driveSites', '/v1.0/sites', [...fileScopes, 'Sites.Read.All']],
    ['driveSiteLibraries', '/v1.0/sites/' + SITE + '/drives', [...fileScopes, 'Sites.Read.All']],
    ['driveBrowse', '/v1.0/me/drive/root/children', fileScopes],
  ]) {
    const calls = [];
    dropAccessTokens('msgraph', userId);
    await driveAction({
      user: { id: userId },
      body: { action, siteId: SITE },
      service: db.service,
      userDb: db.userDbFor(userId),
      env,
      fetchImpl: async (url, init) => {
        calls.push(url);
        if (url === env.MS_GRAPH_TOKEN_URL) {
          const params = new URLSearchParams(init.body);
          assert.equal(params.get('grant_type'), 'refresh_token');
          assert.deepEqual(params.get('scope').split(' '), scopes);
          return Response.json({ access_token: 'graph-token', scope: scopes.join(' ') });
        }
        assert.equal(decodeURIComponent(new URL(url).pathname), path);
        assert.equal(init.headers.Authorization, 'Bearer graph-token');
        return Response.json({ value: [] });
      },
    });
    assert.equal(calls.length, 2);
  }
});

for (const action of ['driveSites', 'driveSiteLibraries']) {
  test(action + ' prompts for SharePoint consent when Graph denies access', async () => {
    const { graph, call } = setup({ flags: BETA });
    for (const [status, code] of [[403, 'accessDenied'], [400, 'insufficient_scope']]) {
      graph.fetch = async () => Response.json({ error: { code } }, { status });
      await assert.rejects(call('owner-1', { action, siteId: SITE }), {
        code: 'reconnect',
        message: 'Reconnect Microsoft to grant SharePoint site access.',
      });
    }
  });
}

test('driveSites uses the caller token and sends one encoded search parameter', async () => {
  const { graph, call } = setup({ flags: BETA });
  const queries = [];
  graph.fetch = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(pathname, '/v1.0/sites');
    assert.equal(init.headers.Authorization, 'Bearer tok-editor-1');
    queries.push([...searchParams]);
    return Response.json({ value: [{ id: SITE, displayName: 'Field Ops', name: 'Ops' }] });
  };
  for (const search of [undefined, '\n \t', ' Field \t Ops & next=/foo# ☃ ']) {
    assert.deepEqual(await call('editor-1', { action: 'driveSites', search }), {
      sites: [{ id: SITE, name: 'Field Ops' }],
    });
  }
  assert.deepEqual(queries, [[['search', '*']], [['search', '*']], [['search', 'Field Ops & next=/foo# ☃']]]);
  await rejects(call('nobody', { action: 'driveSites' }), 'not_connected');
  await rejects(call('editor-1', { action: 'driveSites', provider: 'google' }), 'msgraph_only');
});

test('driveSiteLibraries returns tokens that address each library root', async () => {
  const { graph, call } = setup({ flags: BETA });
  const paths = [];
  graph.fetch = async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer tok-owner-1');
    const path = decodeURIComponent(new URL(url).pathname);
    paths.push(path);
    if (path === '/v1.0/sites/' + SITE + '/drives') {
      return Response.json({ value: [
        { id: 'b!field', name: 'Documents', root: { id: 'ROOT1' } },
        { id: 'b!jobs', name: 'Jobs' },
      ] });
    }
    if (path === '/v1.0/drives/b!jobs/root') return Response.json({ id: 'ROOT2' });
    if (path === '/v1.0/drives/b!jobs/items/ROOT2/children') return Response.json({ value: [] });
    assert.fail('Unexpected Graph path ' + path);
  };
  for (const siteId of [undefined, 123, '', '../me', SITE + '\n', SITE + '/root', SITE + '?x=1', SITE + '#', SITE + '%2f', SITE.replace('.com', '..com')]) {
    await rejects(call('owner-1', { action: 'driveSiteLibraries', siteId }), 'bad_site_id');
  }
  assert.deepEqual(paths, []);
  const { places } = await call('owner-1', { action: 'driveSiteLibraries', siteId: SITE });
  assert.deepEqual(places, [
    { name: 'Documents', folder: '~b!field~ROOT1', kind: 'sites' },
    { name: 'Jobs', folder: '~b!jobs~ROOT2', kind: 'sites' },
  ]);
  const browsed = await call('owner-1', { action: 'driveBrowse', folder: places[1].folder });
  assert.deepEqual(browsed, { folder: places[1].folder, folders: [], places: [], files: [] });
  assert.equal(paths.at(-1), '/v1.0/drives/b!jobs/items/ROOT2/children');
});

test('driveBrowse and driveOpen handle Visio drawings with a download URL', async () => {
  const { graph, call } = setup({ flags: BETA });
  graph.add('VISIO', { name: 'Floor.VSDX' });
  graph.add('OLD', { name: 'Old.vsd' });
  graph.add('PLAN', { name: 'Plan.pdf' });
  const browse = await call('owner-1', { action: 'driveBrowse' });
  assert.deepEqual(browse.files.map(({ name, kind }) => [name, kind]), [['Floor.VSDX', 'vsdx'], ['Plan.pdf', undefined]]);
  const pasted = await call('owner-1', { action: 'driveBrowse', folderLink: 'https://contoso.example/f/VISIO' });
  assert.equal(pasted.file.kind, 'vsdx');
  for (const linkBy of ['select', 'content']) {
    graph.linkBy = linkBy;
    const opened = await call('owner-1', { action: 'driveOpen', kind: 'vsdx', driveId: DRIVE, itemId: 'VISIO' });
    assert.equal(opened.name, 'Floor.VSDX');
    assert.equal(new URL(opened.downloadUrl).pathname, '/VISIO');
  }
  await rejects(call('owner-1', { action: 'driveOpen', kind: 'vsdx', driveId: DRIVE, itemId: 'PLAN' }), 'not_vsdx');
  await rejects(call('owner-1', { action: 'driveOpen', driveId: DRIVE, itemId: 'VISIO' }), 'not_pdf');
  await rejects(call('owner-1', { action: 'driveReplace', kind: 'vsdx', driveId: DRIVE, itemId: 'VISIO' }), 'invalid_kind');
});


test('sheet-sync validates site and Visio fields before dispatching drive actions', async () => {
  const { graph } = setup({ flags: BETA });
  graph.add('VISIO', { name: 'Floor.vsdx' });
  const user = { id: 'owner-1' };
  const createClient = () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    rpc: async () => ({ data: true }),
    from: () => ({ update: () => ({ eq: () => ({ is: async () => ({}) }) }) }),
  });
  const request = (body) => handleSheetSync(new Request('https://unit.test/functions/v1/sheet-sync', {
    method: 'POST', headers: { Authorization: 'Bearer user-jwt' }, body: JSON.stringify(body),
  }), {
    env: { SUPABASE_URL: 'https://unit.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' },
    createClient,
    driveClientFor: async () => createDriveClient({
      getAccessToken: async () => 'tok-owner-1', fetch: graph.fetch, baseUrl: BASE,
    }),
  });
  for (const siteId of [SITE + '?select=id', ['root'], 123]) {
    const invalid = await request({ action: 'driveSiteLibraries', siteId });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error, 'invalid_request');
  }
  assert.deepEqual(graph.calls, []);
  const visio = await request({ action: 'driveOpen', kind: 'vsdx', driveId: DRIVE, itemId: 'VISIO' });
  assert.equal(visio.status, 200);
  assert.equal((await visio.json()).name, 'Floor.vsdx');
});

// KAL-977: a sign-in Microsoft or Google no longer honours used to stay
// "connected" in `status`, so an app that waited for "connected" after a
// reconnect stopped at once with the old, dead sign-in.
for (const [provider, action] of [['msgraph', 'driveBrowse'], ['google', 'drivePickerToken']]) {
  const env = {
    SUPABASE_URL: 'https://unit.test', SHEET_SYNC_TOKEN_KEY: 'test-encryption-key', MS_GRAPH_CLIENT_SECRET: 's', MS_GRAPH_TOKEN_URL: 'https://login.test/token', MS_GRAPH_API_BASE: BASE,
    GOOGLE_SHEETS_CLIENT_ID: '123456789012-abc.apps.googleusercontent.com', GOOGLE_SHEETS_CLIENT_SECRET: 's',
  };
  const run = async (answer, body = {}, meanwhile = null) => {
    dropAccessTokens(provider, 'owner-1');
    const db = fakeDb({ userId: 'owner-1' });
    const row = { user_id: 'owner-1', provider, refresh_token_enc: await encryptToken('old', env.SHEET_SYNC_TOKEN_KEY) };
    db.tables.sheet_sync_connections = new Map([['owner-1', row]]);
    const forgotten = [];
    let err = null;
    try {
      await driveAction({
        user: { id: 'owner-1' }, body: { action, provider, ...body }, service: db.service, userDb: db.userDbFor('owner-1'), env,
        fetchImpl: async () => { meanwhile?.(row); return answer(); },
        forgetSignIn: async (...args) => { forgotten.push(args); },
      });
    } catch (e) { err = e; }
    return { err, forgotten };
  };
  const over = () => Response.json({ error: 'invalid_grant' }, { status: 400 });

  test(`${provider}: a sign-in that has ended is forgotten, so the apps offer Connect`, async () => {
    const { err, forgotten } = await run(over);
    assert.equal(err.code, 'reconnect');
    assert.deepEqual(forgotten, [['owner-1', provider]]);
  });

  test(`${provider}: a sign-in is kept when someone connected again meanwhile, or the app's own setup is at fault`, async () => {
    assert.deepEqual((await run(over, {}, (row) => { row.refresh_token_enc = 'newer'; })).forgotten, []);
    assert.deepEqual((await run(() => Response.json({ error: 'invalid_client' }, { status: 401 }))).forgotten, []);
    assert.deepEqual((await run(() => new Response('', { status: 503 }))).forgotten, []);
  });
  if (provider === 'msgraph') {
    test('a no to the SharePoint sites permission does not end the Microsoft sign-in', async () => {
      const { err, forgotten } = await run(() => Response.json({ error: 'consent_required' }, { status: 400 }), { action: 'driveSites' });
      assert.equal(err.code, 'reconnect');
      assert.deepEqual(forgotten, []);
    });
  }
}

test('browse reads past 1,000 entries, and says so when a folder is too big to list whole', async () => {
  const folderOf = (pages) => async (url) => {
    const page = Number(new URL(url).searchParams.get('page') || 0);
    return Response.json({
      value: [{ id: `P${page}`, name: `Plan ${page}.pdf`, file: {}, size: 1, parentReference: { driveId: DRIVE } }],
      ...(page + 1 < pages ? { '@odata.nextLink': `https://graph.microsoft.com/v1.0/me/drive/root/children?page=${page + 1}` } : {}),
    });
  };
  const list = (pages) => createDriveClient({ getAccessToken: async () => 'tok', fetch: folderOf(pages), baseUrl: BASE }).browse('');
  const seven = await list(7);
  assert.equal(seven.files.length, 7);
  assert.equal(seven.more, undefined);
  const huge = await list(50);
  assert.equal(huge.files.length, 10);
  assert.equal(huge.more, true);
});

test('browse and open problems say to try again, not that Survey will; a folder you cannot save in says that', async () => {
  const { graph, call } = setup();
  const answer = async (status, body) => {
    graph.fetch = async () => Response.json({ error: { code: 'x' } }, { status });
    try { await call('owner-1', body); } catch (err) { return err.message; }
    return null;
  };
  assert.equal(await answer(500, { action: 'driveBrowse', folder: 'Plans' }), 'Microsoft could not be reached. Try again in a moment.');
  assert.equal(await answer(429, { action: 'driveOpen', driveId: DRIVE, itemId: 'A' }), 'Microsoft is busy. Try again in a moment.');
  assert.equal(await answer(403, { action: 'driveCreate', title: 'Plan.pdf', folder: placeToken('b!sp', 'LIB') }), 'You cannot save files in that OneDrive folder. Pick another folder.');
  assert.equal(await answer(404, { action: 'driveCreate', title: 'Plan.pdf', folder: placeToken('b!sp', 'LIB') }), 'That OneDrive folder was moved or deleted. Pick another folder.');
  assert.equal(await answer(507, { action: 'driveCreate', title: 'Plan.pdf', folder: placeToken('b!sp', 'LIB') }), 'There is no room left in OneDrive for this file.');
});

test('a kept Microsoft token serves the next request, and one that Microsoft refuses is renewed once (KAL-1082)', async () => {
  const db = fakeDb({ flags: BETA });
  const env = {
    SUPABASE_URL: 'https://unit.test', SHEET_SYNC_TOKEN_KEY: 'test-encryption-key', MS_GRAPH_CLIENT_SECRET: 's',
    MS_GRAPH_TOKEN_URL: 'https://login.test/token', MS_GRAPH_API_BASE: BASE,
  };
  db.tables.sheet_sync_connections = new Map([['owner-1', {
    user_id: 'owner-1', provider: 'msgraph', refresh_token_enc: await encryptToken('r', env.SHEET_SYNC_TOKEN_KEY),
  }]]);
  let signIns = 0;
  let good = 'graph-1';
  const run = (action = 'driveBrowse') => driveAction({
    user: { id: 'owner-1' }, body: { action }, service: db.service, userDb: db.userDbFor('owner-1'), env,
    fetchImpl: async (url, init) => {
      if (url === env.MS_GRAPH_TOKEN_URL) { signIns += 1; return Response.json({ access_token: good, expires_in: 3600 }); }
      if (init.headers.Authorization !== `Bearer ${good}`) return Response.json({ error: { code: 'InvalidAuthenticationToken' } }, { status: 401 });
      return Response.json({ value: [] });
    },
  });
  await Promise.all([run(), run()]);
  assert.equal(signIns, 1, 'two calls at once share one sign-in');
  await run();
  assert.equal(signIns, 1, 'the next folder does not sign in again');
  await run('driveSites');
  assert.equal(signIns, 2, 'finding sites asks for its own permission');
  good = 'graph-2';
  await run();
  assert.equal(signIns, 3, 'a refused token is renewed');
  dropAccessTokens('msgraph', 'owner-1');
  await run();
  assert.equal(signIns, 4, 'a disconnected account keeps none');
});

test('Shared with me lists what others shared, newest first, folders too (KAL-1082)', async () => {
  const { graph, call } = setup({ flags: BETA });
  const asked = [];
  let search = null;
  graph.fetch = async (url, init = {}) => {
    if (url.startsWith(`${BASE}/me?`)) return Response.json({ mail: 'pat@kalvoe.example', userPrincipalName: 'pat@kalvoe.onmicrosoft.example' });
    if (url === `${BASE}/search/query`) {
      asked.push(JSON.parse(init.body).requests[0]);
      if (search) return search();
      const from = asked.at(-1).from;
      const at = (id, name, when, more = {}) => ({ resource: { id, name, lastModifiedDateTime: when, size: 4, webUrl: `https://kalvoe.sharepoint.com/sites/Jobs/Shared%20Documents/${name}`, parentReference: { driveId: 'b!sp' }, ...more } });
      return Response.json({ value: [{ hitsContainers: [{
        hits: from ? [at('NEW', 'New.pdf', '2026-12-30T00:00:00Z'), at('OLD', 'Old.pdf', '2026-10-01T00:00:00Z')]
          : [at('OLD', 'Old.pdf', '2026-10-01T00:00:00Z'), at('DOC', 'Notes.docx', '2026-12-01T00:00:00Z'), at('XL', 'Tags.xlsx', '2026-11-01T00:00:00Z'), at('DIR', 'Site plans', '2026-11-02T00:00:00Z', { folder: {} })],
        moreResultsAvailable: !from,
      }] }] });
    }
    throw new Error(url);
  };
  const got = await call('owner-1', { action: 'driveBrowse', shared: true, office: true });
  assert.deepEqual(got.files.map((file) => file.itemId), ['NEW', 'XL', 'OLD']);
  assert.equal(got.files[0].where, 'Jobs › Shared Documents');
  assert.deepEqual(got.places, [{ name: 'Site plans', folder: placeToken('b!sp', 'DIR'), kind: 'shared' }]);
  assert.equal(got.more, undefined);
  assert.equal(asked[0].query.queryString, 'SharedWithUsersOWSUser:"pat@kalvoe.example" OR SharedWithUsersOWSUser:"pat@kalvoe.onmicrosoft.example"');
  assert.deepEqual((await call('owner-1', { action: 'driveBrowse', shared: true })).files.map((file) => file.itemId), ['NEW', 'OLD'], 'PDFs only unless asked');
  // A home account has no search service: an empty list, not an error.
  search = () => Response.json({ error: { code: 'BadRequest' } }, { status: 400 });
  assert.deepEqual((await call('owner-1', { action: 'driveBrowse', shared: true })).files, []);
  search = () => Response.json({ error: { code: 'tooManyRequests' } }, { status: 429 });
  await assert.rejects(call('owner-1', { action: 'driveBrowse', shared: true }));
});

test('.xlsm shows, and opens, only for an app that asks (KAL-1082)', async () => {
  const { graph, call } = setup({ roles: ROLES, flags: BETA });
  graph.add('MACRO', { name: 'Tags.xlsm' });
  const names = async (body) => (await call('owner-1', { action: 'driveBrowse', office: true, ...body })).files.map((file) => [file.itemId, file.kind]);
  assert.deepEqual(await names({}), []);
  assert.deepEqual(await names({ macros: true }), [['MACRO', 'xlsm']]);
  assert.equal((await call('owner-1', { action: 'driveOpen', driveId: DRIVE, itemId: 'MACRO', kind: 'xlsm' })).name, 'Tags.xlsm');
  await rejects(call('owner-1', { action: 'driveOpen', driveId: DRIVE, itemId: 'MACRO', kind: 'xlsx' }), 'not_xlsx');
});

test('a home Microsoft account hears it has no SharePoint, not to connect again (KAL-1082)', async () => {
  const { graph, call } = setup({ flags: BETA });
  let driveType = 'personal';
  graph.fetch = async (url) => (url.startsWith(`${BASE}/me/drive?`)
    ? Response.json({ driveType }) : Response.json({ error: { code: 'accessDenied' } }, { status: 403 }));
  await rejects(call('owner-1', { action: 'driveSites' }), 'personal_account');
  driveType = 'business';
  await rejects(call('owner-1', { action: 'driveSites' }), 'reconnect');
});
