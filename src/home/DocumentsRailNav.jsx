/* KAL-907 round 5 (audit S1): the rail's Documents fold on Projects,
   Templates, Archive and Library, so the Documents row keeps its count and
   chevron (and the fold its rows) on every Home page, as Walkthru's and
   Plot's do. It draws what Documents last showed (documentsRail.js), or,
   before Documents has been shown in this visit, the hub's own list with
   the labels kept on this device. Nothing under it is picked on these
   pages; picking a view or a label opens Documents on it. */
import { useMemo } from 'react';
import { HomeNavSection } from './HomeLibraryBits.jsx';
import { isFeatureOn } from '../featureFlags.js';
import { homeExtrasAvailable, readCachedHomeExtras } from './homeLibraryData.js';
import { currentDocumentsRail, fallbackDocumentsRail, requestDocumentsView, useDocumentsRail } from './documentsRail.js';

const SHARED_VIEWS = ['all', 'shared-by-me', 'shared-with-me'];

export function useRailDocumentsNav({ user = null, documents = [], loading = false, onNav = null } = {}) {
  const userId = user?.id || null;
  // Read once, as every Home screen reads its flags.
  const flags = useMemo(() => ({ shared: isFeatureOn('home-shared-views'), tags: isFeatureOn('home-tags') }), []);
  const extrasOn = Boolean(userId) && homeExtrasAvailable(userId);
  const tagsOn = flags.tags && extrasOn;
  const on = flags.shared || tagsOn;
  const published = useDocumentsRail();
  const last = published && published.userId === userId ? published : null;
  const mine = useMemo(() => currentDocumentsRail(last, { documents, loading }), [last, documents, loading]);
  const fallback = useMemo(() => {
    if (!on || mine) return null;
    return fallbackDocumentsRail({
      documents,
      userId,
      views: flags.shared ? SHARED_VIEWS : [],
      tagsOn,
      extras: extrasOn ? readCachedHomeExtras(userId) : null,
      loading,
    });
  }, [on, mine, documents, userId, flags.shared, tagsOn, extrasOn, loading]);
  if (!on) return null;
  const rail = mine || fallback;
  const go = (request) => {
    requestDocumentsView(request);
    onNav?.('documents');
  };
  return {
    nav: (
      <HomeNavSection
        views={rail.views}
        view={null}
        counts={rail.counts}
        tags={rail.tags}
        tagsKnown={rail.tagsKnown}
        tag={null}
        onView={(key) => go({ view: key })}
        onTag={(tag) => go({ tag })}
      />
    ),
    count: rail.counts.all ?? null,
  };
}
