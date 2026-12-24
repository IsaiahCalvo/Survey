import { countLabel } from './countLabel.js';

// The confirm's title names the one thing, or counts what was picked. A
// project's files are not in the count: the list can leave some out, so the
// message warns about them all instead (deleteForeverMessage).
export function archiveDeleteTitle(items) {
  if (items.length === 1) return `Delete “${items[0].name}” forever?`;
  const projects = items.filter((item) => item.type === 'project').length;
  const templates = items.filter((item) => item.type === 'template').length;
  const files = items.filter((item) => item.type === 'document').length;
  const parts = [
    projects && countLabel(projects, 'project'),
    templates && countLabel(templates, 'template'),
    files && countLabel(files, 'document'),
  ].filter(Boolean);
  const list = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts[0];
  return `Delete ${list} forever?`;
}

// A background refresh can replace a cached project while the dialog is
// open. Equal counts are not enough if different files would be deleted.
export function sameArchiveTargets(before, now) {
  if (!before || before.length !== now.length) return false;
  const byId = new Map(now.map((item) => [item.id, item]));
  return before.every((item) => {
    const current = byId.get(item.id);
    return current && current.type === item.type && current.archiveGroupId === item.archiveGroupId
      && current.archivedAt === item.archivedAt && current.childCount === item.childCount
      && (item.type !== 'project' || sameArchiveTargets(item.children || [], current.children || []));
  });
}
