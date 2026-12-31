// Plot's RLS-backed job catalog and ready transfers use the same project IDs.
import { validatedSuiteStorageUrl } from './suiteTransfer.js';

const PAGE_SIZE = 500;
const MAX_PLOT_BYTES = 200 * 1024 * 1024;

async function listJobs(client, projectId) {
  const jobs = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    let query = client.rpc('plot_list_jobs');
    if (projectId) query = query.eq('project_id', projectId);
    const { data, error } = await query.order('id').range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    const page = data || [];
    jobs.push(...page);
    if (page.length < PAGE_SIZE) return jobs;
  }
}

export function mergePlotImports(jobs, transfers, projects) {
  const scopes = new Map(projects.map((project) => [project.id, project]));
  const rows = new Map();
  for (const job of jobs) {
    const project = scopes.get(job.project_id);
    if (!project) continue;
    rows.set(`job:${job.id}`, {
      id: `job:${job.id}`, jobId: job.id, projectId: project.id, projectName: project.name,
      name: job.name, fileName: job.file_name, hasFile: Boolean(job.file_key), sheets: job.sheets,
    });
  }

  // The inbox is newest first. Plot writes the job UUID as metadata.sourceId.
  // Keep transfers with no matching UUID (including exports sent into another project).
  const seen = new Set();
  for (const transfer of transfers) {
    if (transfer.source_app !== 'plot' || transfer.target_app !== 'survey') continue;
    const project = scopes.get(transfer.project_id);
    if (!project) continue;
    const sourceId = typeof transfer.metadata?.sourceId === 'string' && transfer.metadata.sourceId.toLowerCase();
    const identity = sourceId ? `${project.id}:job:${sourceId}` : `transfer:${transfer.id}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    const key = `job:${sourceId}`;
    const job = rows.get(key);
    if (job?.projectId === project.id) {
      if (!job.transferId) rows.set(key, { ...job, transferId: transfer.id });
    } else {
      const id = `transfer:${transfer.id}`;
      rows.set(id, { id, transferId: transfer.id, projectId: project.id, projectName: project.name, name: transfer.title });
    }
  }
  return [...rows.values()].sort((a, b) => (a.name || '').localeCompare(b.name || '') || a.id.localeCompare(b.id));
}

/**
 * Plot jobs and ready transfers: one call for each, however many projects there
 * are (KAL-1082; it was one inbox call per project). What did load still shows.
 */
export async function listPlotImports(client, projects, projectId) {
  if (!projects.length) return { rows: [], error: false };
  let error = false;
  const none = () => { error = true; return []; };
  const inbox = async () => {
    const { data, error: refused } = await client.rpc('suite_list_transfers', { p_project_ids: projects.map((project) => project.id) });
    if (refused) throw refused;
    return data || [];
  };
  const [jobs, transfers] = await Promise.all([listJobs(client, projectId).catch(none), inbox().catch(none)]);
  return { rows: mergePlotImports(jobs, transfers, projects), error };
}

export function plotImportLabel(row) {
  if (row.transferId) return 'Import job';
  if (!row.hasFile) return null;
  if (!/\.plt$/i.test(row.fileName || '')) return 'Import file';
  return row.sheets === 0 ? null : 'Import source PDFs';
}

export async function downloadPlotJob(client, jobId, fetchImpl = fetch) {
  const { data, error } = await client.functions.invoke('plot-job-file', { body: { op: 'download', jobId } });
  const reason = error ? (await error.context?.json?.().catch(() => null))?.error : data?.reason;
  if (reason === 'no_file' || reason === 'off') {
    throw new Error('This job’s file is not online. Open it in Plot to export it.');
  }
  if (error || !data?.stored || !Number.isSafeInteger(data.bytes) || data.bytes <= 0 || data.bytes > MAX_PLOT_BYTES) {
    throw new Error('Survey could not download this Plot job. Check your project access and try again.');
  }
  const url = validatedSuiteStorageUrl(data.url, client.supabaseUrl);
  const response = await fetchImpl(url, { redirect: 'error' });
  if (!response.ok) throw new Error('The Plot file could not be downloaded. Try again.');
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength !== data.bytes) throw new Error('The downloaded Plot file is incomplete. Try again.');
  return new Uint8Array(buffer);
}
