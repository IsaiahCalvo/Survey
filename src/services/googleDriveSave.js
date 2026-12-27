// Save an export to Google Drive (KAL-916). The server keeps the Google
// sign-in (sheet-sync, drive.file scope) and hands the app a short-lived token
// (drivePickerToken), the same one Google's file picker uses. drive.file
// reaches only files and folders Survey made or the person picked, so each
// export goes into a "Survey" folder Survey keeps at the top of My Drive,
// as the Kal Voe OneDrive keeps a Survey folder.
import { driveCall } from './driveFilesClient.js';

const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';

export class GoogleDriveSaveError extends Error {
  constructor(message, code = null) {
    super(message);
    this.code = code;
  }
}

/** The server's Google token, or a GoogleDriveSaveError with code 'not_connected' / 'reconnect'. */
export async function googleDriveToken(call = driveCall) {
  const token = await call('drivePickerToken', { provider: 'google' });
  if (token?.code === 'not_connected' || token?.code === 'reconnect') {
    throw new GoogleDriveSaveError(token.error || 'Connect Google first.', token.code);
  }
  if (!token || token.error || !token.accessToken) throw new GoogleDriveSaveError(token?.error || 'Could not reach Google Drive.');
  return token.accessToken;
}

const quoted = (text) => `'${String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** One Google call. A failure throws in words that say what to do about it. */
async function google(fetchImpl, url, init, what) {
  let response;
  try {
    response = await fetchImpl(url, init);
  } catch {
    throw new GoogleDriveSaveError('Could not reach Google Drive. Check your connection and try again.', 'offline');
  }
  if (response.ok) return response;
  if (response.status === 401) throw new GoogleDriveSaveError('Google needs you to connect again.', 'reconnect');
  const reason = (await response.json().catch(() => null))?.error?.errors?.[0]?.reason || '';
  if (reason === 'storageQuotaExceeded') throw new GoogleDriveSaveError('Your Google Drive is full. Free some space and try again.');
  if (response.status === 429 || /rateLimitExceeded/i.test(reason)) throw new GoogleDriveSaveError('Google Drive is busy. Try again in a moment.');
  // Google also sends its limits as 403, so those are asked about first.
  if (response.status === 403 && !/LimitExceeded/i.test(reason)) throw new GoogleDriveSaveError("Google Drive doesn't let you do that. Ask the file's owner for access, or connect another Google account.");
  throw new GoogleDriveSaveError(`Google Drive did not ${what}. Try again in a moment.`);
}

/**
 * `fileName`, or "Name 1.pdf", "Name 2.pdf"... when the folder already has it.
 * Google keeps two files with one name side by side; OneDrive numbers the
 * second one, so Survey does the same here.
 */
async function freeName(accessToken, folder, fileName, fetchImpl) {
  const dot = fileName.lastIndexOf('.');
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const end = dot > 0 ? fileName.slice(dot) : '';
  const list = new URL(FILES);
  list.search = new URLSearchParams({
    q: `name contains ${quoted(stem)} and ${quoted(folder)} in parents and trashed = false`,
    fields: 'files(name)',
    spaces: 'drive',
    pageSize: '1000',
  }).toString();
  const found = await (await google(fetchImpl, list, { headers: { Authorization: `Bearer ${accessToken}` } }, 'answer')).json();
  const taken = new Set((found?.files || []).map((file) => String(file.name).toLowerCase()));
  let name = fileName;
  for (let n = 1; taken.has(name.toLowerCase()); n += 1) name = `${stem} ${n}${end}`;
  return name;
}

/** The id of the app's folder at the top of My Drive, made the first time. */
export async function appFolderId(accessToken, folderName, fetchImpl = globalThis.fetch) {
  const auth = { Authorization: `Bearer ${accessToken}` };
  const find = new URL(FILES);
  find.search = new URLSearchParams({
    q: `name = ${quoted(folderName)} and mimeType = '${FOLDER_TYPE}' and 'root' in parents and trashed = false`,
    fields: 'files(id)',
    spaces: 'drive',
    pageSize: '1',
  }).toString();
  const found = await (await google(fetchImpl, find, { headers: auth }, 'answer')).json();
  if (found?.files?.[0]?.id) return found.files[0].id;
  const made = await (await google(fetchImpl, `${FILES}?fields=id`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: folderName, mimeType: FOLDER_TYPE, parents: ['root'] }),
  }, 'make the folder')).json();
  if (!made?.id) throw new GoogleDriveSaveError('Google Drive did not make the folder.');
  return made.id;
}

/**
 * Upload `bytes` as a new file in the app's folder. Resolves
 * { id, name, webViewLink, folder }. Big drawing sets go in one resumable
 * upload, so no size limit applies.
 */
export async function saveToGoogleDrive({ bytes, fileName, contentType, folderName = 'Survey' }, { call = driveCall, fetchImpl = globalThis.fetch } = {}) {
  const accessToken = await googleDriveToken(call);
  const folder = await appFolderId(accessToken, folderName, fetchImpl);
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const name = await freeName(accessToken, folder, fileName, fetchImpl);
  const start = await google(fetchImpl, `${UPLOAD}?uploadType=resumable&fields=id,name,webViewLink`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': contentType,
      'X-Upload-Content-Length': String(data.byteLength),
    },
    body: JSON.stringify({ name, parents: [folder], mimeType: contentType }),
  }, 'start the upload');
  const uploadUrl = start.headers.get('Location');
  if (!uploadUrl || !uploadUrl.startsWith('https://www.googleapis.com/')) {
    throw new GoogleDriveSaveError('Google Drive did not start the upload. Try again in a moment.');
  }
  const saved = await (await google(fetchImpl, uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType }, body: data }, 'take the file')).json();
  return { id: saved?.id || null, name: saved?.name || name, webViewLink: saved?.webViewLink || null, folder: folderName };
}
