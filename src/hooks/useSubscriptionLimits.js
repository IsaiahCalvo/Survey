/**
 * useSubscriptionLimits.js — tier-based quota checks against current usage.
 *
 * Exports TIER_LIMITS (free/pro/enterprise/developer caps + feature lists) and
 * useSubscriptionLimits(): reads the user's tier from useAuth, fetches project/
 * document/storage usage from Supabase, and returns guard helpers
 * (canCreateProject, canUploadDocument, canCreateTemplate/Region, hasFeatureAccess)
 * plus usage-percentage / remaining-quota / formatBytes utilities.
 *
 * Storage usage is GROUND TRUTH (KAL-390). It comes from the
 * get_actual_storage_usage() RPC, which sums the real object sizes in the
 * user's folder of the `documents` storage bucket. It deliberately does NOT
 * come from user_subscriptions.storage_used_bytes: that column is a running
 * total of client-supplied documents.file_size values maintained by triggers on
 * the documents table, so it drifts from reality (measured 38.6% low on
 * production, 2026-08-19) and would show the user a figure with no relation to
 * the bytes they are actually storing. See
 * supabase/migrations/20260819010000_kal390_usage_meter_ground_truth.sql.
 */
import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase, isSupabaseAvailable } from '../supabaseClient';
import { useAuth } from '../contexts/AuthContext';
import { coalesceRead } from './requestCoalescer.js';
import { useWalkthruPlan } from './useWalkthruPlan.js';
import { withUpgradeHint } from '../utils/accountPlatform';
import { failureWords } from '../utils/failureWords.js';

// "Free", "Pro": the plan's name as the pricing page writes it.
const planName = (tier) => { const t = String(tier || 'free'); return t.charAt(0).toUpperCase() + t.slice(1); };

/**
 * Subscription tier limits
 * These should match the database functions get_storage_limit(), get_project_limit(), etc.
 */
export const TIER_LIMITS = {
  free: {
    projects: 1,
    documents: 5,
    storage: 100 * 1024 * 1024, // 100 MB in bytes
    features: ['basic_annotations', 'pdf_viewer', 'layers'],
  },
  pro: {
    projects: 999999, // Unlimited
    documents: 999999, // Unlimited
    storage: 10 * 1024 * 1024 * 1024, // 10 GB in bytes
    features: [
      'basic_annotations', 'pdf_viewer', 'layers',
      'survey_tools', 'templates', 'regions', 'excel_export',
      'onedrive', 'advanced_tools', 'page_operations',
      'unlimited_projects', 'unlimited_documents',
      'sharing', 'live_editing'
    ],
  },
  enterprise: {
    projects: 999999, // Unlimited
    documents: 999999, // Unlimited
    storage: 100 * 1024 * 1024 * 1024, // 100 GB in bytes, for each person
    features: [
      'basic_annotations', 'pdf_viewer', 'layers',
      'survey_tools', 'templates', 'regions', 'excel_export',
      'onedrive', 'advanced_tools', 'page_operations',
      'unlimited_projects', 'unlimited_documents',
      'sharing', 'live_editing',
      // Pro is for a person, Enterprise for a company: the company console
      // (people, seats, shared storage pool, activity log) and company sign-on.
      // /mnt/project-files/security/pro-vs-enterprise.md has the full split.
      'company_workspace', 'seats', 'shared_storage', 'activity_log',
      'sso', 'priority_support'
    ],
  },
  developer: {
    projects: 999999,
    documents: 999999,
    storage: 100 * 1024 * 1024 * 1024, // 100 GB for testing
    features: ['all'],
  },
};

/**
 * Hook for checking subscription limits and current usage
 * Provides real-time validation before performing operations
 */
