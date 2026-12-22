import { collectDrivePages, listDriveItems, listSharePointSites, listSiteDocumentLibraries } from './excelGraphService.js';
import { safeHttpsUrl } from './officeDriveExport.js';

export const OFFICE_IMPORT_ACCEPT = 'application/pdf,.pdf,.xlsx,.xlsm,.vsdx';
const MAX_FILE_BYTES = 100 * 1024 * 1024;

export function officeImportKind(name) {
  return /\.pdf$/i.test(name) ? 'pdf' : /\.xlsx$|\.xlsm$/i.test(name) ? 'excel' : /\.vsdx$/i.test(name) ? 'visio' : null;
}

export async function officeImportPdf(file) {
  const kind = officeImportKind(file.name);
  if (kind === 'pdf') return file.type === 'application/pdf' ? file : new File([file], file.name, { type: 'application/pdf' });
  if (!kind) throw new Error('Choose a PDF, Excel workbook, or Visio drawing.');
  if (file.size > MAX_FILE_BYTES) throw new Error('The file exceeds Survey’s 100 MB import limit.');
  const data = new Uint8Array(await file.arrayBuffer());
  const bytes = kind === 'visio'
    ? await (await import('../utils/visioImport.js')).visioToPdf(data, file.name)
    : await (await import('../utils/workbookPdfImport.js')).workbookToPdf(data);
  return new File([bytes], file.name.replace(/\.[^.]+$/, '.pdf'), { type: 'application/pdf' });
}

function itemRows(items, driveId) {
  return items.flatMap((entry) => {
    const item = { ...entry, ...entry.remoteItem };
    const target = item.parentReference?.driveId || driveId;
    if (!item.id || (!target && entry.remoteItem)) return [];
    if (item.folder) return [{ kind: 'folder', name: item.name, itemId: item.id, driveId: target }];
    if (!item.file || !officeImportKind(item.name)) return [];
    return [{ kind: 'file', name: item.name, itemId: item.id, driveId: target }];
  });
}

export async function browseOfficeDrive(graph, location) {
  if (location.kind === 'sites') {
    const sites = await listSharePointSites(graph);
    return sites.map((site) => ({ kind: 'site', itemId: site.id, name: site.displayName || site.name }));
  }
  if (location.kind === 'site') {
    const libraries = await listSiteDocumentLibraries(graph, location.itemId);
    return libraries.map((library) => ({ kind: 'folder', driveId: library.id, itemId: 'root', name: library.name }));
  }
  if (location.driveId) {
    return itemRows(await listDriveItems(graph, location.driveId, location.itemId), location.driveId);
  }
  if (location.kind === 'shared') {
    const { mail, userPrincipalName } = await graph.api('/me').select('mail,userPrincipalName').get();
    const addresses = [...new Set([mail, userPrincipalName].filter((value) => /^[^\s"\\@]+@[^\s"\\@]+$/.test(value || '')))];
    if (!addresses.length) return [];
    const queryString = addresses.map((address) => `SharedWithUsersOWSUser:"${address}"`).join(' OR ');
    const items = new Map();
    for (let from = 0; from < 500; from += 100) {
      const result = await graph.api('/search/query').post({
        requests: [{ entityTypes: ['driveItem'], query: { queryString }, from, size: 100 }],
      });
      const containers = result.value?.[0]?.hitsContainers || [];
      for (const { hits } of containers) {
        for (const hit of hits || []) {
          for (const row of itemRows([hit.resource], null)) {
            if (row.driveId) items.set(`${row.driveId}/${row.itemId}`, row);
          }
        }
      }
      if (!containers.some(({ moreResultsAvailable }) => moreResultsAvailable)) break;
    }
    return [...items.values()];
  }
  const path = location.itemId ? `/me/drive/items/${encodeURIComponent(location.itemId)}/children` : '/me/drive/root/children';
  return itemRows(await collectDrivePages(graph, await graph.api(path).get()), null);
}

export async function openOfficeDriveFile(graph, item, fetchImpl = globalThis.fetch) {
  const drive = item.driveId ? `/drives/${encodeURIComponent(item.driveId)}` : '/me/drive';
  const meta = await graph.api(`${drive}/items/${encodeURIComponent(item.itemId)}`).get();
  if (!meta?.file || !officeImportKind(meta.name)) throw new Error('This file is no longer a PDF, Excel workbook, or Visio drawing.');
  if (meta.size > MAX_FILE_BYTES) throw new Error('The file exceeds Survey’s 100 MB import limit.');
  const url = safeHttpsUrl(meta['@microsoft.graph.downloadUrl']);
  if (!url) throw new Error('Microsoft did not provide a download link for this file.');
  const response = await fetchImpl(url, { credentials: 'omit' });
  if (!response.ok) throw Object.assign(new Error(`Microsoft could not download this file (${response.status}).`), { statusCode: response.status });
  return officeImportPdf(new File([await response.blob()], meta.name));
}

export async function resolveOfficeDriveLink(graph, link) {
  const address = safeHttpsUrl(link);
  if (!address || !/^(?:1drv\.ms|onedrive\.live\.com|[a-z0-9-]+\.sharepoint\.com)$/i.test(new URL(address).hostname)) {
    throw new Error('Use a OneDrive or SharePoint link.');
  }
  const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(address)))
    .replace(/=+$/, '').replaceAll('/', '_').replaceAll('+', '-');
  const item = await graph.api(`/shares/u!${encoded}/driveItem`).get();
  const [row] = itemRows([item], null);
  if (!row?.driveId) throw new Error('This link must point to a supported file or folder.');
  return row;
}
