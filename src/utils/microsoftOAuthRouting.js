import { MS_STATE_TAG, NEW_ORIGIN } from './addressMove.js';

const currentLocation = () => (typeof window === 'undefined' ? null : window.location);

const PRODUCTION_ORIGIN = 'https://surveytool.app';
const REGISTERED_REDIRECT_ORIGINS = new Map([
  [PRODUCTION_ORIGIN, PRODUCTION_ORIGIN],
  ['https://www.surveytool.app', PRODUCTION_ORIGIN],
  // Registered in Survey's Microsoft app on 2026-12-06 (KAL-899), so a
  // sign-in started here comes straight back here.
  [NEW_ORIGIN, NEW_ORIGIN],
  ['http://localhost:5173', 'http://localhost:5173'],
]);

const registeredOriginFor = (location) => {
  const candidate = typeof location?.origin === 'string' ? location.origin : '';
  return REGISTERED_REDIRECT_ORIGINS.get(candidate) || PRODUCTION_ORIGIN;
};

export const microsoftRedirectUriFor = (location = currentLocation()) => {
  if (!location) return 'https://surveytool.app/';
  const path = /^\/mobile(?:\/|$)/.test(location.pathname || '') ? '/mobile' : '/';
  return new URL(path, registeredOriginFor(location)).toString();
};

// If a sign-in started on survey.kalvoe.com ever had to return through
// surveytool.app, the tag tells surveytool.app to send that return on to the
// new address, where the PKCE keys were saved (KAL-899). The new address is
// now registered with Microsoft, so it returns to itself and needs no tag.
export const microsoftStateFor = (state, location = currentLocation()) => (
  location?.origin === NEW_ORIGIN && registeredOriginFor(location) !== NEW_ORIGIN
    ? `${state}${MS_STATE_TAG}`
    : state
);

export const microsoftReturnUrlFor = (location = currentLocation()) => {
  if (!location) return '/';
  return `${location.pathname || '/'}${location.search || ''}${location.hash || ''}`;
};

export const cleanMicrosoftReturnUrl = (returnUrl, origin) => {
  const target = new URL(returnUrl || '/', origin);
  if (target.origin !== origin) throw new Error('cross-origin return');
  target.searchParams.delete('code');
  target.searchParams.delete('state');
  target.searchParams.delete('error');
  target.searchParams.delete('error_description');
  return `${target.pathname}${target.search}${target.hash}`;
};
