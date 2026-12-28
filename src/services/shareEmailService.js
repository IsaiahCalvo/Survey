/* KAL-31 — Phase C share-email helper.
 *
 * Thin wrapper over the deployed `send-email` Supabase Edge Function. The
 * function already handles Resend authentication via the `RESEND_API_KEY`
 * function secret. Callers just provide template + data. Permission-change
 * and removal notifications remain best-effort; invitation delivery reports
 * a definite failure or an uncertain outcome to its caller.
 */
import { supabase } from '../supabaseClient';
import { withTimeout } from '../utils/accountPlatform.js';

const INVITE_EMAIL_TIMEOUT_MS = 15_000;

// Copied invite links use the same site as the invite emails
// (send-invite-email's CANONICAL_ORIGIN), on every channel: the desktop app
// (file://) and phones (capacitor://) have no web address of their own, and
// an emailed link always opens the live app, so a copied one does too. Kept
// inline, not imported, because tests load this file on its own; the other
// invite service holds the same lines and tests/inviteLinkOrigin.test.mjs
// checks both.
const INVITE_LINK_ORIGIN = 'https://survey.kalvoe.com';
function currentInviteLinkOrigin() {
  return INVITE_LINK_ORIGIN;
}

// Same address as the invite emails (desktop and phone builds have no web
// origin of their own).
function appOrigin() {
  return currentInviteLinkOrigin();
}

async function invokeSendEmail({ to, subject, template, data }) {
  if (!to || !template) return { success: false, error: 'missing to/template' };
  try {
    const { data: res, error } = await supabase.functions.invoke('send-email', {
      body: { to, subject, template, data: data || {} },
    });
    if (error) {
      console.warn('[KAL-31] send-email invoke error:', error?.message || error);
      return { success: false, error: error.message || String(error) };
    }
    return { success: true, response: res };
  } catch (err) {
    console.warn('[KAL-31] send-email threw:', err?.message || err);
    return { success: false, error: err?.message || String(err) };
  }
}

/** GOAL-1 — smart invite-email send, replacing the old client-side
 * document/project/template invite senders.
 *
 * One call to the `send-invite-email` edge function, which handles BOTH
 * delivery branches server-side (new user → Supabase auth mailer invite;
 * existing account → Resend via send-email) and derives recipient, role,
 * and every emailed URL from the invite row — so a dev/localhost origin can
 * never leak into an email and the response never reveals whether the
 * invitee already has an account. Only `token` is security-relevant;
 * name/inviterName are cosmetic copy (escaped + length-capped server-side).
 *
 * Deliberately NO client-side fallback send on failure: a refusal means the
 * server saw a revoked/accepted/expired/not-owned invite (or the send
 * failed) and a client-built email could carry a stale or wrong-origin
 * link. The caller can safely distinguish a definite unsent failure from an
 * uncertain transport outcome without exposing whether the account exists.
 */
export async function sendInviteEmailSmart({ token, kind, name, inviterName, message = '' }) {
  if (!token) return { success: false, error: 'missing token' };
  const displayName = kind === 'project'
    ? (name ? `the project "${name}"` : 'a project')
    : kind === 'template'
      ? (name ? `the template "${name}"` : 'a template')
      : (name || 'a document');
  const controller = new AbortController();
  const body = {
    token,
    displayName,
    inviterName: inviterName || 'A Survey user',
    // The inviter's own words (share dialog, Nightly flag share-extras).
    ...(typeof message === 'string' && message.trim() ? { message: message.trim() } : null),
  };
  try {
    // Include the session lookup and reading the response body in the deadline.
    return await withTimeout(
      deliverInviteEmail(body, controller.signal),
      INVITE_EMAIL_TIMEOUT_MS,
      'Invite email confirmation timed out',
    );
  } catch (err) {
    controller.abort();
    console.warn('[GOAL-1] send-invite-email threw:', err?.message || err);
    return {
      success: false,
      retryable: false,
      deliveryUncertain: true,
      error: err?.message || String(err),
    };
  }
}

async function deliverInviteEmail(body, signal) {
  const { data, error } = await supabase.functions.invoke('send-invite-email', { body, signal });
  if (error) {
    console.warn('[GOAL-1] send-invite-email invoke error:', error?.message || error);
    let response = data || null;
    if (!response && error?.context?.clone) {
      try { response = await error.context.clone().json(); } catch { /* no structured body */ }
    }
    const status = Number(error?.context?.status) || 0;
    const hasStructuredRetryability = typeof response?.retryable === 'boolean';
    const deliveryUncertain = response?.retryable === false
      || response?.error === 'Delivery outcome unknown'
      || (!hasStructuredRetryability && (status === 0 || status >= 500));
    return {
      success: false,
      retryable: hasStructuredRetryability
        ? response.retryable === true && !deliveryUncertain
        : !deliveryUncertain,
      deliveryUncertain,
      error: response?.error || error.message || String(error),
      response,
    };
  }
  if (data?.sent !== true) {
    const deliveryUncertain = data?.retryable === false
      || data?.error === 'Delivery outcome unknown';
    return {
      success: false,
      retryable: !deliveryUncertain,
      deliveryUncertain,
      error: data?.error || 'Email was not sent',
      response: data,
    };
  }
  return { success: true, retryable: false, response: data };
}

export function inviteEmailFailureMessage(
  emailResult,
  { completedAction, retryInstruction },
) {
  // Plain words, one sentence each (inviteFix 2026-10-07). When the send
  // outcome is unknown the email may have arrived, so no retry hint. The
  // Share / Invite dialogs word their own outcome via home/inviteSendSummary.js.
  if (emailResult?.deliveryUncertain || emailResult?.retryable === false) {
    return `${completedAction}, but we couldn't confirm the email was sent.`;
  }
  return `${completedAction}, but the email didn't send. ${retryInstruction}`;
}

/** Send the permission-changed email after a role update. */
export async function sendPermissionChangedEmail({
  email,
  documentName,
  changedByName,
  newRole,
  oldRole,
  documentId,
}) {
  if (!email) return { success: false, error: 'no recipient' };
  const subject = `Your access to ${documentName || 'a document'} changed`;
  return invokeSendEmail({
    to: email,
    subject,
    template: 'permission-changed',
    data: {
      documentName: documentName || 'a document',
      changedByName: changedByName || 'An owner',
      newRole: newRole || 'Viewer',
      oldRole: oldRole || null,
      // The button opens the document itself, not Home.
      documentUrl: documentId ? `${appOrigin()}/?docId=${encodeURIComponent(documentId)}` : appOrigin(),
      appUrl: appOrigin(),
    },
  });
}

/** Send the access-removed email after a collaborator is removed. */
export async function sendAccessRemovedEmail({
  email,
  documentName,
  removedByName,
}) {
  if (!email) return { success: false, error: 'no recipient' };
  const subject = `Your access to ${documentName || 'a document'} was removed`;
  return invokeSendEmail({
    to: email,
    subject,
    template: 'access-removed',
    data: {
      documentName: documentName || 'a document',
      removedByName: removedByName || 'An owner',
    },
  });
}
