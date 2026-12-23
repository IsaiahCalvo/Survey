/* Template edits that are not saved yet, kept on this device.

   Leaving the Templates editor (another tab, a quit) saves its edits to the
   server. With no connection that save fails, and the edits were gone with the
   editor: a template made on a jobsite was lost on quit, with no word. Each
   save now leaves a copy here first and takes it away once it lands or the
   person presses Cancel. The editor opens from the copy, Save bar up. */
const KEY = 'survey.templatesDraft.v1';

export function writeTemplatesDraft(userId, { bases, ...draft }) {
  if (!userId) return null;
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    globalThis.localStorage.setItem(KEY, JSON.stringify({ id, userId, ...draft, bases: [...bases] }));
    return id;
  } catch { return null; } // full or blocked storage: as before
}

export function readTemplatesDraft(userId) {
  try {
    const draft = JSON.parse(globalThis.localStorage.getItem(KEY) || 'null');
    if (!userId || draft?.userId !== userId || !Array.isArray(draft.rich)) return null;
    return { ...draft, bases: new Map(draft.bases || []) };
  } catch { return null; }
}

/* `id`: only the copy that save left (a newer save's copy stays). */
export function clearTemplatesDraft(userId, id = null) {
  try {
    const draft = JSON.parse(globalThis.localStorage.getItem(KEY) || 'null');
    if (draft && draft.userId === userId && (!id || draft.id === id)) globalThis.localStorage.removeItem(KEY);
  } catch { /* blocked storage */ }
}
