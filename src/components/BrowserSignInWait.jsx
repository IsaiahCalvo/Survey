/**
 * What the desktop app says while a sign-in is open in the person's own browser
 * (KAL-1078, src/utils/desktopSignIn.js), with Cancel for when they closed that
 * tab. Shows nothing at any other time, on the web and on a phone.
 */
import { useSyncExternalStore } from 'react';
import { cancelBrowserSignIn, isWaitingForBrowser, watchBrowserWait } from '../utils/desktopSignIn.js';
import './BrowserSignInWait.css';

export default function BrowserSignInWait() {
  const waiting = useSyncExternalStore(watchBrowserWait, isWaitingForBrowser, () => false);
  if (!waiting) return null;
  return (
    <div role="status" className="browser-sign-in-wait" data-browser-sign-in-wait>
      <span>Your browser has the sign-in page open. Finish there, then come back.</span>
      <button type="button" onClick={() => cancelBrowserSignIn()}>Cancel</button>
    </div>
  );
}
