// Keeps Survey's iPhone app in step with the App Store while someone is signed
// in (KAL-1087): src/mobile/phoneStore.js does the work. Nothing elsewhere.
import { useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { followSurveyStore, hasPhoneStore, surveyPlansApi } from '../mobile/phoneStore.js';
import { supabase } from '../supabaseClient';

export default function usePhoneStore() {
  const { user, refreshSubscriptionTier } = useAuth();
  const refresh = useRef(refreshSubscriptionTier);
  refresh.current = refreshSubscriptionTier;
  const userId = user?.is_anonymous ? null : user?.id;
  useEffect(() => {
    if (!userId || !supabase || !hasPhoneStore()) return undefined;
    return followSurveyStore({ api: surveyPlansApi(supabase), onPlan: () => refresh.current?.() });
  }, [userId]);
}
