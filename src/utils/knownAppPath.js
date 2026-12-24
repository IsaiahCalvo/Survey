// The addresses the Survey app itself answers. Every other path gets the
// "This page isn't here" screen instead of Home under a wrong address (#2595).
// The standalone pages (/invite/…, /sign/…, /flags and so on) are picked in
// main.jsx before this is asked.
const APP_PATH = /^\/(?:index\.html|mobile(?:\/.*)?|teams(?:\/.*)?|invite\/[^/]+\/?)?$/;
// A sign-in or an emailed link coming back must reach the app, whatever its path.
const SIGN_IN_RETURN = /(?:^|[?#&])(?:code|state|access_token|refresh_token|token_hash|error|error_code)=/;

export function isKnownAppPath(location) {
  // The desktop app opens a file, not an address.
  if (!/^https?:$/.test(location?.protocol || '')) return true;
  if (APP_PATH.test(location.pathname || '/')) return true;
  return SIGN_IN_RETURN.test(location.search || '') || SIGN_IN_RETURN.test(location.hash || '');
}
