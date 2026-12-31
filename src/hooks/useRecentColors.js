import { useSyncExternalStore } from 'react';
import { recentColorsNow, watchRecentColors } from '../utils/recentColors.js';

const NONE = Object.freeze([]);

/** The last colours picked on this device, newest first (utils/recentColors.js). */
export default function useRecentColors() {
  return useSyncExternalStore(watchRecentColors, recentColorsNow, () => NONE);
}
