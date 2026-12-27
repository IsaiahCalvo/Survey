/**
 * The small parts of the pinned tools dock the viewer chrome needs on every
 * load: the shared store, its hook, and the pin glyph on the show / hide
 * button. The dock itself (components/PinnedToolsDock.jsx) is a beta, so it
 * sits in its own chunk and loads only when the 'pinned-tools' flag is on.
 */
import { useSyncExternalStore } from 'react';
import Icon from '../Icons.jsx';
import { createPinnedToolsStore } from './pinnedTools.js';

let sharedStore = null;
export function getPinnedToolsStore() {
  sharedStore ??= createPinnedToolsStore();
  return sharedStore;
}

export function usePinnedTools(store = getPinnedToolsStore()) {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

// Lucide's `pin` (lucide-static 1.61.0, ISC), drawn at the chrome's 1.5 stroke.
export function PinIcon({ size = 16 }) {
  return <Icon name="pin" size={size} color="currentColor" />;
}
