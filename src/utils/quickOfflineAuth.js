// With no internet the Supabase client keeps the app waiting (KAL-1038).
//
// A sign-in lasts an hour. Once it has run out, every getSession() tries to
// renew it for about 30 s, and each request asks for the session first. A kept
// document opened after an hour with no signal showed its unsent marks 20 s
// late, as if they were lost. And each read that fails is tried 3 more times,
// 7 s in all.
//
// While the server is known to be gone (serverReachable.js) both answer at
// once with what they would say in the end. The renewal goes on behind it.
//
// A renewal that failed is remembered by the client for a minute (its
// REFRESH_FAILURE_COOLDOWN_MS): with the server back, every read went out
// signed out until that minute was over. So the first call after the server
// is back forgets it and renews at once.
import { AuthRetryableFetchError, isAuthRetryableFetchError } from '@supabase/auth-js';

// auth-js renews this long before the end (its EXPIRY_MARGIN_MS).
const RENEW_BEFORE_MS = 90_000;

export function withQuickOfflineAuth(client, { watch, readSaved, now = Date.now, online = () => globalThis.navigator?.onLine }) {
  if (!client?.auth) return client;
  const isGone = () => watch.isGone() || online() === false;

  const { auth } = client;
  const getSession = auth.getSession.bind(auth);
  let renewing = null;
  let wasGone = false;
  watch.subscribe(() => { wasGone ||= watch.isGone(); });
  const isBack = () => {
    if (!wasGone || isGone()) return false;
    wasGone = false;
    auth.lastRefreshFailure = null;
    return true;
  };
  const renew = async () => {
    isBack();
    const answer = await getSession();
    // It gave up on a try from before the server was back.
    return isAuthRetryableFetchError(answer.error) && isBack() ? getSession() : answer;
  };
  auth.getSession = async () => {
    const endsAt = () => Number(readSaved()?.expires_at) * 1000;
    if (!(endsAt() - now() < RENEW_BEFORE_MS)) return getSession(); // good for a while, or no sign-in
    renewing ||= renew().finally(() => { renewing = null; });
    let stop = () => {};
    const gone = new Promise((resolve) => {
      if (isGone()) { resolve(); return; }
      stop = watch.subscribe(() => { if (isGone()) resolve(); });
    }).then(() => {
      const saved = readSaved();
      return Number(saved?.expires_at) * 1000 > now()
        ? { data: { session: saved }, error: null }
        : { data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) };
    });
    const answer = Promise.race([renewing, gone]);
    renewing.catch(() => {}); // `answer` carries it when it is first
    return answer.finally(() => stop());
  };

  if (client.rest) Object.defineProperty(client.rest, 'retry', { configurable: true, get: () => !isGone() });
  return client;
}
