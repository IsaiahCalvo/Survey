// Microsoft (OneDrive) tokens for a browser tab.
//
// The desktop app keeps these in its main process (see
// microsoftConnectionMarker.js). A browser has no such place, so they stay on
// this device, for the one Survey account they belong to, and never go to the
// `connected_services` table: that row only says "Microsoft is linked".
// Signing out, unlinking, or another account signing in here removes them.

const TOKENS_KEY = 'survey.microsoftTokens';

const deviceStorage = () => {
  try { return globalThis.localStorage || null; } catch { return null; }
};

export const clearBrowserTokens = (storage = deviceStorage()) => {
  try { storage?.removeItem(TOKENS_KEY); } catch { /* storage blocked */ }
};

export const saveBrowserTokens = (userId, accountId, tokens, storage = deviceStorage()) => {
  if (!userId || !tokens?.refresh_token) return false;
  try {
    storage.setItem(TOKENS_KEY, JSON.stringify({
      user_id: userId,
      account_id: accountId || null,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: tokens.expires_at,
    }));
    return true;
  } catch {
    return false; // storage blocked: the link lasts until this tab closes
  }
};

/** This account's tokens for that Microsoft account, or null. */
export const readBrowserTokens = (userId, accountId, storage = deviceStorage()) => {
  let saved = null;
  try { saved = JSON.parse(storage?.getItem(TOKENS_KEY) || 'null'); } catch { saved = null; }
  if (!saved) return null;
  if (!userId || saved.user_id !== userId || !saved.refresh_token) {
    clearBrowserTokens(storage);
    return null;
  }
  // Linked to another Microsoft account on a different device since.
  if (accountId && saved.account_id && saved.account_id !== accountId) return null;
  const { access_token, refresh_token, expires_at } = saved;
  return { access_token, refresh_token, expires_at };
};
