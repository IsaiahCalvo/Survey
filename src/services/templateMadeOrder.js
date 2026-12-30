// The list on Home is newest first. Templates saved together for the first time
// get one and the same time from the server, and the tie used to fall to their
// random ids, so the list shuffled as the save landed. Each new one takes a time
// of its own here, in the order the list shows them, above what is already saved.
export function stampNewTemplates(templates, now = Date.now()) {
  const isNew = (t) => t && !t.supabaseId && !t.createdAt;
  const count = templates.filter(isNew).length;
  if (count === 0) return templates;
  const newest = templates.reduce((max, t) => Math.max(max, Date.parse(t?.createdAt || '') || 0), 0);
  let at = Math.max(now, newest) + count;
  return templates.map((t) => {
    if (!isNew(t)) return t;
    const createdAt = new Date(at).toISOString();
    at -= 1;
    return { ...t, createdAt };
  });
}

const madeAt = (row) => Date.parse(row?.config?.createdAt || '') || Date.parse(row?.created_at || '') || 0;

// Saved rows newest first, the same after a save as after a reload.
export function newestTemplatesFirst(rows) {
  return [...rows].sort((a, b) => madeAt(b) - madeAt(a) || String(a.id).localeCompare(String(b.id)));
}
