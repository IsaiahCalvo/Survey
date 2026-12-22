// The project, list and issue open on the Projects tab, kept for this browser
// tab (sessionStorage), so a reload stays where the person was (#2555). It
// used to land on the first project of the list. Per account: another person
// signing in on this tab never starts from it.
const KEY = 'survey.hubPlace';

const storage = () => {
  try { return typeof sessionStorage !== 'undefined' ? sessionStorage : null; } catch { return null; }
};

/** { projectId, list, itemId } saved by this person in this tab, or null. */
export function readHubPlace(userId, store = storage()) {
  if (!userId) return null;
  try {
    const saved = JSON.parse(store?.getItem(KEY) || 'null');
    if (!saved || saved.userId !== userId || typeof saved.projectId !== 'string') return null;
    return {
      projectId: saved.projectId,
      list: typeof saved.list === 'string' ? saved.list : 'files',
      itemId: typeof saved.itemId === 'string' ? saved.itemId : null,
    };
  } catch {
    return null;
  }
}

export function saveHubPlace(userId, { projectId, list = 'files', itemId = null } = {}, store = storage()) {
  if (!userId || typeof projectId !== 'string') return;
  try {
    store?.setItem(KEY, JSON.stringify({ userId, projectId, list, itemId }));
  } catch { /* storage full or blocked: a reload opens the first project */ }
}
