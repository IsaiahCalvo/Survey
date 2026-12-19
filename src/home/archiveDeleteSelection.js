import { countLabel } from './countLabel.js';

// Projects are selected as a unit. Their files are also permanently deleted.
export function archiveDeleteSummary(items) {
  const projects = items.filter((item) => item.type === 'project');
  const templates = items.filter((item) => item.type === 'template').length;
  // The list can omit archived files from a different archive group in
  // the same project. Count direct picks only and warn about the full scope.
  const files = items.filter((item) => item.type === 'document').length;
  const parts = [
    projects.length && countLabel(projects.length, 'project'),
    templates && countLabel(templates, 'template'),
    files && countLabel(files, 'file'),
  ].filter(Boolean);
  const list = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts[0];
  if (!projects.length) return `Delete ${list}?`;
  const scope = projects.length === 1 ? 'this project' : 'these projects';
  return `Delete ${list}? This also deletes all archived files in ${scope}, including files archived separately.`;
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
