// The Projects a Plot job came into with no id of its own. "Send to Plot" finds
// every other job by its id and sends the field changes back by itself; for
// these the person picks the original file, so only they offer "Send back to
// Plot" (KAL-779, KAL-1005: it showed on every Project, beside "Send to Plot").
const KEY = 'survey.suite.jobsWithNoId';
const MAX = 200;

function read(storage) {
  try {
    const list = JSON.parse(storage?.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** @param {{source?:string, walk?:{id?:string|null}}} job  what came in, from jobToWalk */
export function rememberJobProject(projectId, job, storage = globalThis.localStorage) {
  if (!projectId || job?.source !== 'Plot' || job.walk?.id) return;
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
