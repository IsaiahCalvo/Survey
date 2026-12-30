// Which survey the Share menu exports (KAL-1001). The Excel row used to show
// only while Survey was on with a Template picked, so most people never saw it.
// With Survey off, this is the Template Survey would open with: the one last
// used on this document, else the one its Survey Markers belong to. Reads only.
import { readLastSurveyTemplateId, templateForDocumentMarkers } from './surveyLastTemplate.js';

export function templateHasItems(template, markers) {
  const moduleIds = new Set((template?.modules || template?.spaces || []).map((module) => String(module?.id)));
  if (moduleIds.size === 0) return false;
  return Object.values(markers || {}).some((marker) => moduleIds.has(String(marker?.moduleId ?? marker?.spaceId)));
}

/**
 * The Template whose items Share exports, or null when no survey item is on
 * the document. `selected` is the one open in Survey now; `versionOf` gives
 * the version of a Template this document keeps.
 */
export function surveyTemplateForShare({ selected = null, templates = [], markers = {}, documentKey = null, versionOf = null, storage } = {}) {
  if (!markers || Object.keys(markers).length === 0) return null;
  if (selected) return templateHasItems(selected, markers) ? selected : null;
  const list = (Array.isArray(templates) ? templates : []).map((template) => versionOf?.(template) || template);
  const lastId = readLastSurveyTemplateId(documentKey, storage);
  const last = lastId ? list.find((template) => String(template?.id) === lastId) : null;
  if (last && templateHasItems(last, markers)) return last;
  return templateForDocumentMarkers(markers, list);
}
