import {
  getSpaceIdForRegionFromSpaces,
  isAnnotationVisibleInSurveyMode,
  isScopedToRegion,
  isScopedToSurvey,
} from './annotationVisibilityRules.js';
import {
  hiddenLayerIdSet,
  isOnHiddenLayer,
  normalizeLayerState,
  resolveLayerId,
} from './layers.js';

function templateHasModule(template, moduleId) {
  if (!template || moduleId == null) return false;
  const modules = Array.isArray(template.modules)
    ? template.modules
    : (Array.isArray(template.spaces) ? template.spaces : []);
  return modules.some((mod) => mod?.id === moduleId);
}

/**
 * Decide what viewer visibility state must change so a mark picked from the
 * Annotations list is actually drawn on screen before its selection handles
 * appear (#1858). Pure so Node unit tests can cover every scope combination.
 *
 * @param {object|null|undefined} obj  the annotation object being opened
 * @param {object} context
 * @returns {{
 *   surveyAction: 'enter' | 'exit' | null,
 *   moduleId: string | null,
 *   template: object | null,
 *   unhideLayerId: string | null,
 *   activateSpaceId: string | null,
 * }}
 */
export function planMarkupVisibilityReveal(obj, {
  showSurveyPanel = false,
  selectedModuleId = null,
  templates = [],
  selectedTemplate = null,
  spaces = [],
  activeSpaceId = null,
  layerState = null,
  layersEnabled = false,
} = {}) {
  const plan = {
    surveyAction: null,
    moduleId: null,
    template: null,
    unhideLayerId: null,
    activateSpaceId: null,
  };
  if (!obj || typeof obj !== 'object') return plan;

  const moduleId = obj.moduleId ?? null;
  const regionId = obj.regionId ?? null;
  const visibleInSurvey = isAnnotationVisibleInSurveyMode({
    moduleId,
    regionId,
    showSurveyPanel,
    selectedModuleId,
    annotation: obj,
  });

  if (!visibleInSurvey) {
    if (isScopedToSurvey(moduleId)) {
      const matchedTemplate = templateHasModule(selectedTemplate, moduleId)
        ? selectedTemplate
        : (Array.isArray(templates) ? templates.find((tpl) => templateHasModule(tpl, moduleId)) || null : null);
      plan.surveyAction = 'enter';
      plan.moduleId = moduleId;
      plan.template = matchedTemplate;
    } else if (!isScopedToRegion(regionId)) {
      plan.surveyAction = 'exit';
    }
  }

  if (layersEnabled && layerState) {
    const normalized = normalizeLayerState(layerState);
    const hidden = hiddenLayerIdSet(normalized);
    if (isOnHiddenLayer(obj, hidden)) {
      plan.unhideLayerId = resolveLayerId(obj, normalized);
    }
  }

  if (isScopedToRegion(regionId)) {
    const ownerSpaceId = getSpaceIdForRegionFromSpaces(regionId, spaces);
    if (ownerSpaceId && ownerSpaceId !== activeSpaceId) {
      plan.activateSpaceId = ownerSpaceId;
    }
  }

  return plan;
}
