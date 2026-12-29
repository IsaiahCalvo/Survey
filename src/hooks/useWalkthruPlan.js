import { useEffect, useState } from 'react';
import { isSupabaseAvailable, supabase } from '../supabaseClient';

/**
 * True for someone on Survey Free who pays for Walkthru. Projects are shared
 * by the three apps, and the database lets them make any number and invite
 * people (get_project_limit, project_invites_need_paid_plan), so Survey must
 * not tell them to upgrade first (KAL-1046). Survey's own tools stay Free.
 */
export function useWalkthruPlan(userId, tier) {
  const [paidFor, setPaidFor] = useState(null);
  const ask = Boolean(userId) && String(tier || 'free').toLowerCase() === 'free';
  useEffect(() => {
    if (!ask || !isSupabaseAvailable()) return undefined;
    let live = true;
    Promise.resolve(supabase.rpc('has_walkthru_paid_plan', { p_user_id: userId }))
      .then((res) => { if (live && !res?.error) setPaidFor(res?.data === true ? userId : null); })
      .catch(() => {}); // Not known: the Free words stand, as before.
    return () => { live = false; };
  }, [ask, userId]);
  return ask && paidFor === userId;
}
