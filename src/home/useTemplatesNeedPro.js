// useTemplatesNeedPro — templates are Pro in the database (has_feature_access
// 'templates'), so every template save is turned down on Free. Returns a
// check for actions that would save templates (New template, Duplicate, the
// library's "Add them"): on a signed-in Free account it shows the Pro note
// and returns true, so the caller stops before making something that can't
// be kept (KAL-755). Signed out, templates live on this device, and while
// the plan is still loading it lets the action through; the save then says
// the same (templateSaveErrorText).
//
// Not tied to 'pro-lock' (off while paid plans are off): the database
// refuses either way. With pro-lock on it is the usual Pro prompt.
import { useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useProLock } from '../hooks/useProLock.js';
import { isFeatureOn } from '../featureFlags.js';
import { PAID_TIERS, PRO_LOCK_FLAG } from '../utils/proLock.js';
import { showToast } from '../utils/toast.js';
import { TEMPLATES_PRO_NOTE } from './templatePersistence.js';
import { isPurchaseUiHidden } from '../utils/accountPlatform.js';
import { OPEN_SETTINGS_EVENT } from './openSettings.js';

/** True on a signed-in account whose plan is known and is not paid. */
function planLockedFor(auth) {
  const authUser = auth?.user;
  if (!authUser || auth.loadingTier || auth.tierUserId !== authUser.id) return false;
  return !PAID_TIERS.includes(auth.tier);
}

/** For the up-front note on the Templates screen (no toast). */
export function useTemplatesPlanLocked() {
  return planLockedFor(useAuth());
}

const seePlans = () => window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { tab: 'subscription' } }));

/** The See plans action, or null where paid plans may not be shown. */
export const seePlansAction = () => (isPurchaseUiHidden() ? null : { label: 'See plans', onClick: seePlans });

/** The note as a toast, before an action or when a save was turned down. */
export function showTemplatesProNote() {
  const action = seePlansAction();
  showToast(TEMPLATES_PRO_NOTE, 'warn', { id: 'templates-need-pro', ...(action ? { action } : {}) });
}

export function useTemplatesNeedPro() {
  const auth = useAuth();
  const proLocked = useProLock();
  return useCallback(() => {
    if (!planLockedFor(auth)) return false;
    // #2332: the note offers See plans, the same way forward as Survey's.
    if (isFeatureOn(PRO_LOCK_FLAG)) return proLocked('templates');
    showTemplatesProNote();
    return true;
  }, [auth, proLocked]);
}
