// OneDrive files that save back (Nightly flag 'drive-sync-back';
// /mnt/project-files/drawboard-trial/file-model/drive-sync-back-plan.md).
//
// Drawboard opens a PDF from OneDrive or SharePoint as a "linked file": it
// keeps working on its own copy (live, like any cloud file) and writes the
// marked-up PDF back to the drive on a timer or on "Sync now". Survey does the
// same with the Microsoft sign-in the live Excel sync already keeps on the
// server (sheet_sync_connections, Files.ReadWrite.All).
//
// The PDF never passes through this server, and the Graph token never reaches
// the app:
//   driveOpen   gives the app Graph's short-lived download link for one file;
//               the app uploads it the normal way, then calls driveLink.
//   drivePush   opens a Graph upload session (If-Match: the eTag Survey last
//               saw) and gives the app its one-file upload link; the app sends
//               the built PDF straight to Microsoft, then calls drivePushed.
//   driveOpen with kind 'xlsx' and driveReplace (If-Match: the eTag the app
//               read) do the same for an Excel workbook another suite app
//               keeps in step with its own list (Walkthru's node list).
// Graph answers 412 when the drive file changed since (a conflict), 404 when
// it was moved or deleted, 403 when the person can't write to it.
// The eTag also changes on a rename, a move or a SharePoint column edit, so
// Survey keeps the cTag (content only) too: a 412 whose content is unchanged
// is no conflict, and the push goes again with the fresh eTag.
//
// Who may do what: browse / open with your own Microsoft sign-in; link, push,
// change settings: an editor or owner of the Survey document. Pushes use the
// sign-in of the person who linked the file, so a field tech with no
// Microsoft account still saves back. Unlink: the linker or the owner.
import { decryptToken, encryptToken } from '../sheetSync/tokenCrypto.js';
import { sheetSyncPublicBase } from '../sheetSync/publicBase.js';
import { msgraphAuthConfigFromEnv, refreshMsgraphToken } from '../sheetSync/msgraphAuth.js';
import { folderTarget, linkItemPath, placeToken } from '../sheetSync/providers/msgraph.js';
import { fetchWithTimeout } from '../sheetSync/providers/contract.js';
import { googleEndpoints, refreshGoogleToken } from '../sheetSync/providers/google.js';
import { accessTokenFor, dropAccessToken, tokenKeyFor } from '../sheetSync/accessTokens.js';

