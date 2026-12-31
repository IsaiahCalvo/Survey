/**
 * The places in the file window (fileBrowser.js) for an app whose Microsoft and
 * Google sign-ins live on the shared server (`sheet-sync`): Survey and Walkthru
 * (KAL-1082). Survey holds the one copy and Walkthru carries it byte for byte,
 * so it imports nothing. Plot reads OneDrive from the browser itself.
 */

const KINDS = { pdf: 'pdf', xlsx: 'excel', xlsm: 'excel', vsdx: 'visio' };
const problem = (message, kind, more) => Object.assign(new Error(message), { kind, ...more });
const isGoogle = (step) => step.drive === 'google';

/** A file from the server as a row in the window. `open` is what the app opens. */
export function fileRow(file, provider) {
  const ending = /\.([a-z0-9]+)$/i.exec(file.name || '')?.[1]?.toLowerCase();
  return {
    id: `${file.driveId}/${file.itemId}`,
    name: file.name,
    kind: KINDS[file.kind] || KINDS[ending] || 'pdf',
    ...(file.where ? { where: file.where } : {}),
    ...(file.modifiedAt ? { at: file.modifiedAt } : {}),
    ...(file.size ? { size: file.size } : {}),
    open: { provider, driveId: file.driveId, itemId: file.itemId, name: file.name, size: file.size || 0 },
  };
}

const folderRow = (folder, name, kind = 'folder') => ({ id: folder, name, kind, step: { folder } });

/**
 * @param {(action: string, body: object) => Promise<any>} call one server action; it answers `{ error, code }`, never throws
 * @param {{ macros?: boolean, google?: boolean, googleNote?: string, browseGoogle?: { label: string, run: () => void } | null }} [o]
 *   `macros`: .xlsm files too. `browseGoogle`: opens Google's own window, where the app has it
 */
export function driveSource(call, { macros = false, google = true, googleNote, browseGoogle = null } = {}) {
  const ask = async (action, body = {}) => {
    const answer = await call(action, { office: true, ...(macros ? { macros: true } : {}), ...body });
    if (answer && !answer.error) return answer;
    const code = answer?.code;
    const words = answer?.error || 'That did not load.';
    const sites = action === 'driveSites' || action === 'driveSiteLibraries';
    if (code === 'not_connected' || code === 'reconnect') {
      // SharePoint asks for one more yes. The rest of OneDrive still works without it.
      throw problem(words, 'connect', { only: sites && code === 'reconnect', again: code === 'reconnect' });
    }
    if (code === 'personal_account' || code === 'no_onedrive') {
      throw problem(code === 'no_onedrive' ? 'Your Microsoft account has no OneDrive. Look in Shared with me or SharePoint, or paste a link.' : words, 'none');
    }
    throw problem(words, null, { code, offline: answer?.trouble === 'offline' });
  };
  const rows = (answer) => ({
    rows: [
      ...(answer.folders || []).map((name) => folderRow(answer.folder ? `${answer.folder}/${name}` : name, name)),
      ...(answer.places || []).map((place) => folderRow(place.folder, place.name)),
    ].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .concat((answer.files || []).map((file) => fileRow(file, 'msgraph'))),
    ...(answer.more ? { more: true } : {}),
  });

  return {
    places: [
      { id: 'recent', name: 'Recent', icon: 'recent', drive: 'microsoft', empty: 'The files you change in OneDrive and SharePoint show here.' },
      { id: 'mine', name: 'My OneDrive', icon: 'onedrive', drive: 'microsoft' },
      { id: 'shared', name: 'Shared with me', icon: 'shared', drive: 'microsoft', empty: 'Files other people share with you show here.' },
      { id: 'sites', name: 'SharePoint', icon: 'sharepoint', drive: 'microsoft', empty: 'Your SharePoint and Teams sites show here.' },
      ...(google ? [{
        id: 'google', name: 'Google Drive', icon: 'google', drive: 'google',
        empty: googleNote || 'Files you open from Google Drive show here.', ...(browseGoogle ? { more: browseGoogle } : {}),
      }] : []),
    ],
    async load(step) {
      if (isGoogle(step)) {
        const answer = await ask('driveBrowse', { provider: 'google' });
        return { rows: answer.files.map((file) => fileRow(file, 'google')), ...(answer.more ? { more: true } : {}) };
      }
      if (step.site) {
        const { places } = await ask('driveSiteLibraries', { siteId: step.site });
        return { rows: places.map((place) => folderRow(place.folder, place.name)) };
      }
      if (step.folder) return rows(await ask('driveBrowse', { folder: step.folder }));
      if (step.id === 'recent') return rows(await ask('driveBrowse', { search: '', recent: true }));
      if (step.id === 'shared') return rows(await ask('driveBrowse', { shared: true }));
      if (step.id === 'sites') {
        const { sites } = await ask('driveSites');
        return {
          rows: sites.map((site) => ({ id: site.id, name: site.name, kind: 'site', step: { site: site.id } }))
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
        };
      }
      return rows(await ask('driveBrowse', { folder: '' }));
    },
    async search(text, drive) {
      const answer = await ask('driveBrowse', { search: text, ...(drive === 'google' ? { provider: 'google' } : {}) });
      return { rows: (answer.files || []).map((file) => fileRow(file, drive === 'google' ? 'google' : 'msgraph')) };
    },
    async link(url) {
      if (/^https:\/\/(docs|drive)\.google\.com\//i.test(url)) {
        throw problem(browseGoogle ? 'Google Drive links do not open here. Press “Browse Google Drive” and find the file there.' : 'Google Drive links do not open here.');
      }
      const answer = await ask('driveBrowse', { folder: '', folderLink: url });
      if (answer.file) return fileRow(answer.file, 'msgraph');
      return folderRow(answer.folder, answer.name || 'Shared folder');
    },
  };
}
