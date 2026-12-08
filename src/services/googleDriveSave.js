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

async function googleJson(response, what) {
  if (response.status === 401) throw new GoogleDriveSaveError('Google needs you to connect again.', 'reconnect');
  if (!response.ok) throw new GoogleDriveSaveError(`Google Drive did not ${what} (${response.status}).`);
  return response.json();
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
  const found = await googleJson(await fetchImpl(find, { headers: auth }), 'answer');
  if (found?.files?.[0]?.id) return found.files[0].id;
  const made = await googleJson(await fetchImpl(`${FILES}?fields=id`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: folderName, mimeType: FOLDER_TYPE, parents: ['root'] }),
  }), 'make the folder');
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
  const start = await fetchImpl(`${UPLOAD}?uploadType=resumable&fields=id,name,webViewLink`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': contentType,
      'X-Upload-Content-Length': String(data.byteLength),
    },
    body: JSON.stringify({ name: fileName, parents: [folder], mimeType: contentType }),
  });
  if (start.status === 401) throw new GoogleDriveSaveError('Google needs you to connect again.', 'reconnect');
  const uploadUrl = start.ok ? start.headers.get('Location') : null;
  if (!uploadUrl || !uploadUrl.startsWith('https://www.googleapis.com/')) {
    throw new GoogleDriveSaveError(`Google Drive did not start the upload${start.ok ? '' : ` (${start.status})`}.`);
  }
  const saved = await googleJson(await fetchImpl(uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType }, body: data }), 'take the file');
  return { id: saved?.id || null, name: saved?.name || fileName, webViewLink: saved?.webViewLink || null, folder: folderName };
}
