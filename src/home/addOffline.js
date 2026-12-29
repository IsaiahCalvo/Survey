/**
 * A new project and its PDFs, or one PDF, added with no connection (KAL-997).
 * The files go to this device first, then the rows go into the queue that is
 * sent later (services/offlineLibrary.js), so a row never waits without its
 * file. Everything is kept or nothing is.
 */
import { queueNewProject } from '../services/offlineLibrary.js';
import { pendingUploadFiles } from '../services/pendingUploadFiles.js';
import { ownDocumentObjectPath } from '../services/documentFileReplace.js';

export const NO_ROOM_HERE = 'This device has no room to keep it until you’re back online.';
export const NO_ROOM_ON_DEVICE = 'This device has no room to keep this file. Free up space, or sign in to save it to your account.';
export const KEPT_HERE = 'You’re offline, so it’s saved on this device. It goes to your account when you’re back online.';

/**
 * `project`: `{ id, name }` or null. `items`:
 * `[{ id, name, aliases, bytes, sha, pageCount, projectId }]`.
 * Answers the document rows.
 */
export async function keepNewWork({ userId, project = null, items = [], files = pendingUploadFiles(), queue = queueNewProject }) {
  const documents = items.map((item) => ({
    id: item.id,
    name: item.name,
    ...(item.aliases?.length ? { name_aliases: item.aliases } : {}),
    file_path: ownDocumentObjectPath(userId, item.id),
    file_size: item.bytes.byteLength,
    page_count: item.pageCount ?? null,
    project_id: item.projectId ?? null,
    content_sha256: item.sha,
  }));
  try {
    for (const item of items) await files.put(userId, item.id, item.bytes);
    if (!queue(userId, { project, documents })) throw new Error('no room');
  } catch (error) {
    await Promise.all(items.map(({ id }) => files.remove(userId, id).catch(() => {})));
    throw Object.assign(new Error(NO_ROOM_HERE), { code: 'NO_ROOM_HERE', cause: error });
  }
  return documents;
}

/** Picked files, with the same bytes picked twice joined under one name. */
export function joinSameFiles(items) {
  const bySha = new Map();
  const merged = [];
  for (const item of items) {
    const first = bySha.get(item.sha);
    if (!first) { bySha.set(item.sha, { ...item, aliases: [] }); continue; }
    if (first.name !== item.name) first.aliases.push(item.name);
    merged.push({ name: item.name, into: first.name });
  }
  return { items: [...bySha.values()], merged };
}
