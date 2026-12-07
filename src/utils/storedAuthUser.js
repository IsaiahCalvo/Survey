import { readAuthStorageItem } from './kalvoeSharedAuthStorage.js';

// This is the device account for local cache reads. Supabase still owns
// session validation and supplies the credentials for every cloud request.
export function readStoredAuthUser(storageKey, storage) {
  if (!storageKey) return null;
  try {
    const saved = JSON.parse(readAuthStorageItem(storageKey, storage) || 'null');
    if (!saved?.access_token || !saved?.refresh_token || typeof saved.user?.id !== 'string' || !saved.user.id) {
      return null;
    }
    return saved.user;
  } catch {
    return null;
  }
}
