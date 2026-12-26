/* Survey Hub — Archive tab data container.

   KAL-430 keeps ArchiveScreen presentational: it takes normalized items and
   callbacks and never touches Supabase. This container is the seam — it loads
   the Archive, hands the screen its items, and turns Restore / Delete forever
   into the owner-enforced service calls.

   It also tells the rest of the hub that documents and projects changed, so a
   restored item reappears on the Documents and Projects screens without a
   reload.
*/
import { useCallback, useEffect, useState } from 'react';
import ArchiveScreen from './ArchiveScreen';
import { archiveItems, loadArchive, restoreArchiveItems, deleteArchiveItemsForever } from '../services/archiveService';
import { announceDocumentsGone } from '../services/documentGone.js';
import { notifyLibraryChanged } from '../hooks/libraryChangeBus';
import useAutoRetryLoad from './useAutoRetryLoad';
import { readLibraryListCache, writeLibraryListCache } from '../hooks/libraryListCache';

export default function ArchiveScreenContainer({ user, onNav, templatesLocked = false }) {
  const userId = user?.id || null;
  // Seed the first render from the device cache so a repeat visit never
  // paints the loading rows before the mount effect runs.
  const [initialCached] = useState(() => readLibraryListCache(userId, 'archive'));
  const [items, setItems] = useState(() => initialCached || []);
  const [loading, setLoading] = useState(() => !initialCached);
  const [error, setError] = useState(null);

  const refresh = useCallback(async ({ showSpinner = false, gone = null } = {}) => {
    if (!userId) {
      setItems([]);
      setLoading(false);
      return;
    }
    // A repeat visit paints the last known Archive from the device cache and
    // re-reads behind it, so a just-archived item still appears within a read.
    const cached = showSpinner ? readLibraryListCache(userId, 'archive') : null;
    if (cached) {
      setItems(cached);
      setLoading(false);
    } else if (showSpinner) setLoading(true);
    const { data, error: loadError } = await loadArchive(userId);
    setError(loadError || null);
    // A failed re-read keeps the rows already on screen, less the ones just
    // restored or deleted. It used to empty the list and show the raw error.
    if (!loadError) setItems(data);
    else if (gone) setItems((current) => current.filter((item) => !gone.has(item.id)));
    if (!loadError) writeLibraryListCache(userId, 'archive', data);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    // Re-read on every mount (the cached copy only paints first): the user arrives here right
    // after archiving something, and a stale list is the one thing that would
    // make them think the archive failed.
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      await refresh({ showSpinner: true });
    })();
    return () => { cancelled = true; };
  }, [refresh]);

  /* Both actions re-read the Archive afterwards so a partial failure leaves the
     list showing exactly what is really still archived, and announce the change
     so the Documents and Projects screens pick up restored rows. */
  const afterMutation = useCallback(async (result) => {
    if (result?.succeeded?.length) notifyLibraryChanged();
    await refresh({ gone: new Set((result?.succeeded || []).map((item) => item.id)) });
    return result;
  }, [refresh]);

  // Nothing to show and the read failed: say so, and keep trying quietly, as
  // the Documents, Projects and Templates lists do.
  const loadFailed = Boolean(error) && items.length === 0;
  useAutoRetryLoad(loadFailed, refresh);

  const onRestore = useCallback(
    (selected) => restoreArchiveItems(selected).then(afterMutation),
    [afterMutation],
  );

  // Undo of a restore: the same items go back in, and are read again.
  const onArchiveAgain = useCallback(
    (restored) => archiveItems(restored).then(async (result) => {
      if (result?.succeeded?.length) notifyLibraryChanged();
      await refresh();
      return result;
    }),
    [refresh],
  );

  const onDeleteForever = useCallback(
    (selected) => deleteArchiveItemsForever(selected).then((result) => {
      announceDocumentsGone(result?.succeeded);
      return afterMutation(result);
    }),
    [afterMutation],
  );

  return (
    <ArchiveScreen
      items={items}
      loading={loading}
      error={loadFailed ? error : null}
      onRetry={refresh}
      onRestore={onRestore}
      onArchiveAgain={onArchiveAgain}
      onDeleteForever={onDeleteForever}
      onNav={onNav}
      user={user}
      templatesLocked={templatesLocked}
    />
  );
}
