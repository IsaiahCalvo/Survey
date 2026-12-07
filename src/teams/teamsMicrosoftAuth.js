import { microsoftOAuthErrorMessage, microsoftRedirectUriFor } from '../utils/microsoftOAuthRouting.js';

const START_PARAM = 'surveyMicrosoftConnect';
const POPUP_STATE_KEY = 'survey_teams_microsoft_oauth_state';

export function teamsMicrosoftPopupUrl(location, authorizationUrl) {
  if (new URL(microsoftRedirectUriFor(location)).origin !== location.origin) {
    throw new Error('Open Survey on survey.kalvoe.com to connect Microsoft 365.');
  }
  const start = new URL('/teams', location.origin);
  start.hash = new URLSearchParams({ [START_PARAM]: authorizationUrl }).toString();
  return start.toString();
}

export function readTeamsMicrosoftPopup(win) {
  const { location } = win;
  if (win.self !== win.top) return null;
  const start = location.pathname === '/teams'
    ? new URLSearchParams(location.hash.slice(1)).get(START_PARAM)
    : null;
  if (start) return { start };

  const callback = new URLSearchParams(location.search);
  if (callback.has('code') || callback.has('error')) {
    let state;
    try { state = win.sessionStorage.getItem(POPUP_STATE_KEY); } catch { return null; }
    if (state) return { callback, state };
  }
  return null;
}

export async function runTeamsMicrosoftPopup(win, step, load = () => import('@microsoft/teams-js')) {
  if (step.start) {
    const target = new URL(step.start);
    const state = target.searchParams.get('state');
    if (target.origin !== 'https://login.microsoftonline.com'
      || target.pathname !== '/common/oauth2/v2.0/authorize'
      || target.searchParams.get('redirect_uri') !== microsoftRedirectUriFor(win.location)
      || new URL(microsoftRedirectUriFor(win.location)).origin !== win.location.origin
      || target.searchParams.get('response_type') !== 'code'
      || target.searchParams.get('code_challenge_method') !== 'S256'
      || !state || !target.searchParams.get('code_challenge')) {
      throw new Error('This Microsoft sign-in link is invalid.');
    }
    win.sessionStorage.setItem(POPUP_STATE_KEY, state);
    win.location.replace(target.toString());
    return;
  }

  const { app, authentication } = await load();
  await app.initialize();
  win.sessionStorage.removeItem(POPUP_STATE_KEY);
  win.history.replaceState(null, '', win.location.pathname);
  const { callback, state } = step;
  if (callback.get('state') !== state) {
    authentication.notifyFailure('Microsoft sign-in expired. Try connecting again.');
  } else if (callback.has('error')) {
    authentication.notifyFailure(microsoftOAuthErrorMessage(callback.get('error')));
  } else {
    authentication.notifySuccess(JSON.stringify({ code: callback.get('code'), state }));
  }
}
