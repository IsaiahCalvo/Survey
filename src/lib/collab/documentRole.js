// src/lib/collab/documentRole.js
// 2026-07-01 — Viewer-role read-only gate. Pure-JS helpers resolving the
// caller's effective role on a document via the get_my_document_role RPC
// (supabase/migrations/20260701130000_get_my_document_role.sql — resolution
// order: creator > direct document_collaborators > project_collaborators >
// project creator; NULL when the caller has no access).
//
// Fail-open contract: any failure (missing client, network error, RPC error,
// unexpected payload) resolves to null — the UI keeps its current read-write
// presentation and the SERVER keeps enforcing writes (RLS + validator). A
// transient RPC hiccup must never lock the owner out of their own document;
// the worst case of failing open is the pre-existing behavior (viewer edits
// rejected server-side).
//
// Pure-JS module — zero React, zero DOM, zero browser globals. Node --test
// friendly, matching the permissionScope.js precedent in this folder.

// @ts-check

// Role strings the RPC is known to return. Anything else (malformed payload,
// a future role this build doesn't know) resolves to null = fail open.
// 'commenter' (owner 2026-11-24): reads as a viewer for drawing, may comment.
export const KNOWN_DOCUMENT_ROLES = Object.freeze(['owner', 'editor', 'commenter', 'viewer']);

/**
 * Resolve the current user's effective role on a document.
 *
 * @param {{ rpc?: Function }|null|undefined} supabaseClient
 * @param {string|null|undefined} docId
 * @returns {Promise<'owner'|'editor'|'commenter'|'viewer'|null>} null on no access OR any error (fail open)
 */
export async function fetchMyDocumentRole(supabaseClient, docId) {
  if (!docId || typeof supabaseClient?.rpc !== 'function') return null;
  // A file opened with no account lives in this browser only (ids from
  // services/deviceFiles.js start 'device-'): the server has no role for it.
  if (String(docId).startsWith('device-')) return null;
  try {
    const { data, error } = await supabaseClient.rpc('get_my_document_role', {
      doc_id: docId,
    });
    if (error) return null;
    return KNOWN_DOCUMENT_ROLES.includes(data) ? data : null;
  } catch {
    return null;
  }
}

/** The server's plain "you have no role here", as opposed to a failed read. */
export const NO_DOCUMENT_ROLE = 'none';

/**
 * fetchMyDocumentRole for an open document: says NO_DOCUMENT_ROLE when a
 * signed-in person's read worked and the server gave them no role (removed
 * from the project, or the file moved out of it). A failed read, or a read
 * with nobody signed in, is still null.
 */
export async function readMyDocumentRole(supabaseClient, docId) {
  let empty = false;
  const role = await fetchMyDocumentRole({
    rpc: async (...args) => {
      const result = await supabaseClient.rpc(...args);
      empty = !result?.error && result?.data === null;
      return result;
    },
  }, docId);
  if (role || !empty) return role;
  try {
    const { data } = await supabaseClient.auth.getSession();
    return data?.session?.user ? NO_DOCUMENT_ROLE : null;
  } catch {
    return null;
  }
}

/**
 * Decide whether (and why) the read-only presentation should be active.
 * Precedence: the Phase 28 revoked-access path wins over the viewer-role path —
 * an editor kicked out mid-session sees the revoked copy even if a later role
 * refetch would also report 'viewer'.
 *
 * @param {{ accessRevoked?: boolean, docRole?: string|null }} args
 * @returns {'revoked'|'viewer'|null} null = read-write (fail open)
 */
export function resolveReadOnlyReason({ accessRevoked, docRole } = {}) {
  if (accessRevoked) return 'revoked';
  if (docRole === 'viewer' || docRole === 'commenter') return 'viewer';
  return null;
}

/**
 * Refresh a mounted document's role, keeping the last answer through errors.
 *
 * `refresh(reason, token)` names why it was asked (focus, poll, ...) and
 * carries the asker's own token back (the focus event's timeStamp, so a
 * caller can match the read its own event started). When given,
 * `onSettled({ request, reason, token, startedAt, answer, role, current })` is called
 * as each read replies, AFTER its answer is applied: `answer` is what the read
 * said (null on an error), `role` the role the document now has, `current`
 * whether this read was still the newest (an overtaken read's answer is not
 * applied). `startedAt` is `now()` when the read began. A throwing onSettled
 * never breaks refresh(). Nothing is reported after dispose(), including a
 * dispose() made inside onRoleChange.
 *
 * @param {() => Promise<string|null>} readRole
 * @param {(role: string) => void} onRoleChange
 * @param {(settled: { request: number, reason: string, token: unknown, startedAt: number, answer: string|null, role: string|null, current: boolean }) => void} [onSettled]
 * @param {() => number} [now]
 * @param {(lost: boolean) => void} [onAccess] told true when someone who had a
 *   role is refused twice in a row (NO_DOCUMENT_ROLE), false when it is back.
 */
export function createDocumentRoleRefresh(readRole, onRoleChange, onSettled, now = () => Date.now(), onAccess = () => {}) {
  let currentRole = null;
  let refusals = 0;
  let generation = 0;
  let disposed = false;
  return {
    get role() { return currentRole; },
    async refresh(reason = 'call', token = null) {
      const request = ++generation;
      const startedAt = now();
      const read = await readRole();
      if (disposed) return;
      const answer = read === NO_DOCUMENT_ROLE ? null : read;
      const current = request === generation;
      if (current && read === NO_DOCUMENT_ROLE && currentRole) {
        refusals += 1;
        if (refusals === 2) onAccess(true);
      } else if (current && answer) {
        const wasLost = refusals >= 2;
        refusals = 0;
        if (wasLost) onAccess(false);
      }
      if (current && answer && answer !== currentRole) {
        currentRole = answer;
        onRoleChange(answer);
        // onRoleChange may tear the document down (dispose) on the spot.
        if (disposed) return;
      }
      if (typeof onSettled === 'function') {
        try {
          onSettled({ request, reason: String(reason), token, startedAt, answer: answer || null, role: currentRole, current });
        } catch { /* a listener's own error is not the role read's */ }
      }
    },
    dispose() { disposed = true; generation += 1; },
  };
}

/** The window event a mounted document sends when a role read has settled. */
export const DOCUMENT_ROLE_SETTLED_EVENT = 'survey:document-role-settled';

// One number per focus event, the same for every open document that hears it,
// and never reused (two focus events can share a timeStamp). It is also
// written onto the event as `surveyRoleRefreshToken`, so whoever sent the event
// can tell which role read it started.
const focusEventTokens = new WeakMap();
let lastFocusEventToken = 0;

export function focusEventRoleToken(event) {
  if (!event || typeof event !== 'object') return null;
  let token = focusEventTokens.get(event);
  if (token == null) {
    lastFocusEventToken += 1;
    token = lastFocusEventToken;
    focusEventTokens.set(event, token);
    try { event.surveyRoleRefreshToken = token; } catch { /* frozen event: the WeakMap still has it */ }
  }
  return token;
}
