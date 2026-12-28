/* Project invite + collaborator service.
 *
 * Mirrors documentInviteService.js exactly, against the project tables/RPCs
 * added in migration 20260701120000_project_template_sharing.sql:
 *   - `project_invites` table (owner-gated RLS)
 *   - kal31_accept_project_invite / kal31_resend_project_invite /
 *     kal31_revoke_project_invite RPCs
 *   - `project_collaborators` (owner-gated INSERT/UPDATE/DELETE,
 *     viewer-gated SELECT — RLS enforces gating, not this layer).
 *
 * Same locked KAL-31 semantics as documents:
 *   - Roles are exactly viewer | editor | owner.
 *   - Only owners can invite, revoke, resend, or remove.
 *   - Free invitees accepted as viewer; intended_role preserved for upgrade.
 *   - Invites expire after 7 days; resend refreshes the window.
 */
import { inIdChunks } from '../utils/inIdChunks.js';
import { supabase } from '../supabaseClient';
import { ALREADY_INVITED_WORDS, hasPendingInvite } from './pendingInviteCheck.js';
import { withTimeout } from '../utils/accountPlatform.js';
import { buildInviteUrl } from './documentInviteService';
import {
  inviteEmailFailureMessage,
  sendInviteEmailSmart,
} from './shareEmailService';
import { failureWords } from '../utils/failureWords.js';
import { inviteCheckFailedStatus } from './inviteCheckStatus.js';

// Re-export so UI layers can import one URL builder per service. Project and
// template invites share the /invite/<token> URL space with documents — the
// accept page resolves the token across all three kinds.
export { buildInviteUrl };

// 'commenter': owner 2026-11-24, offered by the Nightly pickers only.
const ROLE_SET = new Set(['viewer', 'commenter', 'editor', 'owner']);
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function normalizeRole(role) {
  if (!role) return 'viewer';
  const lower = String(role).toLowerCase();
  return ROLE_SET.has(lower) ? lower : 'viewer';
}

function newToken() {
  // 32-hex-char (128-bit) secure random invite token. FAIL CLOSED: never fall
  // back to weak Math.random() — a guessable invite token (persisted + emailed)
  // is a real security hole, and crypto.getRandomValues is present in every
  // browser/Electron build we ship. (Mirrors documentInviteService.)
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    throw new Error('secure RNG unavailable — refusing to mint a guessable invite token');
  }
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Create a project invite. If `email` is provided, the invite is email-bound
 * and acceptance requires the signed-in account email to match. If `email`
 * is null/empty, the invite is link-only.
 *
 * @returns {Promise<{success: boolean, invite?: object, error?: string}>}
 */
export async function createProjectInvite({ projectId, role, email = null, currentUser, projectName = null, inviterName = null, message = '' }) {
  if (!projectId) return { success: false, error: 'Missing projectId' };
  if (!currentUser?.id) return { success: false, error: 'Must be signed in' };

  const normRole = normalizeRole(role);
  const token = newToken();
  const expiresAt = new Date(Date.now() + SEVEN_DAYS_MS).toISOString();

  const row = {
    project_id: projectId,
    token,
    role: normRole,
    intended_role: normRole,
    target_email: email ? String(email).toLowerCase().trim() : null,
    created_by: currentUser.id,
    expires_at: expiresAt,
  };

  if (row.target_email && await hasPendingInvite(supabase, { table: 'project_invites', column: 'project_id', id: projectId, email: row.target_email })) {
    return { success: false, alreadyInvited: true, error: ALREADY_INVITED_WORDS };
  }

  const controller = new AbortController();
  let data;
  try {
    const result = await withTimeout(
      supabase.from('project_invites').insert(row).select().abortSignal(controller.signal).single(),
      10_000,
      "Survey couldn't confirm that the project invite was created. Check Manage Team before trying again.",
    );
    if (result.error) {
      console.error('[KAL-31] createProjectInvite failed:', result.error);
      return { success: false, error: failureWords('Could not create the invite', result.error) };
    }
    data = result.data;
  } catch (err) {
    controller.abort();
    return { success: false, error: failureWords('Could not create the invite', err) };
  }

  // GOAL-1: one server-side call — recipient/role/URL derived from the row.
  // Keep the row retryable and report delivery separately if the transport
  // fails; creating a token is not the same as sending an email.
  if (email) {
    let emailResult;
    try {
      emailResult = await sendInviteEmailSmart({
        token: data.token,
        kind: 'project',
        name: projectName || '',
        inviterName: inviterName || currentUser.email || 'A Survey user',
        message,
      });
    } catch (mailErr) {
      emailResult = {
        success: false,
        retryable: false,
        deliveryUncertain: true,
        error: failureWords('The email could not be sent', mailErr),
      };
    }
    if (!emailResult?.success) {
      console.warn('[KAL-31] project invite email was not sent:', emailResult?.error || 'unknown failure');
      return {
        success: false,
        invite: data,
        emailSent: false,
        retryable: emailResult?.retryable !== false,
        error: inviteEmailFailureMessage(emailResult, {
          completedAction: 'The project invite was created',
          retryInstruction: 'Try again from Manage Team.',
        }),
      };
    }
  }

  return { success: true, invite: data, emailSent: email ? true : null };
}

