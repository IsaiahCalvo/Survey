/* A refused write must say so (#2492).

   When the database's row rules refuse an update or delete, PostgREST does
   not answer 403: it answers 200 with no rows, because the rules simply
   matched none. A write that does not ask for its rows back then looks
   saved, and one that asks for a single row back (`.single()`) fails with
   PGRST116 "Cannot coerce the result to a single JSON object", which means
   nothing to the person who made the edit.

   Every write a viewer can reach asks for its rows back (`.select(...)`) and
   runs the answer through `writeRefusedError`: no rows, where rows were
   expected, is "You can't edit this project." and the screen takes the
   change back. */

export const NO_EDIT_ACCESS_CODE = 'NO_EDIT_ACCESS';

/** The words a refused write shows, for a project, document, etc. */
export function noEditAccessMessage(thing = 'project') {
  return `You can't edit this ${thing}.`;
}

/** An Error for a refused write, marked with NO_EDIT_ACCESS_CODE. */
export function noEditAccessError(thing = 'project', cause = null) {
  const err = new Error(noEditAccessMessage(thing));
  err.code = NO_EDIT_ACCESS_CODE;
  if (cause) err.cause = cause;
  return err;
}

export function isNoEditAccessError(err) {
  return Boolean(err && err.code === NO_EDIT_ACCESS_CODE);
}

/** PostgREST's answer to `.single()` when the write touched no row. A
    PGRST116 that names more than 0 rows is a different problem. */
export function isZeroRowsSingleError(error) {
  if (!error || String(error.code || '').toUpperCase() !== 'PGRST116') return false;
  const detail = `${error.details || ''} ${error.message || ''}`;
  const counted = detail.match(/contains (\d+) rows?/i);
  return counted ? Number(counted[1]) === 0 : true;
}

function rowCount(data) {
  if (Array.isArray(data)) return data.filter(Boolean).length;
  return data ? 1 : 0;
}

/**
 * Checks the answer to a write that asked for its rows back.
 * `expected` is how many rows the write meant to touch (1 for one id).
 * Returns null when the write landed, otherwise the error to show:
 * a NO_EDIT_ACCESS error for "no rows", or the server's own error.
 */
export function writeRefusedError({ data, error } = {}, { expected = 1, thing = 'project' } = {}) {
  if (error) return isZeroRowsSingleError(error) ? noEditAccessError(thing, error) : error;
  if (expected > 0 && rowCount(data) < expected) return noEditAccessError(thing);
  return null;
}
