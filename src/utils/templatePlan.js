// #2287: which plans may change a template. The database allows a template
// update only with has_feature_access(user, 'templates'), which follows the
// plan's features (TIER_LIMITS in hooks/useSubscriptionLimits.js: Pro and
// Enterprise list 'templates', Developer has 'all'). Free does not.
export const PLANS_THAT_EDIT_TEMPLATES = Object.freeze(['pro', 'enterprise', 'developer']);

/** Whether this plan can change a template ('free' while the plan loads). */
export function planEditsTemplates(tier) {
  return PLANS_THAT_EDIT_TEMPLATES.includes(String(tier || 'free'));
}
