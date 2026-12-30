import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { isFeatureOn } from '../featureFlags.js';
import { exitMs, prefersReducedMotion } from '../utils/motion.js';
import { useViewerSideOccluderRef } from '../utils/viewerSideOverlay.js';
import { holdViewersForLayoutMotion } from '../utils/viewerMotion.js';
import { setPropertiesDockElement, usePropertiesPanelPinned } from '../utils/propertiesPanelStore.js';
import useStaysForExit from '../hooks/useStaysForExit.js';

// In its own file, not beside the panel, so Home does not download the panel
// (it comes with the viewer, see loadPDFViewerModule in AppShell.jsx).

// AppShell's dock: the 260px beside the right rail where the pinned panel
// sits. It lies OVER the viewer's right edge, as the Survey panel does, and
// counts as a side panel (viewerSideOverlay.js): the viewer keeps its size and
// its own band re-fit glides the page into the room left of the panel while
// the panel slides in. It used to be a flex column that took 260px from the
// viewer in one frame, so the page jumped (owner 2026-12-02). It stays drawn,
// no longer a side panel, while the docked panel slides back out.
export default function PropertiesPanelDockHost({ enabled }) {
  const flagOn = useMemo(() => isFeatureOn('properties-panel'), []);
  const pinned = usePropertiesPanelPinned();
  const shown = Boolean(flagOn && enabled && pinned);
  const drawn = useStaysForExit(shown, exitMs('panel'));
  const occluderRef = useViewerSideOccluderRef();
  const ref = useCallback((el) => {
    setPropertiesDockElement(el);
    occluderRef(el);
  }, [occluderRef]);
  // The panel's slide and the page's glide get the frames: text layers and
  // thumbnails wait, and the page's scroll bars stay hidden (viewerMotion.js),
  // as for the left rail's panels. Not on the first render (a reload).
  // Only a pin or unpin inside the viewer moves the page: going Home or to a
  // phone layout (enabled turns false) moves nothing, and under reduced
  // motion nothing slides or glides (as PDFSidebar.jsx).
  const shownBeforeRef = useRef(shown);
  const enabledBeforeRef = useRef(enabled);
  useLayoutEffect(() => {
    const wasShown = shownBeforeRef.current;
    const wasEnabled = enabledBeforeRef.current;
    shownBeforeRef.current = shown;
    enabledBeforeRef.current = enabled;
    if (wasShown === shown || !enabled || !wasEnabled || prefersReducedMotion()) return;
    holdViewersForLayoutMotion();
  }, [shown, enabled]);
  // Home hides the right rail and a phone layout has none: the dock goes at
  // once instead of sliding its panel out over the home screen.
  if (!drawn || !enabled) return null;
  return (
    <div
      ref={ref}
      className="props-panel-dock"
      data-properties-dock={shown ? 'true' : undefined}
      data-viewer-occluder={shown ? 'side' : undefined}
    />
  );
}
