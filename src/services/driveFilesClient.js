// The app's side of OneDrive and Google Drive files that save back (Nightly
// flag 'drive-sync-back'; supabase/functions/_shared/driveFiles/service.js,
// served by the sheet-sync function). The server holds the Microsoft or Google
// sign-in; the app only ever gets one-file download and upload links (for
// Google, a short-lived drive.file token that reaches only files the person
// picked with Survey), and moves the PDF bytes itself (so a 200 MB drawing set
// never passes through an edge function).
import { sheetSyncCall } from './sheetSyncClient.js';
import { runDriveConnect } from './driveConnect.js';
import { isNativeApp } from '../utils/proLock.js';
import { isElectronApp } from '../utils/layoutMode.js';

export const DRIVE_LINK_CHANGED_EVENT = 'survey:drive-link-changed';
// Graph takes up to 60 MiB in one request; bigger files go in pieces that are
// a multiple of 320 KiB.
const ONE_PIECE_MAX = 60 * 1024 * 1024;
const PIECE = 32 * 320 * 1024;

export const drivePlaceName = (provider) => (provider === 'google' ? 'Google Drive' : 'OneDrive');

/** One drive action; resolves to the server's answer, or { error, code? }. */
export async function driveCall(action, body = {}, client) {
  const answer = await sheetSyncCall(action, body, client);
  // sheetSyncCall's own words are about sheets.
  if (answer?.trouble === 'offline') return { ...answer, error: `Could not reach ${drivePlaceName(body?.provider)}. Check your connection and try again.` };
  if (answer?.trouble === 'server') return { ...answer, error: 'Survey hit a problem on our side. Try again in a moment.' };
  return answer;
}

/** fetch, but a lost connection says so ("Failed to fetch" helps nobody). */
async function reach(fetchImpl, url, init, provider) {
  try {
    return await fetchImpl(url, init);
  } catch {
    throw Object.assign(new Error(`Could not reach ${drivePlaceName(provider)}. Check your connection and try again.`), { code: 'offline' });
  }
}

/** The PDF behind a short-lived download link (Graph's, or Google's with its token), as a File. */
export async function downloadDriveFile({ downloadUrl, name, accessToken = null, provider = 'msgraph' }, fetchImpl = globalThis.fetch) {
  const response = await reach(fetchImpl, downloadUrl, accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined, provider);
  if (response.status === 404 || response.status === 410) throw new Error('That file was moved or deleted.');
  if (!response.ok) throw new Error(`${drivePlaceName(provider)} did not send the file. Try again in a moment.`);
  const bytes = await response.arrayBuffer();
  return new File([bytes], name || `${drivePlaceName(provider)} file.pdf`, { type: 'application/pdf' });
}

/**
 * Send `bytes` to a one-file upload link. Graph takes up to 60 MiB in one
 * request and answers each earlier piece with 202, the last with the item.
 * Google (`wholeFile`) always gets the whole file in one request: its 308
 * between pieces is a redirect status to a browser's fetch, so Survey never
 * asks for pieces there.
 */
export async function uploadToDrive(uploadUrl, bytes, fetchImpl = globalThis.fetch, { wholeFile = false } = {}) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const total = data.byteLength;
  const step = wholeFile || total <= ONE_PIECE_MAX ? Math.max(total, 1) : PIECE;
  let last = null;
  for (let start = 0; start < total || (total === 0 && start === 0); start += step) {
    const end = Math.min(total, start + step);
    const response = await reach(fetchImpl, uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Range': `bytes ${start}-${Math.max(end - 1, 0)}/${total}` },
      body: data.subarray(start, end),
    }, wholeFile ? 'google' : 'msgraph');
    const morePlease = response.status === 202 && end < total;
    if (!response.ok && !morePlease) {
      const err = new Error(response.status === 507 || response.status === 413
        ? `There is no room left in ${drivePlaceName(wholeFile ? 'google' : 'msgraph')} for this file.`
        : `${drivePlaceName(wholeFile ? 'google' : 'msgraph')} did not take the file. Try again in a moment.`);
      err.status = response.status;
      throw err;
    }
    last = morePlease ? null : await response.json().catch(() => null);
    if (total === 0) break;
  }
  return last;
}

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const clientKind = () => (isElectronApp() ? 'desktop' : isNativeApp() ? 'phone' : 'web');

/** Connect Microsoft or Google; see runDriveConnect for `opts`. Call it straight from the click. */
export const connectForDrive = (provider = 'msgraph', opts = {}) => runDriveConnect(provider, { call: sheetSyncCall, kind: clientKind(), ...opts });
/**
 * A picked OneDrive PDF as a File, plus what linking it needs: the eTag of the
 * very bytes downloaded (a change at the source after this is a conflict).
 */
export async function fetchDrivePdf({ driveId, itemId, provider = 'msgraph' }, { call = driveCall, fetchImpl = globalThis.fetch } = {}) {
  const opened = await call('driveOpen', { driveId, itemId, ...(provider === 'google' ? { provider } : {}) });
  if (!opened || opened.error) return { error: opened?.error || `Could not open that ${drivePlaceName(provider)} file.`, code: opened?.code || null };
  let file;
  try {
    file = await downloadDriveFile({ ...opened, provider }, fetchImpl);
  } catch (err) {
    return { error: err.message, code: err.code || null };
  }
  return { file, provider, eTag: opened.eTag || null, cTag: opened.cTag || null, driveId: opened.driveId || driveId, itemId: opened.itemId || itemId };
}

