// What to say when the cloud row for a new document can't be made.
//
// On the Free plan the documents table refuses a 6th row through its row
// rule, so the server's words were "new row violates row-level security
// policy for table documents" (round 4 audit, r4d #11). When that refusal
// comes with the account at its document limit, say the limit, as the
// project limit does; anything else gets plain words, never the raw text.
import { withUpgradeHint } from './accountPlatform.js';
import { failureWords } from './failureWords.js';

export function isRowRuleRefusal(err) {
  return err?.code === '42501' || /row-level security/i.test(String(err?.message || ''));
}

const planName = (tier) => {
  const t = String(tier || 'free');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export function documentLimitText(limit, tier) {
  return withUpgradeHint(
    `You've reached the limit of ${limit} document${limit > 1 ? 's' : ''} on the ${planName(tier)} plan.`,
    'Upgrade to Pro for unlimited documents.',
  );
}

/**
 * @returns {Promise<{ text: string, limit: boolean }>}
 */
export async function documentCreateFailure(err, { client = null, userId = null, tier = 'free', sharedProject = false } = {}) {
  if (!isRowRuleRefusal(err)) {
    return { text: failureWords('Couldn’t save the document to the cloud', err, { alwaysSay: true }), limit: false };
  }
  if (client && userId) {
    try {
      const [limitRes, countRes] = await Promise.all([
        client.rpc('get_document_limit', { p_user_id: userId }),
        client.from('documents').select('*', { count: 'exact', head: true }).eq('user_id', userId),
      ]);
      const limit = Number(limitRes?.data);
      const count = Number(countRes?.count);
      if (Number.isFinite(limit) && limit > 0 && limit < 999999 && Number.isFinite(count) && count >= limit) {
        return { text: documentLimitText(limit, tier), limit: true };
      }
    } catch {
      // Fall through to the plain words below.
    }
  }
  // Trying again can't get past a refusal (#2566): in someone else's project it
  // is the person's role; anywhere else, a sign-in the server no longer takes.
  if (sharedProject) {
    return { text: 'You don’t have permission to add files to this project. Ask its owner to make you an editor.', limit: false };
  }
  return { text: 'You don’t have permission to add this document. Sign out, sign in again, then add it once more.', limit: false };
}

/**
 * A walk or a job adds one document for each drawing. When the plan has no
 * room for them all, say so before the first one goes in, so half a job never
 * arrives (KAL-1005). Null when it fits, or when the limit can't be read: the
 * server still has the last word on each document.
 * `before`: the person has not pressed Add yet.
 * @returns {Promise<string|null>}
 */
export async function jobRoomText(adding, { client, userId, tier = 'free', before = false }) {
  if (!(adding > 0)) return null;
  try {
    const [limitRes, countRes] = await Promise.all([
      client.rpc('get_document_limit', { p_user_id: userId }),
      client.from('documents').select('*', { count: 'exact', head: true }).eq('user_id', userId),
    ]);
    const limit = Number(limitRes?.data);
    const count = Number(countRes?.count);
    if (limitRes?.error || countRes?.error || !(limit > 0) || limit >= 999999 || countRes?.count == null || count + adding <= limit) return null;
    const docs = (n) => `${n} document${n === 1 ? '' : 's'}`;
    return withUpgradeHint(
      `This adds ${docs(adding)}. The ${planName(tier)} plan holds ${limit}, and you own ${count}, so ${before ? 'they don’t all fit' : 'nothing was added'}.`,
      'Upgrade to Pro for unlimited documents.',
    );
  } catch {
    return null;
  }
}