export const useSubscriptionLimits = () => {
  const { user, tier: userTier } = useAuth();
  const [usage, setUsage] = useState({
    projects: 0,
    documents: 0,
    storage: 0,
  });
  // The Kal Voe Suite turns on Pro with 100 GB, not Survey Pro's 10: only the
  // server knows which one was paid for (KAL-1047).
  const [proStorage, setProStorage] = useState(null);
  const walkthruPlan = useWalkthruPlan(user?.id, userTier);
  const limits = useMemo(() => {
    const own = TIER_LIMITS[userTier] || TIER_LIMITS.free;
    if (walkthruPlan) return { ...own, projects: TIER_LIMITS.pro.projects };
    return userTier === 'pro' && proStorage > own.storage ? { ...own, storage: proStorage } : own;
  }, [userTier, proStorage, walkthruPlan]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Fetch current usage from database. `coalesce:true` (boot) shares the
  // project-count + document-count + storage trio across the multiple live
  // useSubscriptionLimits consumers (Dashboard + UsageIndicator). The exposed
  // `refetch` calls with the default (bypass) so a deliberate refresh always
  // hits the network. See KAL-251.
  //
  // Call frequency matters here because the storage read is now a live scan:
  // get_actual_storage_usage() is STABLE and does a `LIKE` prefix match over
  // storage.objects, so it is more expensive than reading a counter column.
  // It is NOT in a render loop — this runs once per signed-in user (the effect
  // below keys on the user id, not the user object, so AuthContext re-emitting
  // an equal user does not refire it), boot calls are coalesced across the
  // Dashboard and UsageIndicator consumers, and the only other caller is the
  // explicit refresh in Dashboard. Nothing polls it.
  const userId = user?.id ?? null;
  const fetchUsage = useCallback(async ({ coalesce = false } = {}) => {
    if (!userId || !isSupabaseAvailable()) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);

      const runUsageQuery = async () => {
        // These three reads are independent — run them concurrently instead of
        // as a 3-round-trip waterfall. Supabase resolves (never rejects) with
        // {data,error}, so error checks below preserve the original throw order.
        const [projectRes, documentRes, storageRes] = await Promise.all([
          supabase.from('projects').select('*', { count: 'exact', head: true }).eq('user_id', userId),
          supabase.from('documents').select('*', { count: 'exact', head: true }).eq('user_id', userId),
          // Ground truth: real bytes in the user's storage folder. The RPC is
          // SECURITY DEFINER and self-scopes to auth.uid(), so p_user_id is
          // only a readability aid — a caller cannot read anyone else's total.
          supabase.rpc('get_actual_storage_usage', { p_user_id: userId }),
        ]);

        if (projectRes.error) throw projectRes.error;
        if (documentRes.error) throw documentRes.error;
        // No silent fallback to user_subscriptions.storage_used_bytes if this
        // fails. That counter is known-wrong; showing it would be worse than
        // surfacing the error, because the user cannot tell a stale meter from
        // a broken one.
        if (storageRes.error) throw storageRes.error;

        const projectCount = projectRes.count;
        const documentCount = documentRes.count;

        return {
          projects: projectCount || 0,
          documents: documentCount || 0,
          // The RPC returns a bigint, which PostgREST may serialize as a
          // string once it exceeds 2^53 — coerce before it reaches the meter.
          storage: Number(storageRes.data) || 0,
        };
      };

      const next = coalesce
        ? await coalesceRead(`usage:${userId}`, runUsageQuery)
        : await runUsageQuery();

      setUsage(next);
      setError(null);
    } catch (err) {
      console.error('Error fetching usage:', err);
      setError(failureWords('Could not load usage.', err));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchUsage({ coalesce: true });
  }, [fetchUsage]);

  useEffect(() => {
    setProStorage(null);
    if (!userId || userTier !== 'pro' || !isSupabaseAvailable()) return undefined;
    let live = true;
    coalesceRead(`storage-limit:${userId}`, async () => supabase.rpc('get_storage_limit', { p_user_id: userId }))
      .then((res) => { if (live && !res?.error) setProStorage(Number(res?.data) || null); })
      .catch(() => {}); // Survey Pro's own limit stands
    return () => { live = false; };
  }, [userId, userTier]);

  /**
   * Check if user can create a new project
   * @param {number} known - Projects of theirs this device knows of: with no
   *   connection the count above was never read, or misses what waits here.
   * @returns {Object} { allowed: boolean, reason: string }
   */
  const canCreateProject = useCallback((known = 0) => {
    if (Math.max(usage.projects, known) < limits.projects) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: withUpgradeHint(`You've reached the limit of ${limits.projects} project${limits.projects > 1 ? 's' : ''} on the ${planName(userTier)} plan.`, 'Upgrade to Pro for unlimited projects.'),
    };
  }, [usage.projects, limits.projects, userTier]);

  /**
   * Check if user can upload a new document
   * @param {number} fileSize - Size of file in bytes
   * @param {object} [counts] - `known`: as above; `adding`: how many files
   * @returns {Object} { allowed: boolean, reason: string }
   */
  const canUploadDocument = useCallback((fileSize = 0, { known = 0, adding = 1 } = {}) => {
    // Check document count limit
    if (Math.max(usage.documents, known) + adding > limits.documents) {
      return {
        allowed: false,
        reason: withUpgradeHint(`You've reached the limit of ${limits.documents} document${limits.documents > 1 ? 's' : ''} on the ${planName(userTier)} plan.`, 'Upgrade to Pro for unlimited documents.'),
      };
    }

    // Check storage limit
    const newTotal = usage.storage + fileSize;
    if (newTotal > limits.storage) {
      const usedMB = (usage.storage / (1024 * 1024)).toFixed(1);
      const limitMB = (limits.storage / (1024 * 1024)).toFixed(0);
      const fileMB = (fileSize / (1024 * 1024)).toFixed(1);

      return {
        allowed: false,
        reason: withUpgradeHint(`Not enough storage. You're using ${usedMB}MB of ${limitMB}MB. This file (${fileMB}MB) would exceed your limit.`, 'Upgrade to Pro for 10GB of storage.'),
      };
    }

    return { allowed: true };
  }, [usage.documents, usage.storage, limits.documents, limits.storage, userTier]);

  /**
   * Check if user can create a template
   * @returns {Object} { allowed: boolean, reason: string }
   */
  const canCreateTemplate = useCallback(() => {
    if (limits.features.includes('templates') || limits.features.includes('all')) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: withUpgradeHint('Custom survey templates are part of the Pro plan.', 'Upgrade to Pro to create them.'),
    };
  }, [limits.features]);

  /**
   * Check if user can create a region/space
   * @returns {Object} { allowed: boolean, reason: string }
   */
  const canCreateRegion = useCallback(() => {
    if (limits.features.includes('regions') || limits.features.includes('all')) {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: withUpgradeHint('Survey regions are part of the Pro plan.', 'Upgrade to Pro to use them.'),
    };
  }, [limits.features]);

  /**
   * Check if user has access to a specific feature
   * @param {string} featureName - Feature to check
   * @returns {boolean}
   */
  const hasFeatureAccess = useCallback((featureName) => {
    return limits.features.includes(featureName) || limits.features.includes('all');
  }, [limits.features]);

  /**
   * Get usage percentage for a metric
   * @param {string} metric - 'projects', 'documents', or 'storage'
   * @returns {number} Percentage (0-100)
   */
  const getUsagePercentage = useCallback((metric) => {
    // Only project and document counts use the unlimited sentinel.
    // The smallest storage limit is already 104,857,600 bytes.
    if (!limits[metric] || (metric !== 'storage' && limits[metric] >= 999999)) return 0;
    return Math.min(100, (usage[metric] / limits[metric]) * 100);
  }, [usage, limits]);

  /**
   * Format bytes to human-readable string
   * @param {number} bytes
   * @returns {string}
   */
  const formatBytes = useCallback((bytes) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    // "10 GB", as the plan card says it, never "10.0 GB".
    return `${(bytes / Math.pow(k, i)).toFixed(i >= 2 ? 1 : 0).replace(/\.0$/, '')} ${sizes[i]}`;
  }, []);

  /**
   * Get remaining quota for a metric
   * @param {string} metric - 'projects', 'documents', or 'storage'
   * @returns {number}
   */
  const getRemainingQuota = useCallback((metric) => {
    if (metric !== 'storage' && limits[metric] >= 999999) return 999999; // Unlimited
    return Math.max(0, limits[metric] - usage[metric]);
  }, [usage, limits]);

  return {
    usage,
    limits,
    loading,
    error,
    canCreateProject,
    canUploadDocument,
    canCreateTemplate,
    canCreateRegion,
    hasFeatureAccess,
    getUsagePercentage,
    formatBytes,
    getRemainingQuota,
    // Zero-arg wrapper (matches useDocuments/useTemplates) so a deliberate
    // refetch always bypasses the coalescer and no caller can pass coalesce:true
    // through the public surface.
    refetch: () => fetchUsage(),
    tier: userTier || 'free',
  };
};
