// Google and Microsoft access tokens this server instance keeps in memory
// between requests. One lasts about an hour, and asking for a new one takes
// about 0.4 s (measured 2026-11-10), so a file list or a sheet round must not
// start with that call each time. Never written anywhere.
const KEPT = new Map(); // key -> { accessToken, expiresAt }
const ASKING = new Map(); // key -> the refresh under way, shared by calls that arrive together
const MAX = 500;

const good = (token) => Boolean(token) && token.expiresAt > Date.now() + 60_000;

/** `google:<user>:…` or `msgraph:<user>:…`; `rest` tells one sign-in (or set of scopes) from another. */
export const tokenKeyFor = (provider, userId, rest = '') => `${provider}:${userId}:${rest}`;

/**
 * The kept token, or the one `refresh` brings back.
 * @param {() => Promise<{accessToken: string, expiresAt: number}>} refresh
 * @returns {Promise<{accessToken: string, kept: boolean}>} `kept`: it was here already, so a 401 may only mean it is stale.
 */
export async function accessTokenFor(key, refresh) {
  const have = KEPT.get(key);
  if (good(have)) return { accessToken: have.accessToken, kept: true };
  let asking = ASKING.get(key);
  if (!asking) {
    asking = refresh();
    ASKING.set(key, asking);
    const done = () => { if (ASKING.get(key) === asking) ASKING.delete(key); };
    asking.then((token) => {
      // Dropped meanwhile (disconnected, or another account connected): not kept.
      if (ASKING.get(key) !== asking) return;
      if (KEPT.size > MAX) KEPT.clear();
      KEPT.set(key, { accessToken: token.accessToken, expiresAt: token.expiresAt });
      done();
    }, done);
  }
  return { accessToken: (await asking).accessToken, kept: false };
}

/** Forget one token, for a provider that refused it. */
export const dropAccessToken = (key) => { KEPT.delete(key); };

/** Forget every token of one person's sign-in. */
export function dropAccessTokens(provider, userId) {
  const mine = tokenKeyFor(provider, userId);
  for (const map of [KEPT, ASKING]) for (const key of map.keys()) if (key.startsWith(mine)) map.delete(key);
}
