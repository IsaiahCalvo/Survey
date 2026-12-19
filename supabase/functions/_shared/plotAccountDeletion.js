// KAL-907: delete-account removes the person's Plot job files from R2 (bucket
// plot-files) and their rows in plot.r2_objects.
//
// public.account_deletion_plot_files names the keys: every file of every job
// in a Project the person owns. Those jobs go with the Projects in
// delete-account's last stage, so the files are removed in the storage stage,
// while the job rows still exist and a retry can find what is left.
//
// Like the rest of delete-account's storage stage, a file that could not be
// removed fails the stage (the account is kept and the person can try again);
// every other file is still removed first, and only keys R2 confirmed are
// dropped from the ledger. Plain JS with its effects passed in, so tests run
// it in Node.
import { deleteObject } from './r2.js';

/** Distinct keys from account_deletion_plot_files rows, in order. */
export function plotFileKeys(rows) {
  const keys = [];
  const seen = new Set();
  for (const row of rows || []) {
    const key = typeof row?.key === 'string' ? row.key : '';
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/**
 * @param {object} input
 * @param {Array<{ job_id: string, key: string }>} input.rows from account_deletion_plot_files
 * @param {object|null} input.config r2ConfigFromEnv(plotR2Env(...)), or null when R2 is off
 * @param {(keys: string[]) => Promise<unknown>} input.forget drops the ledger rows of removed keys
 * @param {(config: object, key: string) => Promise<void>} [input.remove] R2 delete (a missing key counts as removed)
 * @param {(event: string, fields?: Record<string, unknown>) => void} [input.log] counts only, never a key
 * @returns {Promise<{ found: number, removed: number, failed: number }>}
 */
export async function removePlotFiles({ rows, config, forget, remove = deleteObject, log = () => {} }) {
  const keys = plotFileKeys(rows);
  const summary = { found: keys.length, removed: 0, failed: 0 };
  if (!keys.length) return summary;
  if (!config) {
    log('plot_files_r2_off', { found: keys.length });
    throw new Error('Plot file storage is not configured, so Plot files cannot be removed');
  }

  const removed = [];
  for (const key of keys) {
    try {
      await remove(config, key);
      removed.push(key);
    } catch {
      summary.failed += 1;
    }
  }
  summary.removed = removed.length;

  for (let offset = 0; offset < removed.length; offset += 100) {
    await forget(removed.slice(offset, offset + 100));
  }
  log('plot_files', summary);
  if (summary.failed) {
    throw new Error(`Could not remove ${summary.failed} Plot file${summary.failed === 1 ? '' : 's'}`);
  }
  return summary;
}
