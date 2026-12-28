import { LIBRARY_ID_CHUNK_SIZE } from '../hooks/libraryPagination.js';

/**
 * Sends a long list of ids as several requests, one after the other: they
 * travel in the web address, and the server turns down one that is too long
 * (picking 500 photos to delete failed as a whole). `run(chunk)` makes one
 * request. The rows come back together. It stops at the first failure and
 * returns that error with the rows of the requests before it.
 */
export async function inIdChunks(ids, run) {
  const list = [...new Set(ids)];
  const rows = [];
  for (let start = 0; start < list.length; start += LIBRARY_ID_CHUNK_SIZE) {
    const result = await run(list.slice(start, start + LIBRARY_ID_CHUNK_SIZE));
    if (result?.data) rows.push(...result.data);
    if (result?.error) return { ...result, data: rows };
  }
  return { data: rows, error: null };
}
