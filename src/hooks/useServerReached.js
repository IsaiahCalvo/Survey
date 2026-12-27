import { useSyncExternalStore } from 'react';
import useBrowserOnline from './useBrowserOnline.js';
import { serverWatch } from '../utils/serverReachable.js';

/** False with no connection, and while Survey's server does not answer. */
export default function useServerReached() {
  const online = useBrowserOnline();
  const gone = useSyncExternalStore(serverWatch.subscribe, serverWatch.isGone, () => false);
  return online && !gone;
}
