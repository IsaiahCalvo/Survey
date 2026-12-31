import { everyRow } from '../../supabase/functions/_shared/suite/everyRow.js';

const AT_ONCE = 100;
const MAX_STEPS = 200;

/**
 * The versions that came before each drawing, newest first. Plot may know the drawing by one of those: a new version
 * has an id of its own (KAL-1055). A read that fails says nothing, and the job file still goes.
 * @param {object} client
 * @param {string[]} documentIds
 * @returns {Promise<Map<string, string[]>>}
 */
export async function earlierVersions(client, documentIds) {
  const found = new Map();
  let newest = new Map(documentIds.filter(Boolean).map((id) => [id, id]));
  const seen = new Set(newest.keys());
  for (let step = 0; newest.size && step < MAX_STEPS; step += 1) {
    const ids = [...newest.keys()];
    const before = new Map();
    for (let at = 0; at < ids.length; at += AT_ONCE) {
      const some = ids.slice(at, at + AT_ONCE);
      const { data, error } = await everyRow(() => client.from('documents').select('id, superseded_by').in('superseded_by', some));
      if (error) return found;
      for (const { id, superseded_by: next } of data || []) {
        if (seen.has(id)) continue;
        seen.add(id);
        const now = newest.get(next);
        before.set(id, now);
        found.set(now, [...(found.get(now) || []), id]);
      }
    }
    newest = before;
  }
  return found;
}