// ---- Google's Picker ------------------------------------------------------------
// drive.file reaches only files the person picks with Survey, so Google Drive
// files are chosen in Google's own Picker (an iframe from docs.google.com),
// shown with a short-lived token of the server's Google sign-in. The Picker
// needs a browser API key (VITE_GOOGLE_PICKER_API_KEY). Files picked or saved
// with Survey before are also listed in the file window, with no key.

export const googlePickerApiKey = () => {
  try { return String(import.meta.env?.VITE_GOOGLE_PICKER_API_KEY || ''); } catch { return ''; }
};

let pickerLoad = null;
function loadPickerScript() {
  if (window.google?.picker) return Promise.resolve();
  if (pickerLoad) return pickerLoad;
  pickerLoad = new Promise((resolve, reject) => {
    const done = () => window.gapi.load('picker', { callback: resolve, onerror: reject });
    if (window.gapi?.load) { done(); return; }
    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.onload = done;
    script.onerror = () => reject(new Error('Google’s picker did not load.'));
    document.head.appendChild(script);
  }).catch((err) => { pickerLoad = null; throw err; });
  return pickerLoad;
}

// What "Import from OneDrive / SharePoint" lists too (officeImportKind).
export const DRIVE_IMPORT_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel.sheet.macroEnabled.12',
  'application/vnd.ms-visio.drawing.main+xml', 'application/vnd.ms-visio.drawing', 'application/vnd.visio',
].join(',');

/**
 * Show Google's Picker for one file. Resolves { itemId, name }, or null when
 * the person closes it. `accessToken` and `appId` come from drivePickerToken.
 */
export async function pickFromGoogleDrive({ accessToken, appId, onShown, developerKey = googlePickerApiKey() }) {
  await loadPickerScript();
  const { picker } = window.google;
  return new Promise((resolve) => {
    const view = new picker.DocsView(picker.ViewId.DOCS).setMimeTypes(DRIVE_IMPORT_TYPES).setIncludeFolders(true).setSelectFolderEnabled(false);
    let builder = new picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(accessToken)
      .setTitle('Import from Google Drive')
      .setCallback((data) => {
        const action = data?.[picker.Response.ACTION];
        if (action === picker.Action.PICKED) {
          const doc = data[picker.Response.DOCUMENTS]?.[0];
          resolve(doc ? { itemId: String(doc[picker.Document.ID]), name: String(doc[picker.Document.NAME] || '') } : null);
        } else if (action === picker.Action.CANCEL) {
          resolve(null);
        }
      });
    if (developerKey) builder = builder.setDeveloperKey(developerKey);
    if (appId) builder = builder.setAppId(appId);
    builder.build().setVisible(true);
    onShown?.();
  });
}

const refused = (answer, fallback) => Object.assign(new Error(answer?.error || fallback), { code: answer?.code || null },
  ['not_connected', 'reconnect'].includes(answer?.code) ? { kind: 'connect', again: answer.code === 'reconnect' } : {});

async function googleToken(call) {
  const token = await call('drivePickerToken', { provider: 'google' });
  if (!token || token.error || !token.accessToken) throw refused(token, 'Could not reach Google Drive.');
  return token;
}

/**
 * Google's own window for one file. Resolves { provider, driveId, itemId, name },
 * or null when the person closes it. Throws with `kind: 'connect'` when the
 * Google sign-in is missing or has ended.
 */
export async function pickInGoogleDrive({ call = driveCall, pick = pickFromGoogleDrive, onShown } = {}) {
  const token = await googleToken(call);
  const picked = await pick({ accessToken: token.accessToken, appId: token.appId || null, onShown });
  return picked ? { provider: 'google', driveId: 'google', ...picked } : null;
}

const officeToPdf = async (file) => (await import('./officeDriveImport.js')).officeImportPdf(file);

/**
 * An Excel workbook or a Visio drawing in a drive, its pages as a PDF: it comes
 * in as a copy, so nothing is ever saved back over the workbook.
 */
export async function fetchDriveCopy({ provider = 'msgraph', driveId, itemId, name }, { call = driveCall, fetchImpl = globalThis.fetch, toPdf = officeToPdf } = {}) {
  if (provider === 'google') {
    const { accessToken } = await googleToken(call);
    return toPdf(await downloadDriveFile({
      downloadUrl: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(itemId)}?alt=media&supportsAllDrives=true`,
      accessToken, name, provider,
    }, fetchImpl));
  }
  const kind = /\.vsdx$/i.test(name) ? 'vsdx' : 'xlsm'; // xlsm takes a plain workbook too
  const opened = await call('driveOpen', { driveId, itemId, kind });
  if (!opened || opened.error) throw refused(opened, 'Could not open that OneDrive file.');
  return toPdf(await downloadDriveFile({ ...opened, provider }, fetchImpl));
}

export function announceDriveLinkChanged(documentId) {
  try { window.dispatchEvent(new CustomEvent(DRIVE_LINK_CHANGED_EVENT, { detail: { documentId } })); } catch { /* no window */ }
}
