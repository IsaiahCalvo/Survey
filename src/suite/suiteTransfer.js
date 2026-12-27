import { plotAppUrl, walkthruAppUrl } from './suiteApps.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxBytes = 150 * 1024 * 1024;
const errors = {
  not_signed_in: 'Sign in to use a project transfer.',
  not_allowed: 'Your project role does not allow this transfer.',
  no_transfer: 'This transfer has expired or is unavailable to you.',
  too_big: 'The job file must be 150 MB or smaller.',
  upload_mismatch: 'The uploaded job file is incomplete.',
  transfer_not_ready: 'This transfer is not ready yet.',
};

async function call(client, body) {
  const { data, error } = await client.functions.invoke('suite-transfer', { body });
  if (error) {
    const result = await error.context?.json?.().catch(() => null);
    if (errors[result?.error]) throw new Error(errors[result.error]);
    // No words of ours: keep what failed (no answer, or a status), so
    // failureWords can say whose side it is on.
    throw Object.assign(new Error(error.context?.message || error.message || 'The project transfer could not be completed.'), { status: error.context?.status });
  }
  return data;
}

export function validatedSuiteStorageUrl(value, supabaseUrl) {
  const invalidUrl = 'The project transfer returned an untrusted storage URL.';
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(invalidUrl);
  }
  if (url.username || url.password) throw new Error(invalidUrl);

  const env = import.meta.env;
  const isDevOrTest = env?.DEV || env?.MODE === 'test'
    || (!env && globalThis.process?.env?.NODE_ENV === 'test');
  const { hostname, protocol } = url;
  if (isDevOrTest && protocol === 'http:' && ['localhost', '127.0.0.1'].includes(hostname)) {
    return url.href;
  }
  if (protocol === 'https:' && (
    hostname.endsWith('.r2.cloudflarestorage.com')
    || hostname.endsWith('.kalvoe.com')
    || (supabaseUrl && hostname === new URL(supabaseUrl).hostname)
  )) return url.href;

  throw new Error(invalidUrl);
}

export function readSuiteTransferLink(href) {
  const url = new URL(href);
  const projectId = url.searchParams.get('project');
  const transferId = url.searchParams.get('transfer');
  if (!uuid.test(transferId || '')) return null;
  // No project in the link: a file sent on its own (KAL-1001).
  if (!projectId) return { projectId: null, transferId };
  return uuid.test(projectId) ? { projectId, transferId } : null;
}

export function clearSuiteTransferLink(browser, expected) {
  const url = new URL(browser.location.href);
  const current = readSuiteTransferLink(url);
  if (current?.projectId !== expected.projectId || current?.transferId !== expected.transferId) return;
  url.searchParams.delete('project');
  url.searchParams.delete('transfer');
  browser.history.replaceState(browser.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

// Nightly sends to the other app's Nightly, as every other link does (#2190).
export function suiteTransferUrl(targetApp, projectId, transferId, channel) {
  const homes = { survey: 'https://survey.kalvoe.com', walkthru: walkthruAppUrl(channel), plot: plotAppUrl(channel) };
  const url = new URL(homes[targetApp]);
  if (targetApp === 'walkthru') url.pathname = '/import';
  if (projectId) url.searchParams.set('project', projectId);
  url.searchParams.set('transfer', transferId);
  return url.href;
}

export async function uploadSuiteTransfer({ client, projectId, targetApp, title, blob, metadata, channel, fetchImpl = fetch }) {
  if (!blob?.size || blob.size > maxBytes) throw new Error(errors.too_big);
  const { transferId, uploadUrl } = await call(client, {
    op: 'upload', ...(projectId ? { projectId } : {}), sourceApp: 'survey', targetApp, title: title?.slice(0, 200), bytes: blob.size, metadata,
  });
  const response = await fetchImpl(validatedSuiteStorageUrl(uploadUrl, client.supabaseUrl), {
    redirect: 'error',
    method: 'PUT', headers: { 'Content-Type': 'application/zip' }, body: blob,
  });
  if (!response.ok) throw new Error('The job file could not be uploaded.');
  await call(client, { op: 'commit', transferId, bytes: blob.size });
  return suiteTransferUrl(targetApp, projectId, transferId, channel);
}

export async function downloadSuiteTransfer({ client, projectId, transferId, fetchImpl = fetch }) {
  const transfer = await call(client, { op: 'download', transferId });
  if (transfer.transferId !== transferId || (transfer.projectId ?? null) !== (projectId ?? null) || transfer.targetApp !== 'survey'
    || transfer.kind !== 'kvjob' || !Number.isSafeInteger(transfer.bytes)
    || transfer.bytes <= 0 || transfer.bytes > maxBytes) {
    throw new Error('This job file was sent to a different project or app.');
  }
  const response = await fetchImpl(validatedSuiteStorageUrl(transfer.downloadUrl, client.supabaseUrl), { redirect: 'error' });
  if (!response.ok) throw new Error('The job file could not be downloaded.');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== transfer.bytes) throw new Error('The downloaded job file is incomplete.');
  return { transfer, bytes };
}