export const DRIVE_SYNC_FLAG = 'drive-sync-back';
export const DRIVE_ACTIONS = Object.freeze([
  'driveBrowse', 'driveOpen', 'driveLink', 'driveStatus', 'drivePush', 'drivePushed', 'driveSettings', 'driveUnlink',
  'drivePickerToken', 'driveCreate', 'driveReplace', 'driveSites', 'driveSiteLibraries', 'driveLinkedDocument',
]);
// A Google Drive file has no drive id to keep; its link row stores this.
export const GOOGLE_DRIVE_ID = 'google';
const GOOGLE_LIST_SIZE = 200;
// What each app opens from Google Drive. Google names a Visio drawing more than one way.
const GOOGLE_TYPES = Object.freeze([
  { mime: 'application/pdf' },
  { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', office: true, kind: { kind: 'xlsx' } },
  { mime: 'application/vnd.ms-excel.sheet.macroEnabled.12', office: true, macros: true, kind: { kind: 'xlsm' } },
  { mime: 'application/vnd.ms-visio.drawing', office: true, kind: { kind: 'vsdx' } },
  { mime: 'application/vnd.ms-visio.drawing.main+xml', office: true, kind: { kind: 'vsdx' } },
  { mime: 'application/vnd.visio', office: true, kind: { kind: 'vsdx' } },
]);
export const DEFAULT_SYNC_MINUTES = 5;
const REQUEST_TIMEOUT_MS = 20_000;
// A folder is read 200 entries at a time, up to this many times.
const BROWSE_PAGES = 10;
// How many files the picker's Recent list shows.
const RECENT_SIZE = 25;
// Files shared with a person: read this many at a time, up to this many times.
const SHARED_PAGE = 100;
const SHARED_PAGES = 5;
// Graph site IDs contain the SharePoint host and two GUIDs.
const GUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
export const SITE_ID = new RegExp(
  '^(?=.{1,330}$)[a-z0-9]+(?:-[a-z0-9]+)*(?:\\.[a-z0-9]+(?:-[a-z0-9]+)*)+,' + GUID + ',' + GUID + '$',
  'i',
);
const ID = /^[A-Za-z0-9!_.-]{1,200}$/;
// The app's own origin, sent so Google's upload link answers its browser.
const ORIGIN = /^(https?|capacitor):\/\/[A-Za-z0-9.:-]{1,190}$/;

export class DriveError extends Error {
  constructor(message, status = 400, code = 'drive') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// One line in the function's log: an event name and plain fields, never a
// link or a token.
const note = (event, fields = {}) => {
  try { console.log(JSON.stringify({ fn: 'sheet-sync', event, ...fields })); } catch { /* never throw */ }
};

const tokenKey = (env) => env.SHEET_SYNC_TOKEN_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
const msConfig = (env) => {
  const base = sheetSyncPublicBase(env);
  return msgraphAuthConfigFromEnv((name) => env[name], { redirectUri: `${base}/oauth/msgraph/callback` });
};

/** "Documents › Jobs" from a file's web address: where a search hit lives. */
function whereFrom(webUrl) {
  try {
    const parts = new URL(String(webUrl)).pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
    return parts.slice(0, -1).slice(-2).join(' › ') || null;
  } catch {
    return null;
  }
}

/**
 * One request with the sign-in's token. A 401 on a token kept from an earlier
 * request may only mean that one is over (the password changed since): the
 * request goes once more with a new one. `renew` answers null when the token
 * was new already.
 */
async function sendSigned(send, getAccessToken, renew) {
  const response = await send(await getAccessToken());
  if (response.status !== 401 || !renew) return response;
  const token = await renew();
  if (!token) return response;
  try { await response.body?.cancel?.(); } catch { /* nothing to drop */ }
  return send(token);
}

/** A small Graph client for drive files. `getAccessToken` gives a fresh token. */
export function createDriveClient({ getAccessToken, renew = null, fetch: fetchImpl = globalThis.fetch, baseUrl }) {
  async function call(method, path, { headers = {}, body } = {}) {
    const response = await sendSigned((token) => fetchWithTimeout(fetchImpl, `${baseUrl}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }, REQUEST_TIMEOUT_MS), getAccessToken, renew);
    const text = await response.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
    if (!response.ok) {
      const err = new Error(parsed?.error?.message || `Microsoft answered ${response.status}`);
      err.status = response.status;
      err.graphCode = parsed?.error?.code || null;
      if (response.status === 401) err.code = 'reconnect';
      throw err;
    }
    return parsed;
  }
  const itemPath = (driveId, itemId) => `drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}`;
  const SELECT = 'id,name,eTag,cTag,size,webUrl,file,folder,parentReference,lastModifiedDateTime,lastModifiedBy';
  async function collection(path) {
    const values = [];
    const prefix = baseUrl + '/';
    for (let page = 0; path && page < 5; page += 1) {
      const result = await call('GET', path);
      values.push(...(result?.value || []));
      const next = result?.['@odata.nextLink'];
      path = typeof next === 'string' && next.startsWith(prefix) ? next.slice(prefix.length) : null;
    }
    return values;
  }

  return {
    async sites(search = '') {
      const query = search.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
      const sites = await collection('sites?' + new URLSearchParams({ search: query || '*' }));
      return sites.filter((site) => typeof site?.id === 'string' && SITE_ID.test(site.id))
        .map((site) => ({ id: site.id, name: site.displayName || site.name || site.id }));
    },
    async siteLibraries(siteId) {
      if (typeof siteId !== 'string' || !SITE_ID.test(siteId)) {
        throw new DriveError('Choose a valid SharePoint site.', 400, 'bad_site_id');
      }
      const libraries = await collection('sites/' + encodeURIComponent(siteId) + '/drives?$expand=root');
      const named = libraries.filter((library) => library?.id && library.name);
      // Asked all at once: a site can have a dozen libraries.
      const roots = await Promise.all(named.map((library) => library.root || call('GET', 'drives/' + encodeURIComponent(library.id) + '/root?$select=id')));
      const places = [];
      for (const [index, library] of named.entries()) {
        const root = roots[index];
        if (!root?.id) continue;
        const folder = placeToken(library.id, root.id);
        if (folderTarget(folder).driveId) places.push({ name: library.name, folder, kind: 'sites' });
      }
      return places;
    },
    // `office`: Excel workbooks too, for an app that opens them (Walkthru).
    async browse(folder = '', { office = false, macros = false } = {}) {
      const target = folderTarget(folder);
      const sub = target.sub ? `${target.base}:/${target.sub.split('/').map(encodeURIComponent).join('/')}:` : target.base;
      let next = `${sub}/children?$select=${SELECT},remoteItem&$top=200`;
      const folders = [];
      const places = [];
      const files = [];
      for (let page = 0; next && page < BROWSE_PAGES; page += 1) {
        const res = await call('GET', next);
        for (const it of res?.value || []) {
          if (it?.folder) folders.push(String(it.name));
          else if (it?.remoteItem?.folder && it.remoteItem.id && it.remoteItem.parentReference?.driveId) {
            places.push({ name: String(it.name), folder: placeToken(it.remoteItem.parentReference.driveId, it.remoteItem.id) });
          } else if (isPdfFile(it) || isVisioFile(it) || (office && isWorkbook(it, macros))) {
            files.push({
              name: String(it.name),
              ...kindOf(it),
              driveId: String(it.parentReference?.driveId || ''),
              itemId: String(it.id),
              size: Number(it.size) || 0,
              modifiedAt: it.lastModifiedDateTime || null,
            });
          }
        }
        const link = res?.['@odata.nextLink'];
        next = link ? link.replace(/^https?:\/\/[^/]+\/v1\.0\//, '') : null;
      }
      const byName = (a, b) => String(a.name ?? a).localeCompare(String(b.name ?? b));
      folders.sort(byName);
      places.sort(byName);
      files.sort(byName);
      // `more`: a folder too big to list whole, so the picker can say so.
      return { folders, places, files, ...(next ? { more: true } : {}) };
    },
    // PDFs anywhere the sign-in reaches: its OneDrive, SharePoint and Teams
    // libraries, and files others shared with it. Works with
    // Files.ReadWrite.All, including for a guest with no OneDrive. Personal Microsoft accounts have no search
    // service: their own OneDrive's search answers instead.
    // `recent`: the newest PDFs first (Microsoft retired drive/recent in
    // November 2026, so Search sorted by last change stands in for it).
    // `office`: Visio drawings and Excel workbooks too.
    async search(text, { recent = false, office = false, macros = false } = {}) {
      const endings = office ? ['pdf', 'vsdx', 'xlsx', ...(macros ? ['xlsm'] : [])] : ['pdf'];
      const wanted = new RegExp(`\\.(${endings.join('|')})$`, 'i');
      const types = office ? `(${endings.map((ending) => `filetype:${ending}`).join(' OR ')})` : 'filetype:pdf';
      const words = String(text || '').replace(/[():"*\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
      const files = [];
      const add = (it) => {
        if (!it?.id || !wanted.test(String(it.name || '')) || it.folder) return;
        if (files.some((f) => f.itemId === String(it.id))) return;
        files.push({
          name: String(it.name),
          ...kindOf(it),
          driveId: String(it.parentReference?.driveId || ''),
          itemId: String(it.id),
          size: Number(it.size) || 0,
          modifiedAt: it.lastModifiedDateTime || null,
          where: whereFrom(it.webUrl),
        });
      };
      const ask = (sorted) => call('POST', 'search/query', {
        body: { requests: [{
          entityTypes: ['driveItem'],
          query: { queryString: `${words ? `${words} ` : ''}${types}` },
          from: 0,
          size: recent ? RECENT_SIZE : 50,
          fields: ['id', 'name', 'size', 'webUrl', 'parentReference', 'lastModifiedDateTime'],
          ...(sorted ? { sortProperties: [{ name: 'lastModifiedDateTime', isDescending: true }] } : {}),
        }] },
      });
      try {
        let res;
        try { res = await ask(recent); } catch (err) {
          // A tenant whose search refuses a sort still gets the list.
          if (!recent || Number(err?.status) !== 400) throw err;
          res = await ask(false);
        }
        for (const box of res?.value?.[0]?.hitsContainers || []) for (const hit of box?.hits || []) add(hit?.resource);
        if (recent) files.sort((a, b) => String(b.modifiedAt || '').localeCompare(String(a.modifiedAt || '')));
      } catch (err) {
        if (Number(err?.status) === 401 || ![400, 403, 404, 501].includes(Number(err?.status))) throw err;
        if (!words) throw err;
        const res = await call('GET', `me/drive/root/search(q='${encodeURIComponent(words.replace(/'/g, "''"))}')?$select=${SELECT}&$top=50`);
        for (const it of res?.value || []) add(it);
      }
      return { files };
    },
    // What others shared with this person, newest first. Microsoft retired
    // drive/sharedWithMe in November 2026; Search knows each file's people. An
    // account with no search service (a home one) gets an empty list.
    async shared({ office = false, macros = false } = {}) {
      const { mail, userPrincipalName } = await call('GET', 'me?$select=mail,userPrincipalName');
      const addresses = [...new Set([mail, userPrincipalName].filter((value) => /^[^\s"\\@]+@[^\s"\\@]+$/.test(value || '')))];
      const wanted = (it) => isPdfFile(it) || (office && (isVisioFile(it) || isWorkbook(it, macros)));
      const files = [];
      const places = [];
      if (!addresses.length) return { folders: [], places, files };
      const seen = new Set();
      let more = false;
      for (let page = 0; page < SHARED_PAGES; page += 1) {
        let res;
        try {
          res = await call('POST', 'search/query', { body: { requests: [{
            entityTypes: ['driveItem'],
            query: { queryString: addresses.map((address) => `SharedWithUsersOWSUser:"${address}"`).join(' OR ') },
            from: page * SHARED_PAGE,
            size: SHARED_PAGE,
          }] } });
        } catch (err) {
          if (![400, 403, 404, 501].includes(Number(err?.status))) throw err;
          break;
        }
        const boxes = res?.value?.[0]?.hitsContainers || [];
        for (const it of boxes.flatMap((box) => box?.hits || []).map((hit) => hit?.resource)) {
          const driveId = String(it?.parentReference?.driveId || '');
          const id = `${driveId}/${it?.id}`;
          if (!it?.id || !driveId || seen.has(id)) continue;
          seen.add(id);
          if (it.folder) places.push({ name: String(it.name), folder: placeToken(driveId, it.id), kind: 'shared' });
          // Search leaves out `file` on some hits; the name says what it is.
          else if (wanted({ ...it, file: it.file || {} })) {
            files.push({
              name: String(it.name), ...kindOf(it), driveId, itemId: String(it.id), size: Number(it.size) || 0,
              modifiedAt: it.lastModifiedDateTime || null, where: whereFrom(it.webUrl),
            });
          }
        }
        more = boxes.some((box) => box?.moreResultsAvailable);
        if (!more) break;
      }
      files.sort((a, b) => String(b.modifiedAt || '').localeCompare(String(a.modifiedAt || '')));
      places.sort((a, b) => a.name.localeCompare(b.name));
      return { folders: [], places, files, ...(more ? { more: true } : {}) };
    },
    async driveType() {
      return (await call('GET', 'me/drive?$select=driveType'))?.driveType || null;
    },
    async resolveLink(url) {
      return call('GET', `${linkItemPath(url)}?$select=${SELECT}`);
    },
    async item(driveId, itemId) {
      return call('GET', `${itemPath(driveId, itemId)}?$select=${SELECT},@microsoft.graph.downloadUrl`);
    },
    // The short download link, when item() came back without one. A work
    // account's OneDrive can leave it out of a $select answer (seen live on a
    // Microsoft 365 Business tenant, 2026-11-16). Ask for the whole item, then
    // for the file itself: Graph answers that with a redirect to the same
    // kind of link. Resolves { url, by } or throws with Graph's status.
    async downloadLink(driveId, itemId) {
      let whole = null;
      try { whole = await call('GET', itemPath(driveId, itemId)); } catch (err) {
        if ([401, 403, 404, 410, 429, 503].includes(Number(err?.status))) throw err;
      }
      if (whole?.['@microsoft.graph.downloadUrl']) return { url: whole['@microsoft.graph.downloadUrl'], by: 'item' };
      const token = await getAccessToken();
      const response = await fetchWithTimeout(fetchImpl, `${baseUrl}/${itemPath(driveId, itemId)}/content`, {
        method: 'GET', headers: { Authorization: `Bearer ${token}` }, redirect: 'manual',
      }, REQUEST_TIMEOUT_MS);
      const where = response.headers?.get?.('location') || null;
      try { await response.body?.cancel?.(); } catch { /* nothing to drop */ }
      if (response.status >= 300 && response.status < 400 && /^https:\/\//i.test(String(where))) return { url: where, by: 'content' };
      const err = new Error(`Microsoft answered ${response.status} with no download link`);
      err.status = response.ok ? 502 : response.status;
      err.answered = response.status;
      if (response.status === 401) err.code = 'reconnect';
      throw err;
    },
    // A new file in `folder` ("" = the drive's top, "A/B", or a shared place
    // token): an upload link the app sends the bytes to. A same-named file is
    // kept and Microsoft adds " 1" to the new one ('rename'), refused ('fail')
    // or written over ('replace').
    async newFileSession(folder, name, taken = 'rename') {
      const target = folderTarget(folder);
      const parts = [...String(target.sub || '').split('/').filter(Boolean), name].map(encodeURIComponent).join('/');
      return call('POST', `${target.base}:/${parts}:/createUploadSession`, {
        body: { item: { '@microsoft.graph.conflictBehavior': taken } },
      });
    },
    async uploadSession(driveId, itemId, { ifMatch = null } = {}) {
      return call('POST', `${itemPath(driveId, itemId)}/createUploadSession`, {
        headers: ifMatch ? { 'If-Match': ifMatch } : {},
        body: { item: { '@microsoft.graph.conflictBehavior': 'replace' } },
      });
    },
  };
}

