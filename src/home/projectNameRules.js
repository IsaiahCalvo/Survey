// One set of rules for a project's name, wherever a project is made, renamed
// or restored (KAL-925: tester reports #2487 and #2488).
//
// The database column is varchar(255). A longer name came back as the raw
// database error ("value too long for type character varying(255). Check your
// connection"), so the length is checked here first, in plain words. Two names
// that differ only in letter case or in runs of spaces read the same in the
// list, so they count as the same name.
// No imports: the tests load this file on its own.

export const PROJECT_NAME_MAX = 255;

export const PROJECT_NAME_TOO_LONG = `Project names can be up to ${PROJECT_NAME_MAX} characters.`;
export const PROJECT_NAME_TAKEN = 'A project with this name already exists. Please choose a different name.';

/** Trims the name and turns each run of spaces into one space. Marks that
    flip the reading order go: they made a name read as another word (#2543). */
export function cleanProjectName(value) {
  return String(value ?? '').replace(/[\u202A-\u202E\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
}

/** The key two names are compared by: cleaned, in lower case. */
export function projectNameKey(value) {
  return cleanProjectName(value).toLowerCase();
}

/** What is wrong with a name, in plain words, or null when it can be saved. */
export function projectNameProblem(value) {
  const name = cleanProjectName(value);
  if (!name) return 'Please enter a project name.';
  if (name.length > PROJECT_NAME_MAX) {
    return `${PROJECT_NAME_TOO_LONG} This one has ${name.length}.`;
  }
  return null;
}

/** True when another project in `rows` already has this name. Create and
    Restore refuse it, and so do both ways to rename (KAL-1017). */
export function projectNameTaken(value, rows, ownId) {
  const key = projectNameKey(value);
  return Boolean(key) && (rows || []).some((row) => row?.id !== ownId && projectNameKey(row?.name) === key);
}

/**
 * What is wrong with renaming a project's document to `name`, or null. Two
 * live files of one project never share a name (#2626); `rows` is every
 * document the person can see. Documents outside a project may repeat.
 */
export function documentRenameProblem(doc, name, rows = []) {
  const projectId = doc?.project_id ?? null;
  if (!projectId) return null;
  const key = projectNameKey(name);
  const taken = rows.some((row) => row?.id !== doc.id && row?.project_id === projectId
    && !row.archived && !row.user_archived_at && !row.superseded_by && projectNameKey(row.name) === key);
  return taken ? `This project already has a document named “${cleanProjectName(name)}”. Choose a different name.` : null;
}

/** True when the database refused the name for its length (Postgres 22001). */
export function isNameTooLongError(error) {
  const err = error?.originalError || error;
  return err?.code === '22001' || /value too long for type character varying/i.test(String(err?.message || ''));
}

/**
 * `base` with `suffix` after it, the base cut short so the whole name fits
 * the column ("Name (copy)", "Name (2)").
 */
export function projectNameWithSuffix(base, suffix = '') {
  const room = PROJECT_NAME_MAX - suffix.length;
  const cut = cleanProjectName(base).slice(0, Math.max(0, room)).trimEnd();
  return `${cut}${suffix}`;
}

/**
 * `name` when no name in `takenNames` reads the same, else the first free
 * "name (2)", "name (3)" and so on. The number goes after the whole name: a
 * project name has no file type to keep at the end.
 */
export function freeProjectName(name, takenNames = []) {
  const clean = cleanProjectName(name);
  const taken = new Set([...takenNames].map(projectNameKey));
  if (!taken.has(projectNameKey(clean))) return clean;
  for (let n = 2; n < 10000; n += 1) {
    const candidate = projectNameWithSuffix(clean, ` (${n})`);
    if (!taken.has(projectNameKey(candidate))) return candidate;
  }
  return projectNameWithSuffix(clean, ` (${Date.now()})`);
}

/**
 * The name a duplicate of `base` gets: "base (copy)", or when that reads the
 * same as a name in `takenNames`, the first free "base (copy 2)",
 * "base (copy 3)" and so on, each cut to fit the 255 limit. Cutting a long
 * name could otherwise make two copies share one name. A copy of "Site (copy)"
 * counts on ("Site (copy 2)"), it never reads "Site (copy) (copy)" (#2570).
 */
export function freeCopyName(base, takenNames = []) {
  const taken = new Set([...takenNames].map(projectNameKey));
  const first = cleanProjectName(base).replace(/(?: \(copy(?: \d+)?\))+$/i, '') || base;
  for (let n = 1; n < 10000; n += 1) {
    const candidate = projectNameWithSuffix(first, n === 1 ? ' (copy)' : ` (copy ${n})`);
    if (!taken.has(projectNameKey(candidate))) return candidate;
  }
  return projectNameWithSuffix(first, ` (copy ${Date.now()})`);
}

/**
 * After a project comes back from Archive: when a live project the person can
 * see already has its name, give the restored one the first free "Name (2)",
 * the way Create refuses a name in use. Returns { from, to } when it renamed
 * the project, else null. Never throws: the restore itself already worked.
 *
 * `client` is the Supabase client (passed in so the tests need no network).
 */
export async function renameRestoredProjectIfTaken(client, projectId) {
  try {
    if (!client || !projectId) return null;
    const { data: restored, error } = await client.from('projects')
      .select('id, name, user_id').eq('id', projectId).maybeSingle();
    if (error || !restored?.name) return null;

    // Every live project the Projects list shows: the person's own, and the
    // ones shared with them (as useProjects reads them).
    const [owned, shared] = await Promise.all([
      client.from('projects').select('id, name')
        .eq('user_id', restored.user_id).is('user_archived_at', null).neq('id', projectId),
      client.from('project_collaborators').select('project_id')
        .eq('user_id', restored.user_id).eq('status', 'active'),
    ]);
    if (owned.error) return null;
    const others = [...(owned.data || [])];
    const sharedIds = [...new Set((shared.data || []).map((row) => row.project_id))]
      .filter((id) => id && id !== projectId && !others.some((p) => p.id === id));
    if (sharedIds.length) {
      const { data } = await client.from('projects').select('id, name')
        .in('id', sharedIds).is('user_archived_at', null);
      others.push(...(data || []));
    }

    const names = others.map((p) => p?.name).filter(Boolean);
    const next = freeProjectName(restored.name, names);
    if (projectNameKey(next) === projectNameKey(restored.name)) return null;
    const { data: renamed, error: renameError } = await client.from('projects')
      .update({ name: next, updated_at: new Date().toISOString() })
      .eq('id', projectId).eq('name', restored.name)
      .select('id');
    if (renameError || !renamed?.length) return null;
    return { from: restored.name, to: next };
  } catch {
    return null;
  }
}

/** The line that tells the person their restored project got a new name. */
export function restoredRenameNote({ from, to }) {
  return `“${from}” was restored as “${to}” because a project with that name already exists.`;
}

/**
 * What didn't go to Archive, or didn't come back, and why: "Couldn’t archive
 * Lobby. The problem is on our side…" The reason alone never said (KAL-1018).
 * '' when nothing failed.
 */
export function archiveTrouble(failed, { undo = false, many = 'items' } = {}) {
  const list = failed || [];
  if (!list.length) return '';
  const { item, error } = list[0] || {};
  const name = item?.name;
  const reason = error || 'Try again.';
  if (list.length === 1 && name && reason.includes(name)) return reason;
  if (!name) return error || `Some ${many} could not be ${undo ? 'restored' : 'archived'}.`;
  const subject = list.length === 1 ? name : `${list.length} ${many} including ${name}`;
  return `Couldn’t ${undo ? 'restore' : 'archive'} ${subject}. ${reason}`;
}

/**
 * The toast after Undo on "moved to Archive": the first error when something
 * did not come back, and always any "restored as Name (2)" note (#2488), so a
 * project that came back under a new name is said even when another failed.
 * Returns { message, type } or null when there is nothing to say.
 */
export function undoRestoreToast({ failed = [], notes = [] } = {}) {
  const noteText = (notes || []).filter(Boolean).join(' ');
  const firstError = archiveTrouble(failed, { undo: true, many: 'projects' });
  if (firstError) return { message: noteText ? `${firstError} ${noteText}` : firstError, type: 'error' };
  if (noteText) return { message: noteText, type: 'info' };
  return null;
}
