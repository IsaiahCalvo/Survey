import { readLibraryListCache } from '../hooks/libraryListCache.js';
import { isNetworkFailure } from '../services/offlineDocuments.js';

// With no internet, a list this device last saw empty is still known to be
// empty. Home shows it, with its New button, instead of "Couldn't load": work
// made offline is kept and sent later (KAL-997). A list this device never read,
// or a server that said no, still says it could not load.
export function keptListStands(userId, kind, error, { storage, navigatorRef } = {}) {
  return isNetworkFailure(error, navigatorRef ? { navigatorRef } : {})
    && readLibraryListCache(userId, kind, storage ? { storage } : {}) !== null;
}
