// KAL-947: Google and Microsoft sign-in in Survey's installed phone app.
//
// The phone app opens the sign-in page in the phone's own sign-in sheet and
// asks Supabase to come back here, because https://survey.kalvoe.com/** is on
// Supabase's list of allowed return addresses and the app's own address
// (com.kalvoe.survey.expo://) is not. This page sends the one-time sign-in
// code straight on to the app. The sheet closes on that address and hands the
// code to the app, which finishes sign-in with the secret it kept (PKCE), so
// the code is useless to anyone else.
//
// The target is fixed: this is never a general redirect. Only the sign-in
// answer (code or error) is passed on.

export const NATIVE_APP_RETURN = 'com.kalvoe.survey.expo://auth-callback';
const FORWARDED_PARAMS = ['code', 'error', 'error_code', 'error_description'];

export function nativeReturnLocation(requestUrl) {
  const incoming = new URL(requestUrl);
  const out = new URLSearchParams();
  for (const key of FORWARDED_PARAMS) {
    const value = incoming.searchParams.get(key);
    if (value) out.set(key, value);
  }
  const query = out.toString();
  return query ? `${NATIVE_APP_RETURN}?${query}` : NATIVE_APP_RETURN;
}

export async function onRequest(context) {
  const { request } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  return new Response(null, {
    status: 302,
    headers: {
      Location: nativeReturnLocation(request.url),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
