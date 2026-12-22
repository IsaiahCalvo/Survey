/**
 * measureScaleHistory.js — setting a page scale as one Undo step (KAL-975).
 *
 * The scale of a page with no measurements lives only in the document's
 * synced meta (measureScale.js MEASURE_SCALES_META_KEY). Undo used to put back
 * only the marks, so after "All pages" the bare pages kept the new scale. This
 * child rides the step's fabric:document-batch beside the page changes, like
 * the Survey Marker one (surveyMarkerFamily.js):
 *   { type, pageNumber, allPages, before, after,  document meta { all, pages }
 *     from, to,                                   the page's scale either side
 *     defaultBefore, defaultAfter }               only with "Set as default"
 */
import { normalizeMeasureScaleMeta } from './measureScale.js';

export const MEASURE_SCALE_HISTORY_TYPE = 'measure-scale:set';

export function invertMeasureScaleAction(action) {
  if (action?.type !== MEASURE_SCALE_HISTORY_TYPE) return null;
  return {
    ...action,
    before: action.after,
    after: action.before,
    from: action.to,
    to: action.from,
    ...('defaultAfter' in action ? { defaultBefore: action.defaultAfter, defaultAfter: action.defaultBefore } : {}),
  };
}

/** The scale child of a step (or of an Undo / Redo of it), or null. */
export function measureScaleActionOf(action) {
  if (!action || typeof action !== 'object') return null;
  if (action.type === MEASURE_SCALE_HISTORY_TYPE) return action;
  if (action.type !== 'fabric:document-batch') return null;
  for (const child of action.actions || []) {
    const found = measureScaleActionOf(child);
    if (found) return found;
  }
  return null;
}

/**
 * The document's scales after a step. A one-page step touches only its page,
 * so a scale someone else set on another page meanwhile stays.
 */
export function applyMeasureScaleAction(meta, action) {
  const after = normalizeMeasureScaleMeta(action?.after);
  if (action?.allPages) return after;
  const current = normalizeMeasureScaleMeta(meta);
  const key = String(Number(action?.pageNumber));
  const pages = { ...current.pages };
  if (after.pages[key]) pages[key] = after.pages[key]; else delete pages[key];
  return { all: current.all, pages };
}
