// The weekly storage backup (scripts/storage-backup.mjs, KAL-944) against the
// local stack, with the stack's MinIO standing in for Cloudflare R2
// (scripts/e2e-minio.mjs): new files are copied, unchanged ones skipped,
// changed ones refreshed, removed ones kept 30 days and then deleted, and a
// file can be restored into its bucket.
import crypto from 'node:crypto';
import { RUN, must } from './accountFixtures.mjs';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { adminClient, apiClientFor, expect, test } from './helpers.mjs';
import { LEDGER_PATH, LEGACY_BACKUP_BUCKET, restoreBackup, runBackup } from '../../scripts/storage-backup.mjs';
import { headObject, r2Request } from '../../supabase/functions/_shared/r2.js';
import { E2E_R2, configFor } from '../../scripts/e2e-minio.mjs';

const pdf = (text) => new Blob([`%PDF-1.7\n${text}\n%%EOF\n`], { type: 'application/pdf' });
const quiet = () => {};
const r2 = () => configFor(E2E_R2.R2_ENDPOINT);
const prefix = `survey/storage-e2e-${RUN}/`;
const options = () => ({
  supabaseUrl: process.env.E2E_SUPABASE_URL, serviceKey: process.env.E2E_SUPABASE_SERVICE_ROLE_KEY, r2: r2(), prefix, log: quiet,
});

async function minioUp() {
  try {
    await headObject(r2(), '__probe__');
    return true;
  } catch {
    return false;
  }
}

const readR2 = async (key) => (await r2Request(r2(), 'GET', `${prefix}objects/${key}`)).text();

test('the storage backup copies to R2, skips unchanged files, refreshes, restores, keeps and purges', async () => {
  test.skip(!(await minioUp()), 'MinIO is not running (scripts/e2e-minio.mjs)');
  test.setTimeout(180_000);
  const admin = adminClient();
  const path = `backup-${RUN}/${crypto.randomUUID()}.pdf`;
  const key = `documents/${path}`;
  const read = async (bucket, name) => (await must('download', admin.storage.from(bucket).download(name))).text();
  try {
    await must('upload', admin.storage.from('documents').upload(path, pdf('one'), { contentType: 'application/pdf' }));
    await runBackup(options());
    expect(await readR2(key)).toContain('one');

    // Nothing changed: nothing to copy for this file.
    const again = await runBackup({ ...options(), dryRun: true });
    expect(again.copy.map((c) => c.key)).not.toContain(key);

    await must('replace', admin.storage.from('documents').upload(path, pdf('second version'), { contentType: 'application/pdf', upsert: true }));
    const refreshed = await runBackup(options());
    expect(refreshed.failed).toBe(0);
    expect(await readR2(key)).toContain('second version');

    await must('remove', admin.storage.from('documents').remove([path]));
    const today = new Date();
    const retired = await runBackup({ ...options(), today });
    expect(retired.retire).toContain(key);
    expect(await readR2(key), 'kept while removed').toContain('second version');

    // A bare or bucket-wide restore would bring back deleted accounts' files.
    for (const bad of ['', 'documents', 'documents/']) {
      await expect(restoreBackup({ ...options(), prefix: bad, backupPrefix: prefix })).rejects.toThrow(/--restore needs/);
    }
    const restored = await restoreBackup({ ...options(), prefix: key, backupPrefix: prefix });
    expect(restored.restored).toBe(1);
    expect(await read('documents', path)).toContain('second version');
    await must('remove again', admin.storage.from('documents').remove([path]));

    await runBackup({ ...options(), today: new Date(today.getTime() + 29 * 86_400_000) });
    expect((await headObject(r2(), `${prefix}objects/${key}`)).exists, 'kept for 30 days').toBe(true);
    await runBackup({ ...options(), today: new Date(today.getTime() + 31 * 86_400_000) });
    expect((await headObject(r2(), `${prefix}objects/${key}`)).exists, 'purged after 30 days').toBe(false);
  } finally {
    await admin.storage.from('documents').remove([path]);
    await admin.from('pdf_r2_copies').delete().eq('path', LEDGER_PATH);
  }
});

test('signed-in people cannot read the old backup bucket or its inventory', async () => {
  const client = await apiClientFor(E2E_ACCOUNTS.owner);
  const { data } = await client.storage.from(LEGACY_BACKUP_BUCKET).list('documents');
  expect(data ?? []).toEqual([]);
  const { error } = await client.rpc('storage_backup_inventory');
  expect(error).toBeTruthy();
});
