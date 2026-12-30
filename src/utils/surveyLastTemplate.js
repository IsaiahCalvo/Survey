// src/utils/surveyLastTemplate.js
//
// Owner 2026-10-07 (survey bar round): the Survey tab (desktop) and the dock's
// Survey button (phone) go straight back into the template you last used on
// THIS document; the template picker only opens the first time, or when that
// template has since been deleted. The memory is per document and lives on
// this device only (localStorage) - no database or schema change. Every
// storage call is wrapped: private mode, blocked site data or a full quota
// just means "nothing remembered", never an error.

export const SURVEY_LAST_TEMPLATE_KEY_PREFIX = 'survey:lastTemplate:';

function defaultStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

// Which document the memory belongs to: its id (every saved document has
// one); a local file that was never saved falls back to its path, then its
// name, so it still works on the desktop's local files and the dev route.
export function surveyMemoryDocumentKey(pdfFile, pdfFilePath = null) {
  if (pdfFile?.id !== undefined && pdfFile?.id !== null && pdfFile?.id !== '') return String(pdfFile.id);
  if (typeof pdfFilePath === 'string' && pdfFilePath) return `path:${pdfFilePath}`;
  if (typeof pdfFile?.name === 'string' && pdfFile.name) return `name:${pdfFile.name}`;
  return null;
}

export function surveyLastTemplateKey(documentId) {
  if (documentId === null || documentId === undefined || documentId === '') return null;
  return `${SURVEY_LAST_TEMPLATE_KEY_PREFIX}${documentId}`;
}

export function readLastSurveyTemplateId(documentId, storage = defaultStorage()) {
  const key = surveyLastTemplateKey(documentId);
  if (!key || !storage) return null;
  try {
    const value = storage.getItem(key);
    return typeof value === 'string' && value ? value : null;
  } catch {
    return null;
  }
}

export function rememberLastSurveyTemplate(documentId, templateId, storage = defaultStorage()) {
  const key = surveyLastTemplateKey(documentId);
  if (!key || !storage || templateId === null || templateId === undefined || templateId === '') return false;
  try {
    storage.setItem(key, String(templateId));
    return true;
  } catch {
    return false;
  }
}

export function forgetLastSurveyTemplate(documentId, storage = defaultStorage()) {
  const key = surveyLastTemplateKey(documentId);
  if (!key || !storage) return;
  try {
    storage.removeItem(key);
  } catch {
    /* nothing to forget */
  }
}

// The remembered template for this document, if it still exists in
// `templates`; otherwise null (and a stale id is forgotten, so the picker
// shows and the next pick is remembered fresh).
export function resolveLastSurveyTemplate(documentId, templates, storage = defaultStorage()) {
  const id = readLastSurveyTemplateId(documentId, storage);
  if (!id) return null;
  const list = Array.isArray(templates) ? templates : [];
  const match = list.find((template) => template && String(template.id) === id);
  if (!match) {
    // An empty list is "not loaded yet", not "deleted": keep the memory.
    if (list.length > 0) forgetLastSurveyTemplate(documentId, storage);
    return null;
  }
  return match;
}

// r5a #10 (2026-11-24): on a device that never opened this document (a fresh
// sign-in on the iPad) there is no memory, so Survey showed the template
// picker as if the walk were gone. The document's own Survey Markers say
// which template it uses: the one whose Modules hold the most of them.
export function templateForDocumentMarkers(markers, templates) {
  const list = Array.isArray(templates) ? templates : [];
  const counts = new Map();
  for (const marker of Object.values(markers || {})) {
    const moduleId = marker?.moduleId ?? marker?.spaceId;
    if (moduleId === null || moduleId === undefined || moduleId === '') continue;
    counts.set(String(moduleId), (counts.get(String(moduleId)) || 0) + 1);
  }
  if (counts.size === 0) return null;
  let best = null;
  let bestCount = 0;
  for (const template of list) {
    const modules = template?.modules || template?.spaces || [];
    const count = modules.reduce((sum, module) => sum + (counts.get(String(module?.id)) || 0), 0);
    if (count > bestCount) { best = template; bestCount = count; }
  }
  return best;
}

// KAL-1005: a document that opens straight from an import opens with Survey
// on, so the devices that just came in show. Each document of the import, once,
// whichever way it came: by a link, a job file or a pick in New / Import (KAL-1055).
const surveyOpensWith = new Set();

export function openWithSurvey(...documentIds) {
  for (const id of documentIds) if (id) surveyOpensWith.add(String(id));
}

export function takeOpenWithSurvey(documentId) {
  return surveyOpensWith.delete(String(documentId ?? ''));
}

// KAL-1005: Survey stays on from one document of a Project to the next, until
// the person leaves it. Kept for this visit only (sessionStorage).
const PROJECT_SURVEY_KEY = 'survey:onInProject';

function visitStorage() {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function surveyIsOnInProject(projectId, storage = visitStorage()) {
  try {
    return Boolean(projectId && storage && storage.getItem(PROJECT_SURVEY_KEY) === String(projectId));
  } catch {
    return false;
  }
}

export function keepSurveyOnInProject(projectId, on, storage = visitStorage()) {
  if (!projectId || !storage) return;
  try {
    if (on) storage.setItem(PROJECT_SURVEY_KEY, String(projectId));
    else if (surveyIsOnInProject(projectId, storage)) storage.removeItem(PROJECT_SURVEY_KEY);
  } catch {
    /* nothing kept */
  }
}