/**
 * List invites for a project (owners only — RLS enforces this).
 */
export async function listProjectInvites(projectId) {
  if (!projectId) return { data: [], error: null };
  const { data, error } = await supabase
    .from('project_invites')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });
  if (error) {
    console.error('[KAL-31] listProjectInvites failed:', error);
    return { data: [], error };
  }
  return { data: data || [], error: null };
}

/**
 * Revoke a pending project invite.
 */
export async function revokeProjectInvite(inviteId) {
  const { data, error } = await supabase.rpc('kal31_revoke_project_invite', { invite_id: inviteId });
  if (error) return { success: false, error: failureWords('Could not revoke the invite', error) };
  return { success: !!data };
}

/**
 * Retry a project invite using its stable delivery generation. Pass
 * forceNewDelivery only for an intentional additional copy; ordinary retries
 * (including a lost HTTP response) remain idempotent.
 */
export async function resendProjectInvite(
  inviteId,
  { projectName = null, inviterName = null, forceNewDelivery = false, message = '' } = {},
) {
  const { data, error } = forceNewDelivery
    ? await supabase.rpc('rotate_invite_email_delivery', {
      p_kind: 'project',
      p_invite_id: inviteId,
    })
    : await supabase.rpc('kal31_resend_project_invite', { invite_id: inviteId });
  if (error) return { success: false, error: failureWords('Could not resend the invite', error) };
  if (forceNewDelivery && !data?.expiresAt) {
    return { success: false, error: 'Could not start a new project invite delivery.' };
  }
  const expiresAt = forceNewDelivery ? data.expiresAt : data;
  // Reload the invite row so we can email it again.
  try {
    const { data: row, error: rowError } = await supabase
      .from('project_invites')
      .select('*')
      .eq('id', inviteId)
      .single();
    if (rowError || !row) {
      return {
        success: false,
        expiresAt,
        emailSent: false,
        retryable: true,
        error: 'The project invite was refreshed, but its email details could not be loaded. Try again.',
      };
    }
    if (row?.target_email && row?.token) {
      const emailResult = await sendInviteEmailSmart({
        token: row.token,
        kind: 'project',
        name: projectName || '',
        inviterName: inviterName || 'A Survey user',
        message,
      });
      if (!emailResult?.success) {
        return {
          success: false,
          expiresAt,
          emailSent: false,
          retryable: emailResult?.retryable !== false,
          error: inviteEmailFailureMessage(emailResult, {
            completedAction: 'The project invite was refreshed',
            retryInstruction: 'Try again.',
          }),
        };
      }
      return {
        success: true,
        expiresAt,
        emailSent: true,
      };
    }
    return { success: true, expiresAt, emailSent: null };
  } catch (mailErr) {
    console.warn('[KAL-31] project resend email failed:', mailErr?.message || mailErr);
    const emailResult = {
      success: false,
      retryable: false,
      deliveryUncertain: true,
      error: failureWords('The email could not be sent', mailErr),
    };
    return {
      success: false,
      expiresAt,
      emailSent: false,
      retryable: false,
      error: inviteEmailFailureMessage(emailResult, {
        completedAction: 'The project invite was refreshed',
        retryInstruction: 'Try again.',
      }),
    };
  }
}

/**
 * Accept a project invite token. Returns one of: accepted | wrong_account |
 * invalid | expired | revoked | already_accepted, with the effective role
 * actually granted (which may be 'viewer' for free users invited as
 * editor/owner — `upgradeRequired` will be true in that case).
 */
