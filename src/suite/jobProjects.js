// KAL-779: the Projects this device sent a Plot job into. A Project's header
// offers "Send back to Plot" only for these; every Project's menu still has
// it (a job sent in on another device, or before this list existed).
const KEY = 'survey.suite.jobProjects';
const MAX = 200;

function read(storage) {
  try {
    const list = JSON.parse(storage?.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** @param {string} projectId */
export function rememberJobProject(projectId, storage = globalThis.localStorage) {
  if (!projectId) return;
  const list = read(storage).filter((id) => id !== projectId);
  list.unshift(String(projectId));
  try { storage?.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* private mode */ }
}

/** @param {string} projectId */
export function isJobProject(projectId, storage = globalThis.localStorage) {
  return Boolean(projectId) && read(storage).includes(String(projectId));
}

const TRANSFER_KEY = 'survey.suite.importedTransfers';

function importedTransfers(storage) {
  try {
    const rows = JSON.parse(storage?.getItem(TRANSFER_KEY) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export function rememberImportedTransfer(transfer, storage = globalThis.localStorage) {
  const rows = importedTransfers(storage).filter((row) => row?.transferId !== transfer.transferId);
  rows.unshift(transfer);
  try { storage?.setItem(TRANSFER_KEY, JSON.stringify(rows.slice(0, MAX))); } catch { /* storage blocked */ }
}

export function findImportedTransfer(filter, storage = globalThis.localStorage) {
  return importedTransfers(storage).find((row) => row && Object.entries(filter)
    .every(([key, value]) => row[key] === value)) || null;
}
