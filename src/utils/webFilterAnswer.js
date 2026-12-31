// A company's web filter, or a hotel's sign-in page, can answer in our
// server's place: with a web page of its own, as a 4xx or as a plain 200. Our
// server never sends a web page with a refusal, nor for a row or a sign-in. Taken as the server's word it does harm: the
// sign-in library takes a 403 while it renews the key as "this key is no
// longer good", signs the person out, and the files kept for offline go with
// the sign-in. So it counts as what it is, a server that could not be
// reached (KAL-1053). 429 is left alone: that is the "too many tries" page.
export const FILTER_ANSWERED = 'Failed to fetch: a web page answered in the server’s place';

/** The answer is a web page. A photo, a recording or a PDF never is. */
export const sentAWebPage = (response) => /^\s*text\/html\b/i.test(response?.headers?.get?.('content-type') || '');

const NEVER_A_PAGE = /\/(rest|auth|functions)\/v1\//;

export function isFilterAnswer(response, url = '') {
  const status = Number(response?.status);
  if (!sentAWebPage(response)) return false;
  if (status >= 200 && status < 300) return NEVER_A_PAGE.test(url);
  return status >= 400 && status < 500 && status !== 429;
}

export const withoutFilterAnswers = (fetchImpl) => async (input, init) => {
  const response = await fetchImpl(input, init);
  if (!isFilterAnswer(response, typeof input === 'string' ? input : String(input?.url ?? input))) return response;
  response.body?.cancel?.().catch?.(() => {});
  throw new TypeError(FILTER_ANSWERED);
};