export async function acceptProjectInvite(token) {
  if (!token) return { status: 'invalid' };
  const { data, error } = await supabase.rpc('kal31_accept_project_invite', { invite_token: token });
  if (error) {
    console.error('[KAL-31] acceptProjectInvite failed:', error);
    return { status: inviteCheckFailedStatus(error), error };
  }
  const row = Array.isArray(data) ? data[0] : data;
  return {
    status: row?.status || 'invalid',
    projectId: row?.project_id || null,
    effectiveRole: row?.effective_role || null,
    intendedRole: row?.intended_role || null,
    upgradeRequired: !!row?.upgrade_required,
  };
}

// ============================================
// COLLABORATOR OPERATIONS
// (mirror the document versions in documentAnnotationService.js;
//  RLS enforces owner-gating on writes, viewer-gating on reads)
// ============================================

/**
 * Get active collaborators for a project.
 */
/**
 * Put each person's account name (and email, where the row has none) on
 * project_collaborators rows, so team lists read "Cal Tester", not "qa-c" or
 * "Teammate" (audit r5b #2, #5). Best effort: without the lookup the rows
 * come back as they were.
 */
async function withPeopleNames(rows, projectIds) {
  const ids = [...new Set((projectIds || []).filter(Boolean))];
  if (!rows.length || !ids.length) return rows;
  try {
    const { data, error } = await supabase.rpc('project_people_names', { p_project_ids: ids });
    if (error || !Array.isArray(data)) return rows;
    const byUser = new Map(data.map((p) => [String(p.user_id), p]));
    return rows.map((row) => {
      const person = byUser.get(String(row.user_id));
      if (!person) return row;
      return { ...row, name: person.name || row.name || null, email: row.email || person.email || null };
    });
  } catch {
    return rows;
  }
}

/** The people of one project by user id: name and email (owner included). */
export async function listProjectPeopleNames(projectIds) {
  const ids = [...new Set((projectIds || []).filter(Boolean))];
  if (!ids.length) return [];
  try {
    const { data, error } = await supabase.rpc('project_people_names', { p_project_ids: ids });
    return error || !Array.isArray(data) ? [] : data;
  } catch {
    return [];
  }
}

export async function getProjectCollaborators(projectId) {
  if (!projectId) return { data: [], error: null };

  const { data, error } = await supabase
    .from('project_collaborators')
    .select('*')
    .eq('project_id', projectId)
    .eq('status', 'active');

  if (error) {
    console.error('[KAL-31] Error fetching project collaborators:', error);
    return { data: [], error };
  }

  return { data: await withPeopleNames(data || [], [projectId]), error: null };
}

/**
 * Get active collaborators for MANY projects in one query — used by the hub
 * project tree so member counts / team panels reflect real data without one
 * round-trip per project. Returns the raw rows; callers group by project_id.
 */
export async function listProjectCollaboratorsForProjects(projectIds) {
  const ids = (Array.isArray(projectIds) ? projectIds : []).filter(Boolean);
  if (!ids.length) return { data: [], error: null };

  const { data, error } = await inIdChunks(ids, (chunk) => supabase
    .from('project_collaborators')
    .select('*')
    .in('project_id', chunk)
    .eq('status', 'active'));

  if (error) {
    console.error('[KAL-31] Error fetching collaborators for projects:', error);
    return { data: [], error };
  }

  return { data: await withPeopleNames(data || [], ids), error: null };
}

const NOT_ALLOWED_MESSAGE = 'Only a project owner can change or remove people.';

/**
 * Update a project collaborator's role.
 * @param {string} projectId
 * @param {string} userId
 * @param {string} newRole - 'viewer' | 'editor' | 'owner'
 */
export async function updateProjectCollaboratorRole(projectId, userId, newRole) {
  const { data, error } = await supabase
    .from('project_collaborators')
    .update({ role: normalizeRole(newRole) })
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .select('user_id');

  if (error) {
    console.error('[KAL-31] Error updating project collaborator role:', error);
    return { success: false, error };
  }
  // Row-level security turns a non-owner's change into a silent no-op (zero
  // rows, no error): report it, or the screen says "Updated" and the
  // role-change email still goes out (deep test 2026-11-10).
  if (!data?.length) return { success: false, error: NOT_ALLOWED_MESSAGE };

  return { success: true };
}

/**
 * Remove a collaborator from a project.
 */
export async function removeProjectCollaborator(projectId, userId) {
  const { data, error } = await supabase
    .from('project_collaborators')
    .delete()
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .select('user_id');

  if (error) {
    console.error('[KAL-31] Error removing project collaborator:', error);
    return { success: false, error };
  }
  if (!data?.length) return { success: false, error: NOT_ALLOWED_MESSAGE };

  return { success: true };
}
