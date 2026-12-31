import { readAuthStorageItem } from './kalvoeSharedAuthStorage.js';
import { sessionNeedsSecondStep } from './secondStep.js';

// This is the device account for local cache reads. Supabase still owns
// session validation and supplies the credentials for every cloud request.
export function readStoredAuthUser(storageKey, storage) {
  return readStoredAuthSession(storageKey, storage)?.user ?? null;
}

/** The saved sign-in itself, or null when it can't stand for a person. */
export function readStoredAuthSession(storageKey, storage) {
  if (!storageKey) return null;
  try {
    const saved = JSON.parse(readAuthStorageItem(storageKey, storage) || 'null');
    if (!saved?.access_token || !saved?.refresh_token || typeof saved.user?.id !== 'string' || !saved.user.id) {
      return null;
    }
    // Still waiting for its second step: nobody is signed in yet.
    if (sessionNeedsSecondStep(saved)) return null;
    return saved;
  } catch {
    return null;
  }
}
