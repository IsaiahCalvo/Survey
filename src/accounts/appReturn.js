// Where accounts.kalvoe.com may send an answer back to, for a sign-in that
// started in one of our phone or desktop apps. No imports: the site's functions
// use it too.

export const NATIVE_APP_RETURN = 'com.kalvoe.survey.expo://auth-callback';

// Never wider than the sign-in server's own list (scripts/supabase-auth-settings.mjs).
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
// Survey's and Walkthru's projects on Expo. A published update can also be
// addressed by its own id alone.
const OUR_PROJECTS = '(?:7522d24f-7afd-4d5b-a5c0-58f2ea863c28|37099fcd-5298-4641-ad9f-a5002e64c4de)';
const IN_EXPO_GO = new RegExp(
  `^exp://u\\.expo\\.dev/(?:update/${UUID}|${OUR_PROJECTS}(?:/(?:branch|group)/${UUID})?)/--/auth-callback(?:\\?[\\w.~%&=+-]*)?$`,
);

/** A phone app's own address for an answer, or '' when it is not one of ours. */
export function appReturn(redirectTo) {
  if (redirectTo === 'https://survey.kalvoe.com/auth/native-return') return NATIVE_APP_RETURN;
  if (redirectTo === 'walkthrough://auth-callback' || IN_EXPO_GO.test(redirectTo)) return redirectTo;
  return '';
}

/** The address a desktop app waits at on this computer (src/electron/browserSignIn.cjs), or ''. */
export function desktopReturn(redirectTo) {
  return /^http:\/\/127\.0\.0\.1:\d{2,5}\/[0-9a-f]{24}$/.test(redirectTo) ? redirectTo : '';
}
