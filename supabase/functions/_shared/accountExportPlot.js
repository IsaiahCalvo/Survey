// KAL-907: the person's Plot job files in "Download my data". Each job in a
// Project they own that has a file in R2 (bucket plot-files, its key in
// plot.jobs.file_key) comes back as a download link, as plot-job-file signs
// them. Every link is a read (Class B) charged to Plot's share of the free
// tier first; past the share, or with R2 off, the job is listed with no link
// and the app names it in errors.txt instead of failing the export.
//
// Plain JS with its effects passed in, so tests run it in Node.

export const PLOT_FILES_BUCKET = 'plot-files';

/** The jobs whose file is in R2: shared (not removed) and uploaded. */
export function plotJobsWithFiles(jobs) {
  const seen = new Set();
  const out = [];
  for (const job of jobs || []) {
    const key = typeof job?.file_key === 'string' ? job.file_key : '';
    if (!key || job.removed_at || seen.has(key)) continue;
    seen.add(key);
    out.push(job);
  }
  return out;
}

/**
 * @param {object} input
 * @param {Array<{id: string, file_key?: string|null, removed_at?: string|null}>} input.jobs plot.jobs rows from account_export_plot_rows
 * @param {object|null} input.config r2ConfigFromEnv(plotR2Env(...)), or null when R2 is off
 * @param {(jobId: string, reads: number) => Promise<boolean>} input.reserve charge the reads to Plot's share
 * @param {(config: object, key: string, opts: {expiresIn: number}) => Promise<string>} input.presignGet
 * @param {number} input.expiresIn seconds each link lasts
 * @returns {Promise<Array<{bucket: string, path: string, url: string|null, source: 'r2', job_id: string}>>}
 */
export async function collectPlotFiles({ jobs, config, reserve, presignGet, expiresIn }) {
  const withFiles = plotJobsWithFiles(jobs);
  if (!withFiles.length) return [];
  const entry = (job, url) => ({ bucket: PLOT_FILES_BUCKET, path: job.file_key, url, source: 'r2', job_id: job.id });

  let allowed = false;
  if (config) {
    try {
      allowed = await reserve(withFiles[0].id, withFiles.length);
    } catch {
      allowed = false;
    }
  }
  if (!allowed) return withFiles.map((job) => entry(job, null));

  const files = [];
  for (const job of withFiles) {
    let url = null;
    try {
      url = await presignGet(config, job.file_key, { expiresIn });
    } catch {
      url = null;
    }
    files.push(entry(job, url));
  }
  return files;
}