// ---- Google Drive -------------------------------------------------------------
//
// Same model as OneDrive, through the Google sign-in the live Sheets sync keeps
// (sheet_sync_connections, drive.file scope only). drive.file reaches only
// files the person picked with Survey, so the app shows Google's own Picker
// (drivePickerToken gives it a short-lived token of that sign-in, which can
// reach nothing the person did not pick). Google has no short download link,
// so driveOpen hands the app the file's address and that same kind of token.
// A push checks the file's head revision (Drive v3 takes no If-Match), then
// opens a resumable upload the app sends the PDF to (Origin set, so Google
// answers the app's browser with CORS).

/** A Drive v3 client. Items come back in the Graph shape the actions use. */
export function createGoogleDriveClient({ getAccessToken, renew = null, fetch: fetchImpl = globalThis.fetch, baseUrl = 'https://www.googleapis.com' }) {
  const base = String(baseUrl).replace(/\/$/, '');
  const FIELDS = 'id,name,mimeType,size,headRevisionId,sha256Checksum,modifiedTime,webViewLink,trashed,capabilities(canEdit),lastModifyingUser(displayName)';
  async function call(method, url, { headers = {}, body } = {}) {
    const response = await sendSigned((token) => fetchWithTimeout(fetchImpl, url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json; charset=UTF-8' } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }, REQUEST_TIMEOUT_MS), getAccessToken, renew);
    const text = await response.text();
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
    if (!response.ok) {
      const reason = parsed?.error?.errors?.[0]?.reason || parsed?.error?.status || null;
      const err = new Error(parsed?.error?.message || `Google answered ${response.status}`);
      // Google says "slow down" with a 403 too.
      err.status = response.status === 403 && /rateLimit/i.test(String(reason)) ? 429 : response.status;
      err.graphCode = reason;
      if (response.status === 401) err.code = 'reconnect';
      throw err;
    }
    return { parsed, response };
  }
  const fileUrl = (fileId) => `${base}/drive/v3/files/${encodeURIComponent(fileId)}`;
  // The files this sign-in lets the suite see (drive.file): the ones its apps
  // made or the person picked. Newest first, or by name.
  const list = async (text, { office = false, macros = false } = {}) => {
    const words = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const types = GOOGLE_TYPES.filter((type) => !type.office || (type.macros ? macros : office)).map((type) => `mimeType = '${type.mime}'`);
    const q = [`trashed = false and (${types.join(' or ')})`];
    if (words) q.push(`name contains '${words.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`);
    const { parsed } = await call('GET', `${base}/drive/v3/files?${new URLSearchParams({
      q: q.join(' and '), fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime)', orderBy: 'modifiedTime desc',
      includeItemsFromAllDrives: 'true', supportsAllDrives: 'true', pageSize: String(GOOGLE_LIST_SIZE),
    })}`);
    return {
      files: (parsed?.files || []).map((f) => ({
        name: String(f.name), ...(GOOGLE_TYPES.find((type) => type.mime === f.mimeType)?.kind || {}),
        driveId: GOOGLE_DRIVE_ID, itemId: String(f.id), size: Number(f.size) || 0, modifiedAt: f.modifiedTime || null,
      })),
      ...(parsed?.nextPageToken ? { more: true } : {}),
    };
  };
  const file = async (fileId) => {
    const { parsed: f } = await call('GET', `${fileUrl(fileId)}?supportsAllDrives=true&fields=${encodeURIComponent(FIELDS)}`);
    // A file in the bin is gone, as Drawboard treats it.
    if (!f || f.trashed) throw Object.assign(new Error('Google Drive file is in the bin'), { status: 404 });
    return {
      id: String(f.id),
      name: String(f.name || ''),
      eTag: f.headRevisionId || null,
      // The content's SHA-256: lets a late confirm tell Survey's own upload
      // (the app sends the same hash) from a later change in Drive.
      sha256: typeof f.sha256Checksum === 'string' ? f.sha256Checksum.toLowerCase() : null,
      size: Number(f.size) || 0,
      webUrl: f.webViewLink || null,
      file: { mimeType: f.mimeType || '' },
      isPdf: f.mimeType === 'application/pdf' || /\.pdf$/i.test(String(f.name || '')),
      canEdit: f.capabilities?.canEdit !== false,
      lastModifiedDateTime: f.modifiedTime || null,
      lastModifiedBy: { user: { displayName: f.lastModifyingUser?.displayName || null } },
      parentReference: { driveId: GOOGLE_DRIVE_ID },
      downloadUrl: `${fileUrl(fileId)}?alt=media&supportsAllDrives=true`,
    };
  };
  return {
    provider: 'google',
    accessToken: () => getAccessToken(),
    list,
    item: (_driveId, itemId) => file(itemId),
    async uploadSession(_driveId, itemId, { ifMatch = null, origin = null } = {}) {
      const it = await file(itemId);
      if (ifMatch && it.eTag && it.eTag !== ifMatch) throw Object.assign(new Error('changed in Google Drive'), { status: 412 });
      if (!it.canEdit) throw Object.assign(new Error('read only'), { status: 403 });
      const { response } = await call('PATCH', `${base}/upload/drive/v3/files/${encodeURIComponent(itemId)}?uploadType=resumable&supportsAllDrives=true&fields=id,headRevisionId`, {
        headers: { 'X-Upload-Content-Type': 'application/pdf', ...(origin ? { Origin: origin } : {}) },
        body: {},
      });
      return { uploadUrl: response.headers.get('location') || null, expirationDateTime: null };
    },
  };
}

// The Picker's app id is the Cloud project number, the first part of an OAuth
// client id ("123456789012-abc.apps.googleusercontent.com").
export function googleProjectNumber(env = {}) {
  if (/^\d{6,20}$/.test(String(env.GOOGLE_CLOUD_PROJECT_NUMBER || ''))) return String(env.GOOGLE_CLOUD_PROJECT_NUMBER);
  const m = /^(\d{6,20})-/.exec(String(env.GOOGLE_SHEETS_CLIENT_ID || ''));
  return m ? m[1] : null;
}

// The provider refused the kept sign-in for good (access taken back, password
// changed, unused for months): the function forgets it, so `status` stops
// calling it connected and the apps offer Connect. Not when the row changed
// since it was read: someone connected again meanwhile, and that one is good.
async function signInOver(ctx, userId, provider, triedTokenEnc) {
  if (!ctx.forgetSignIn) return;
  try {
    const { data: now } = await ctx.service.from('sheet_sync_connections')
      .select('refresh_token_enc').eq('user_id', userId).eq('provider', provider).maybeSingle();
    if (now && now.refresh_token_enc === triedTokenEnc) await ctx.forgetSignIn(userId, provider);
  } catch { /* the person still hears the sign-in has ended */ }
}

// `getAccessToken` and `renew` for a client, over the tokens this server
// instance keeps between requests: going from one folder to the next is one
// call to the drive, not a sign-in and then the call.
function tokensFor(key, refresh) {
  let kept = false;
  const getAccessToken = async () => {
    const got = await accessTokenFor(key, refresh);
    kept = got.kept;
    return got.accessToken;
  };
  const renew = async () => {
    if (!kept) return null;
    dropAccessToken(key);
    return getAccessToken();
  };
  return { getAccessToken, renew };
}

async function googleClientFor(ctx, userId) {
  const env = ctx.env || {};
  const clientId = env.GOOGLE_SHEETS_CLIENT_ID;
  const clientSecret = env.GOOGLE_SHEETS_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new DriveError('Google Drive is not set up on this server yet.', 503, 'not_configured');
  const endpoints = googleEndpoints(env);
  const { data: row } = await ctx.service.from('sheet_sync_connections')
    .select('refresh_token_enc').eq('user_id', userId).eq('provider', 'google').maybeSingle();
  if (!row) throw new DriveError('Connect Google first.', 409, 'not_connected');
  const refreshToken = await decryptToken(row.refresh_token_enc, tokenKey(env));
  const tokens = tokensFor(tokenKeyFor('google', userId, row.refresh_token_enc), async () => {
    try {
      return await refreshGoogleToken({ endpoints, clientId, clientSecret, refreshToken, fetchImpl: ctx.fetchImpl });
    } catch (err) {
      if (err?.code === 'reconnect') await signInOver(ctx, userId, 'google', row.refresh_token_enc);
      if (err?.code === 'reconnect' || Number(err?.status) === 401) throw new DriveError('The Google sign-in has ended. Connect Google again.', 401, 'reconnect');
      throw err;
    }
  });
  return createGoogleDriveClient({ ...tokens, fetch: ctx.fetchImpl, baseUrl: endpoints.drive });
}

const providerOf = (value) => (value === 'google' ? 'google' : 'msgraph');
const placeName = (provider) => (provider === 'google' ? 'Google Drive' : 'OneDrive');
const companyName = (provider) => (provider === 'google' ? 'Google' : 'Microsoft');

/** A drive client signed in as `userId`: Graph (default) or Google Drive. */
async function driveClientFor(ctx, userId, provider = 'msgraph') {
  if (ctx.driveClientFor) return ctx.driveClientFor(userId, provider);
  if (provider === 'google') return googleClientFor(ctx, userId);
  const ms = msConfig(ctx.env);
  if (!ms) throw new DriveError('Microsoft 365 is not set up on this server yet.', 503, 'not_configured');
  const { data: row } = await ctx.service.from('sheet_sync_connections')
    .select('refresh_token_enc, account_email').eq('user_id', userId).eq('provider', 'msgraph').maybeSingle();
  if (!row) throw new DriveError('Connect Microsoft first.', 409, 'not_connected');
  let kept = row.refresh_token_enc;
  let refreshToken = await decryptToken(kept, tokenKey(ctx.env));
  // Finding SharePoint sites asks for one more permission. A no to that is
  // not the end of the sign-in.
  const siteSearch = ['driveSites', 'driveSiteLibraries'].includes(ctx.body.action);
  // By account, not by refresh token: Microsoft hands out a new one each time.
  const key = tokenKeyFor('msgraph', userId, `${row.account_email || ''}${siteSearch ? ' sites' : ''}`);
  const tokens = tokensFor(key, async () => {
    let access;
    try {
      access = await refreshMsgraphToken(ms, refreshToken, {
        fetch: ctx.fetchImpl, siteSearch,
      });
    } catch (err) {
      if (err?.code === 'reconnect' && !siteSearch) await signInOver(ctx, userId, 'msgraph', kept);
      if (Number(err?.status) === 400 || Number(err?.status) === 401) throw new DriveError('The Microsoft sign-in has ended. Connect Microsoft again.', 401, 'reconnect');
      throw err;
    }
    if (access.refreshToken && access.refreshToken !== refreshToken) {
      refreshToken = access.refreshToken;
      kept = await encryptToken(refreshToken, tokenKey(ctx.env));
      await ctx.service.from('sheet_sync_connections')
        .update({ refresh_token_enc: kept, updated_at: new Date().toISOString() })
        .eq('user_id', userId).eq('provider', 'msgraph');
    }
    return access;
  });
  return createDriveClient({ ...tokens, fetch: ctx.fetchImpl, baseUrl: ms.graphBase });
}

// Only a Survey document that saves back to its drive file (driveLink) is
// still in beta. Opening, browsing and saving plain files are on for every
// signed-in account (KAL-916): Walkthru's stable OneDrive and Google Drive and
// Plot's Google Drive ride these actions, so a Nightly-only gate here refused
// everyone who was not a tester.
async function requireBeta(ctx) {
  const [{ data: flags }, { data: nightly }] = await Promise.all([
    ctx.userDb.rpc('get_my_feature_flags'),
    ctx.userDb.rpc('can_use_nightly'),
  ]);
  if (flags?.[DRIVE_SYNC_FLAG] === true || nightly === true) return;
  throw new DriveError('Drive files that save back are in beta on Survey Nightly.', 403, 'beta');
}

async function roleOf(ctx, documentId) {
  if (!documentId) throw new DriveError('Say which document.', 400, 'missing_document');
  const { data, error } = await ctx.userDb.rpc('get_my_document_role', { doc_id: documentId });
  if (error) throw new DriveError('Could not check your access to this document.', 500, 'role');
  return data || null;
}

async function requireEditor(ctx, documentId) {
  const role = await roleOf(ctx, documentId);
  if (role !== 'owner' && role !== 'editor') throw new DriveError('Only editors of this document can save it back to its drive.', 403, 'not_editor');
  return role;
}

async function linkRow(ctx, documentId) {
  const { data } = await ctx.service.from('document_drive_links').select('*').eq('document_id', documentId).maybeSingle();
  return data || null;
}

const publicLink = (row) => (row ? {
  provider: row.provider,
  name: row.name,
  webUrl: row.web_url,
  syncMinutes: row.sync_minutes,
  syncOff: row.sync_off,
  lastPushedAt: row.last_pushed_at,
  lastPushedSha: row.last_pushed_sha,
  lastError: row.last_error,
  linkedBy: row.linked_by,
} : null);

function graphProblem(err, { where = 'push', provider = 'msgraph' } = {}) {
  if (err instanceof DriveError) return err;
  const status = Number(err?.status);
  const place = placeName(provider);
  const company = companyName(provider);
  if (err?.code === 'reconnect' || status === 401) return new DriveError(`The ${company} sign-in used for this file has ended. Connect ${company} again.`, 401, 'reconnect');
  if (status === 412) return new DriveError(`Someone changed this file in ${place} since Survey last saved it.`, 409, 'conflict');
  // OneDrive answers 507; Google Drive a 403 that is not about access.
  if (status === 507 || /^(insufficientStorage|quotaLimitReached|storageQuotaExceeded)$/i.test(String(err?.graphCode))) return new DriveError(`There is no room left in ${place} for this file.`, 507, 'full');
  // Making a new file in a folder the person picked: there is no file yet.
  if (where === 'create' && (status === 404 || status === 410)) return new DriveError(`That ${place} folder was moved or deleted. Pick another folder.`, 404, 'gone');
  if (where === 'create' && status === 403) return new DriveError(`You cannot save files in that ${place} folder. Pick another folder.`, 403, 'read_only');
  if (status === 404 || status === 410) return new DriveError(`The ${place} file was moved or deleted.`, 404, 'gone');
  if (status === 403) return new DriveError(where === 'push' ? `You can open this ${place} file but not change it.` : `You do not have access to that ${place} file.`, 403, 'read_only');
  // Only saving back runs again on its own; a picker or a new save does not.
  const again = where === 'push' || where === 'status';
  if (status === 423) return new DriveError(`The file is open or checked out in ${place}. ${again ? 'Survey will try again.' : 'Close it there, then try again.'}`, 423, 'locked');
  if (!again && (status === 429 || status === 503)) return new DriveError(`${company} is busy. Try again in a moment.`, 429, 'busy');
  if (!again) return new DriveError(`${company} could not be reached. Try again in a moment.`, 502, 'graph');
  if (status === 429 || status === 503) return new DriveError(`${company} asked Survey to slow down. It will try again.`, 429, 'busy');
  return new DriveError(`${company} could not be reached. Survey will try again.`, 502, 'graph');
}

// An account with no OneDrive of its own (a guest, or no OneDrive licence):
// Graph answers 403 notAllowed (provisioningNotAllowed), 401 accessDenied or
// 404 at the top of "my drive". It can still open SharePoint or Teams links.
function noOwnDrive(err, folder) {
  if (folderTarget(folder).driveId) return false;
  const status = Number(err?.status);
  const graphCode = String(err?.graphCode || '');
  if (status === 401) return Boolean(graphCode) && !/token/i.test(graphCode);
  return status === 403 || (status === 404 && !folder);
}

async function discoverSites(ctx) {
  const { action, provider, search, siteId } = ctx.body;
  if (provider === 'google') throw new DriveError('SharePoint sites work with Microsoft only.', 400, 'msgraph_only');
  if (action === 'driveSiteLibraries' && (typeof siteId !== 'string' || !SITE_ID.test(siteId))) {
    throw new DriveError('Choose a valid SharePoint site.', 400, 'bad_site_id');
  }
  const client = await driveClientFor(ctx, ctx.user.id);
  try {
    if (action === 'driveSites') return { sites: await client.sites(search) };
    return { places: await client.siteLibraries(siteId) };
  } catch (err) {
    if ([401, 403].includes(Number(err?.status)) || err?.code === 'reconnect'
      || /insufficient[ _-]?scope|invalid_scope|consent_required|Sites\.Read\.All/i.test(
        [err?.code, err?.graphCode, err?.message].join(' '),
      )) {
      // A home account has no SharePoint, and connecting again would not give it one.
      if (await driveTypeOf(ctx) === 'personal') throw new DriveError('SharePoint comes with a work or school Microsoft account.', 409, 'personal_account');
      throw new DriveError('Reconnect Microsoft to grant SharePoint site access.', 401, 'reconnect');
    }
    throw graphProblem(err, { where: 'browse' });
  }
}

/** 'personal' for a home Microsoft account, else null. Only asking: a no here never ends the sign-in. */
async function driveTypeOf(ctx) {
  try {
    const client = await driveClientFor({ ...ctx, forgetSignIn: null, body: { action: 'driveBrowse' } }, ctx.user.id);
    return await client.driveType();
  } catch { return null; }
}

async function browse(ctx) {
  const office = ctx.body.office === true;
  const macros = office && ctx.body.macros === true;
  if (providerOf(ctx.body.provider) === 'google') {
    const google = await driveClientFor(ctx, ctx.user.id, 'google');
    try { return { provider: 'google', ...(await google.list(ctx.body.search, { office, macros })) }; } catch (err) { throw graphProblem(err, { where: 'browse', provider: 'google' }); }
  }
  const client = await driveClientFor(ctx, ctx.user.id);
  let folder = String(ctx.body.folder || '');
  if (ctx.body.shared === true) {
    try { return { shared: true, ...(await client.shared({ office, macros })) }; } catch (err) { throw graphProblem(err, { where: 'browse' }); }
  }
  if (typeof ctx.body.search === 'string') {
    const recent = ctx.body.recent === true && !ctx.body.search.trim();
    try { return { search: ctx.body.search.trim(), ...(recent ? { recent: true } : {}), ...(await client.search(ctx.body.search, { recent, office, macros })) }; } catch (err) { throw graphProblem(err, { where: 'browse' }); }
  }
  try {
    let name;
    const pasted = String(ctx.body.folderLink || '').trim();
    if (pasted) {
      if (!/^https:\/\/\S+$/i.test(pasted)) throw new DriveError('Paste the whole link, the one that starts with https.', 400, 'bad_link');
      let it;
      try { it = await client.resolveLink(pasted); } catch (err) {
        if ([400, 403, 404].includes(Number(err?.status))) throw new DriveError('Survey could not open that link with your Microsoft sign-in.', 400, 'bad_link');
        throw err;
      }
      if (it?.file) {
        if (!isVisioFile(it) && !isPdfFile(it) && !(office && isWorkbook(it, macros))) throw new DriveError(office ? 'That link is to a file that is not a PDF, Visio or Excel file.' : 'That link is to a file that is not a PDF.', 400, 'not_pdf');
        return { file: { ...kindOf(it), name: String(it.name), driveId: String(it.parentReference?.driveId || ''), itemId: String(it.id), size: Number(it.size) || 0 } };
      }
      folder = placeToken(it.parentReference?.driveId, it.id);
      name = String(it.name || 'Folder');
    }
    const listed = await client.browse(folder, { office, macros });
    return { folder, ...(name ? { name } : {}), ...listed };
  } catch (err) {
    if (!(err instanceof DriveError) && noOwnDrive(err, folder)) {
      throw new DriveError('Your Microsoft account has no OneDrive. Paste a SharePoint or Teams link below.', 409, 'no_onedrive');
    }
    if (Number(err?.status) === 404) return { folder, folders: [], places: [], files: [] };
    throw graphProblem(err, { where: 'browse' });
  }
}

function needIds(body) {
  const provider = providerOf(body.provider);
  const driveId = provider === 'google' ? GOOGLE_DRIVE_ID : String(body.driveId || '');
  const itemId = String(body.itemId || '');
  if (!ID.test(driveId) || !ID.test(itemId)) throw new DriveError(`Say which ${placeName(provider)} file.`, 400, 'missing_file');
  return { driveId, itemId, provider };
}

/** Google only: a short-lived token and app id for Google's Picker in the app. */
async function pickerToken(ctx) {
  const appId = googleProjectNumber(ctx.env || {});
  const client = await driveClientFor(ctx, ctx.user.id, 'google');
  let accessToken;
  try { accessToken = await client.accessToken(); } catch (err) { throw graphProblem(err, { where: 'open', provider: 'google' }); }
  return { accessToken, appId };
}

/**
 * The live document already linked to this drive file that the caller can
 * open, or null. Opening the same OneDrive file again opens it instead of
 * adding a copy. The drive and item ids are hidden from the browser, so the
 * link is found here; the document read runs as the caller, so it only finds
 * documents they can see. Archived or replaced ones don't count; newest link wins.
 */
async function linkedDocument(ctx) {
  await requireBeta(ctx);
  const { driveId, itemId, provider } = needIds(ctx.body);
  const { data: links, error } = await ctx.service.from('document_drive_links')
    .select('document_id, updated_at')
    .eq('provider', provider)
    .eq('drive_id', driveId)
    .eq('item_id', itemId)
    .order('updated_at', { ascending: false })
    .limit(10);
  if (error) throw new DriveError('Could not check for a linked document.', 500, 'db');
  const ids = (links || []).map((row) => row.document_id).filter(Boolean);
  if (!ids.length) return { document: null };
  const { data: docs, error: docError } = await ctx.userDb.from('documents')
    .select('id, name, file_path, content_sha256, archived, project_id, user_id, created_at, superseded_by')
    .in('id', ids)
    .eq('archived', false)
    .is('superseded_by', null);
  if (docError) throw new DriveError('Could not check for a linked document.', 500, 'db');
  const document = ids.map((id) => (docs || []).find((row) => row.id === id)).find(Boolean) || null;
  return { document };
}

async function open(ctx) {
  const { driveId, itemId, provider } = needIds(ctx.body);
  const client = await driveClientFor(ctx, ctx.user.id, provider);
  let it;
  try { it = await client.item(driveId, itemId); } catch (err) { throw graphProblem(err, { where: 'open', provider }); }
  // kind 'xlsx': a workbook another suite app keeps in step with its own
  // list (Walkthru's node list), OneDrive only.
  if (ctx.body.kind === 'xlsx' || ctx.body.kind === 'xlsm') {
    if (provider === 'google') throw new DriveError('Excel workbooks work with OneDrive only.', 400, 'msgraph_only');
    if (!isWorkbook(it, ctx.body.kind === 'xlsm')) throw new DriveError('That OneDrive file is not an Excel workbook.', 400, 'not_xlsx');
  } else if (ctx.body.kind === 'vsdx') {
    if (provider === 'google') throw new DriveError('Visio files work with Microsoft only.', 400, 'msgraph_only');
    if (!isVisioFile(it)) throw new DriveError('That OneDrive file is not a Visio drawing.', 400, 'not_vsdx');
  } else {
    const isPdf = provider === 'google' ? it?.isPdf : (it?.file && /\.pdf$/i.test(String(it.name || '')));
    if (!isPdf) throw new DriveError(`That ${placeName(provider)} file is not a PDF.`, 400, 'not_pdf');
  }
  let downloadUrl = provider === 'google' ? it.downloadUrl : it['@microsoft.graph.downloadUrl'];
  if (!downloadUrl && provider !== 'google') {
    try {
      const link = await client.downloadLink(driveId, itemId);
      downloadUrl = link.url;
      note('download_link_fallback', { by: link.by });
    } catch (err) {
      note('download_link_missing', { status: Number(err?.answered || err?.status) || null, graphCode: err?.graphCode || null });
      if ([401, 403, 404, 410, 423, 429, 503].includes(Number(err?.status)) || err?.code === 'reconnect') throw graphProblem(err, { where: 'open', provider });
    }
  }
  if (!downloadUrl) throw new DriveError(`${companyName(provider)} did not give a download link for that file.`, 502, 'graph');
  const out = { provider, name: String(it.name), size: Number(it.size) || 0, eTag: it.eTag || null, cTag: it.cTag || null, webUrl: it.webUrl || null, downloadUrl, driveId, itemId };
  // Google's file address needs the sign-in; the token reaches only files the
  // person picked with Survey (drive.file) and ends within the hour.
  if (provider === 'google') out.accessToken = await client.accessToken();
  return out;
}

async function link(ctx) {
  await requireBeta(ctx);
  const documentId = ctx.body.documentId;
  await requireEditor(ctx, documentId);
  const { driveId, itemId, provider } = needIds(ctx.body);
  const client = await driveClientFor(ctx, ctx.user.id, provider);
  let it;
  try { it = await client.item(driveId, itemId); } catch (err) { throw graphProblem(err, { where: 'open', provider }); }
  // The eTag of the bytes the app downloaded: a change at the source between
  // the download and this call is the first conflict, not a silent overwrite.
  const eTag = String(ctx.body.eTag || it.eTag || '') || null;
  // The content tag of those bytes: the app's, or the drive's when the
  // download is still the drive's version (else unknown: eTag rules alone).
  const cTag = typeof ctx.body.cTag === 'string' && ctx.body.cTag
    ? ctx.body.cTag
    : (!ctx.body.eTag || ctx.body.eTag === it.eTag ? it.cTag || null : null);
  const now = new Date().toISOString();
  const row = {
    document_id: documentId,
    provider,
    drive_id: driveId,
    item_id: itemId,
    name: String(it.name || 'file.pdf').slice(0, 300),
    web_url: it.webUrl || null,
    etag: eTag,
    ctag: cTag,
    linked_by: ctx.user.id,
    sync_minutes: DEFAULT_SYNC_MINUTES,
    sync_off: false,
    last_error: null,
    updated_at: now,
  };
  const { error } = await ctx.service.from('document_drive_links').upsert(row, { onConflict: 'document_id' });
  if (error) throw new DriveError(`Could not save the ${placeName(provider)} link.`, 500, 'save');
  return { link: publicLink({ ...row, last_pushed_at: null, last_pushed_sha: null }) };
}

async function status(ctx) {
  const documentId = ctx.body.documentId;
  const role = await roleOf(ctx, documentId);
  if (!role) throw new DriveError('You do not have access to this document.', 403, 'no_access');
  const row = await linkRow(ctx, documentId);
  if (!row) return { link: null };
  const out = { link: publicLink(row), canPush: role === 'owner' || role === 'editor' };
  if (!ctx.body.check) return out;
  try {
    const client = await driveClientFor(ctx, row.linked_by, row.provider);
    const it = await client.item(row.drive_id, row.item_id);
    // A rename or move changes the eTag only; the cTag says if the PDF did.
    out.changedAtSource = row.ctag && it?.cTag
      ? it.cTag !== row.ctag
      : Boolean(row.etag && it?.eTag && it.eTag !== row.etag);
    out.source = { name: it?.name || row.name, modifiedAt: it?.lastModifiedDateTime || null, modifiedBy: it?.lastModifiedBy?.user?.displayName || null };
  } catch (err) {
    const problem = graphProblem(err, { where: 'status', provider: row.provider });
    out.problem = { code: problem.code, error: problem.message };
  }
  return out;
}

async function recordError(ctx, documentId, problem) {
  await ctx.service.from('document_drive_links')
    .update({ last_error: problem ? problem.code : null, updated_at: new Date().toISOString() })
    .eq('document_id', documentId);
}

async function push(ctx) {
  const documentId = ctx.body.documentId;
  await requireEditor(ctx, documentId);
  const row = await linkRow(ctx, documentId);
  if (!row) throw new DriveError('This document is not linked to a drive file.', 404, 'not_linked');
  if (row.sync_off && !ctx.body.force) throw new DriveError(`Saving back to ${placeName(row.provider)} is turned off for this document.`, 409, 'sync_off');
  const client = await driveClientFor(ctx, row.linked_by, row.provider);
  const origin = ORIGIN.test(String(ctx.body.appOrigin || '')) ? ctx.body.appOrigin : null;
  try {
    // force: the person chose "Keep Survey's version" in the conflict dialog.
    let session;
    try {
      session = await client.uploadSession(row.drive_id, row.item_id, { ifMatch: ctx.body.force ? null : row.etag, origin });
    } catch (err) {
      // 412 after a rename, a move or a SharePoint column edit: same PDF, new
      // eTag. Take the new eTag (and name) and go again, still with If-Match.
      if (Number(err?.status) !== 412 || !row.ctag) throw err;
      const it = await client.item(row.drive_id, row.item_id);
      if (!it?.eTag || it.cTag !== row.ctag) throw err;
      const fresh = { etag: it.eTag, name: String(it.name || row.name).slice(0, 300), web_url: it.webUrl || row.web_url, updated_at: new Date().toISOString() };
      await ctx.service.from('document_drive_links').update(fresh).eq('document_id', documentId);
      session = await client.uploadSession(row.drive_id, row.item_id, { ifMatch: it.eTag, origin });
    }
    if (!session?.uploadUrl) throw new DriveError(`${companyName(row.provider)} did not open an upload.`, 502, 'graph');
    return { provider: row.provider, uploadUrl: session.uploadUrl, expiresAt: session.expirationDateTime || null };
  } catch (err) {
    const problem = graphProblem(err, { provider: row.provider });
    await recordError(ctx, documentId, problem);
    throw problem;
  }
}

async function pushed(ctx) {
  const documentId = ctx.body.documentId;
  await requireEditor(ctx, documentId);
  const row = await linkRow(ctx, documentId);
  if (!row) throw new DriveError('This document is not linked to a drive file.', 404, 'not_linked');
  const client = await driveClientFor(ctx, row.linked_by, row.provider);
  let it;
  try { it = await client.item(row.drive_id, row.item_id); } catch (err) { throw graphProblem(err, { where: 'status', provider: row.provider }); }
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  // A late confirm (the app could not reach us right after its upload): if
  // the drive no longer holds Survey's write, someone changed the file since.
  // Keep the old eTag so the next push raises the conflict dialog instead of
  // overwriting their change. Google Drive: compare the content's SHA-256
  // with the hash of the bytes Survey sent (Drive's upload answer carries no
  // revision id). OneDrive: compare the eTag the upload answered with. With
  // neither to go on, assume a change: a needless question beats a lost edit.
  let changedSince = false;
  if (ctx.body.late) {
    const sentSha = typeof ctx.body.sha === 'string' ? ctx.body.sha.toLowerCase() : null;
    const uploadedEtag = typeof ctx.body.eTag === 'string' ? ctx.body.eTag : null;
    const uploadedCtag = typeof ctx.body.cTag === 'string' ? ctx.body.cTag : null;
    if (it?.sha256 && sentSha) changedSince = it.sha256 !== sentSha;
    else if (uploadedCtag && it?.cTag) changedSince = it.cTag !== uploadedCtag;
    else if (uploadedEtag && it?.eTag) changedSince = it.eTag !== uploadedEtag;
    else changedSince = true;
  }
  // When the push started, not when we heard: other screens compare this with
  // their own unsaved change, and a late confirm must not cover later edits.
  const startedMs = Date.parse(String(ctx.body.pushedAt || ''));
  const pushedAt = Number.isFinite(startedMs) && startedMs <= nowMs + 60_000 && startedMs >= nowMs - 7 * 86_400_000
    ? new Date(Math.min(startedMs, nowMs)).toISOString()
    : now;
  const patch = {
    etag: changedSince ? row.etag : (it?.eTag || row.etag),
    ctag: changedSince ? (row.ctag ?? null) : (it?.cTag || null),
    name: String(it?.name || row.name).slice(0, 300),
    web_url: it?.webUrl || row.web_url,
    last_pushed_at: pushedAt,
    last_pushed_sha: typeof ctx.body.sha === 'string' ? ctx.body.sha.slice(0, 128) : null,
    last_error: null,
    // A forced push ("Keep Survey's version") turns syncing back on.
    ...(ctx.body.force ? { sync_off: false } : {}),
    updated_at: now,
  };
  await ctx.service.from('document_drive_links').update(patch).eq('document_id', documentId);
  return { link: publicLink({ ...row, ...patch }) };
}

async function settings(ctx) {
  const documentId = ctx.body.documentId;
  await requireEditor(ctx, documentId);
  const row = await linkRow(ctx, documentId);
  if (!row) throw new DriveError('This document is not linked to a drive file.', 404, 'not_linked');
  const patch = { updated_at: new Date().toISOString() };
  if (Number.isInteger(ctx.body.syncMinutes)) patch.sync_minutes = Math.min(1440, Math.max(1, ctx.body.syncMinutes));
  if (typeof ctx.body.syncOff === 'boolean') patch.sync_off = ctx.body.syncOff;
  await ctx.service.from('document_drive_links').update(patch).eq('document_id', documentId);
  return { link: publicLink({ ...row, ...patch }) };
}

async function unlink(ctx) {
  const documentId = ctx.body.documentId;
  const role = await roleOf(ctx, documentId);
  const row = await linkRow(ctx, documentId);
  if (!row) return { link: null };
  if (role !== 'owner' && row.linked_by !== ctx.user.id) throw new DriveError('Only the person who linked the file, or the owner, can unlink it.', 403, 'not_linker');
  await ctx.service.from('document_drive_links').delete().eq('document_id', documentId);
  return { link: null };
}

// Files another suite app saves into the person's OneDrive (Walkthru's node
// list): a spreadsheet, a CSV, a PDF or a PowerPoint presentation.
// PPTX bytes (application/vnd.openxmlformats-officedocument.presentationml.presentation)
// go straight to the upload URL. This endpoint only creates the session.
const NEW_FILE_NAME = /^[^\\/:*?"<>|\u0000-\u001f]{1,180}\.(xlsx|csv|pdf|pptx)$/i;

// What a save does when the folder already has a file of that name. An app that
// doesn't say gets a numbered copy.
const TAKEN = { ask: 'fail', replace: 'replace', copy: 'rename' };

/** An upload link for a new file in the person's own OneDrive or a shared place. */
async function create(ctx) {
  if (providerOf(ctx.body.provider) === 'google') throw new DriveError('Saving new files works with OneDrive only.', 400, 'msgraph_only');
  const name = String(ctx.body.title || '').trim();
  if (!NEW_FILE_NAME.test(name) || /^\.|\.$/.test(name)) throw new DriveError('Give the file a plain name ending in .xlsx, .csv, .pdf or .pptx.', 400, 'bad_name');
  const folder = String(ctx.body.folder || '');
  const client = await driveClientFor(ctx, ctx.user.id);
  const taken = TAKEN[ctx.body.taken] || TAKEN.copy;
  let session;
  try { session = await client.newFileSession(folder, name, taken); } catch (err) {
    if (taken === 'fail' && Number(err?.status) === 409) throw new DriveError('That name is taken.', 409, 'taken');
    if (noOwnDrive(err, folder)) throw new DriveError('Your Microsoft account has no OneDrive. Pick a SharePoint or Teams folder instead.', 409, 'no_onedrive');
    throw graphProblem(err, { where: 'create' });
  }
  if (!session?.uploadUrl) throw new DriveError('Microsoft did not open an upload.', 502, 'graph');
  return { provider: 'msgraph', uploadUrl: session.uploadUrl, expiresAt: session.expirationDateTime || null };
}

/** `macros`: an .xlsm too, for an app that brings its pages in as a PDF. */
const isWorkbook = (it, macros = false) => Boolean(it?.file) && !it?.folder && (macros ? /\.xls[xm]$/i : /\.xlsx$/i).test(String(it?.name || ''));
const isVisioFile = (it) => Boolean(it?.file) && !it?.folder && /\.vsdx$/i.test(String(it?.name || ''));
/** The kind the app must name to open it; a PDF needs none. */
const kindOf = (it) => (/\.vsdx$/i.test(String(it?.name || '')) ? { kind: 'vsdx' } : /\.xlsx$/i.test(String(it?.name || '')) ? { kind: 'xlsx' } : /\.xlsm$/i.test(String(it?.name || '')) ? { kind: 'xlsm' } : {});
const isPdfFile = (it) => Boolean(it?.file) && !it?.folder && /\.pdf$/i.test(String(it?.name || ''));

/**
 * An upload link that replaces a file another suite app keeps: Walkthru's
 * live node list (a workbook), or with `kind: 'pdf'` the plan PDF a
 * Walkthru floor was opened from. `eTag` is the version the app read: if
 * someone saved the file since, Microsoft refuses (conflict) and the app
 * reads it again. No `eTag` saves over whatever is there.
 */
async function replace(ctx) {
  if (ctx.body.kind === 'vsdx') throw new DriveError('Visio drawings can only be opened.', 400, 'invalid_kind');
  const pdf = ctx.body.kind === 'pdf';
  if (providerOf(ctx.body.provider) === 'google') {
    throw new DriveError(pdf ? 'Saving back works with OneDrive only.' : 'Excel workbooks work with OneDrive only.', 400, 'msgraph_only');
  }
  const { driveId, itemId } = needIds(ctx.body);
  const client = await driveClientFor(ctx, ctx.user.id);
  let session;
  try {
    const it = await client.item(driveId, itemId);
    if (pdf && !isPdfFile(it)) throw new DriveError('That OneDrive file is not a PDF.', 400, 'not_pdf');
    if (!pdf && !isWorkbook(it)) throw new DriveError('That OneDrive file is not an Excel workbook.', 400, 'not_xlsx');
    session = await client.uploadSession(driveId, itemId, { ifMatch: ctx.body.eTag || null });
  } catch (err) {
    throw graphProblem(err);
  }
  if (!session?.uploadUrl) throw new DriveError('Microsoft did not open an upload.', 502, 'graph');
  return { provider: 'msgraph', uploadUrl: session.uploadUrl, expiresAt: session.expirationDateTime || null };
}

/** One drive action; `ctx` is the sheet-sync function's (user, userDb, service, env, body). */
export async function driveAction(ctx) {
  switch (ctx.body.action) {
    case 'driveSites':
    case 'driveSiteLibraries': return discoverSites(ctx);
    case 'driveBrowse': return browse(ctx);
    case 'driveOpen': return open(ctx);
    case 'driveLinkedDocument': return linkedDocument(ctx);
    case 'driveLink': return link(ctx);
    case 'driveStatus': return status(ctx);
    case 'drivePush': return push(ctx);
    case 'drivePushed': return pushed(ctx);
    case 'driveSettings': return settings(ctx);
    case 'driveUnlink': return unlink(ctx);
    case 'drivePickerToken': return pickerToken(ctx);
    case 'driveCreate': return create(ctx);
    case 'driveReplace': return replace(ctx);
    default: throw new DriveError('Unknown drive action.', 400, 'unknown_action');
  }
}
