// useAnnotationContextMenu — the annotation right-click / second-tap menu.
//
// Extracted verbatim from PDFViewer.jsx (the viewer break-up, phase 2). This
// owns the menu's STATE and LIFECYCLE only:
//   - the annotationContextMenu state cell
//   - the always-on global registration effect (window.__onAnnotationContextMenu,
//     invoked by src/utils/contextMenuDiagnostics.js)
//   - the outside-click / Escape dismiss effect
//
// The menu's render builder is the separate renderAnnotationContextMenu()
// function below. It is a pure view that depends on the viewer's action
// handlers (save / reorder / clipboard / callout cut-copy-paste), so it stays
// parameterized: PDFViewer calls it in its JSX return and passes those
// collaborators in at that point (where they are all defined), which keeps the
// hook itself free of the component's handler graph.
//
// Behavior is identical to the previous inline implementation — this is a pure
// relocation. openAnnotationContextMenu / closeAnnotationContextMenu are
// useCallback-stable so the external callers that omit the setter from their
// dependency arrays keep their referential identity.

import MenuGlide from '../components/MenuGlide.jsx';
import MotionPresence from '../components/MotionPresence.jsx';
import { menuIconFor } from '../utils/menuItems.js';
import { clearMarkMenu } from '../utils/markMenuPlacement.js';
import { queryFrontTab } from '../utils/tabBehind.js';
import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { useBackLayer } from '../utils/backNavigation.js';
import { createPortal } from 'react-dom';
import Icon from '../Icons';
import { useTooltip } from '../components/Tooltip';
import {
  layoutContextMenuItems,
  moveMenuFocus,
  QUICK_ACTION_ICONS,
  submenuSide,
} from '../utils/contextMenuLayout.js';
import '../styles/annotationContextMenu.css';
import { appDebug } from '../viewerShared.js';
import { deepClone } from '../utils/deepClone.js';
import { zOrderMenuState } from '../utils/disabledActions.js';
import { watchLightPopover } from '../components/dismissRules.js';
import { useMenuFocus } from './useMenuFocus.js';

// The menu renders elsewhere (PDFViewer) and is found by its marker.
const ANNOTATION_MENU_REF = {
  get current() {
    return typeof document === 'undefined' ? null : document.querySelector('[data-annotation-context-menu]');
  },
};
import {
  clampFloatingMenuPosition,
  DESKTOP_RIGHT_RAIL_WIDTH,
  fitMenuInBand,
  getPageViewportBounds,
  placeAnchoredMenu,
} from '../utils/floatingUiGeometry.js';
// RULED 2026-09-28 owner: open editing + lock. Cut / Delete take ANY mark
// (own or someone else's) with no confirmation; a user-locked mark greys them
// out and the menu offers Lock / Unlock (its author or the document owner).
// Same single source of truth as click hit-test / marquee / planner.
import { canModify, canToggleLock, isUserLocked } from '../lib/collab/permissionScope.js';
import { resolveLayerId } from '../utils/layers.js';
import { reorderSelectionInStack } from '../utils/annotationFamilyRules.js';
import { resolveMenuTargets, sameMenuTargets, stampMenuTargetIds } from '../utils/selectionRemap.js';
import { pageHasTransform } from '../utils/disabledActions.js';
import { PICK_ANY_TOOLS } from '../utils/selectModes.js';
import { isFeatureOn } from '../featureFlags.js';
import { getAnnotationGroupId, getCalloutGroupId } from '../utils/annotationGroups.js';
import { requestArrangeSelection } from '../utils/alignMarks.js';
import { contextMenuInputOf, isTouchMenuInput } from '../utils/touchLongPress.js';
import { PageMenuList } from '../sidebar/PageActionsMenu.jsx';
import { availableActions, buildCanvasPageItems, buildPageMenuItems, nestPageMenuItems, runPageMenuAction } from '../sidebar/pageMenuItems.js';
import { keyboardControlProps } from '../utils/keyboardActivation.js';
import { menuKeyHint } from '../utils/menuKeyHints.js';
import { shortcutBinding } from '../utils/customKeyboardShortcuts.js';
import { marksHidden } from '../utils/marksHidden.js';
import { DIMENSION_LEADER_PT, dimensionCaptionOffset, dimensionCaptionTurn, dimensionLeader, isDimensionMeasure } from '../utils/measure/dimensionLine.js';
import { isSelectionBarDocked, setSelectionBarDocked } from '../utils/selectionBarDock.js';
import { setPropertiesPanelOpen } from '../utils/propertiesPanelStore.js';
import { canCopyMarkFormat } from '../utils/markFormat.js';
import { FLIP_MENU_ROWS, canFlipMark } from '../utils/flipMarks.js';

// w61: `getPageObjects(pageNumber)` (optional) returns the page's mark list,
// so the menu can note which marks it was opened on (by id) and still act on
// exactly those if another screen changes the list while it is open.
export function useAnnotationContextMenu({ getPageObjects = null, isActive = true } = {}) {
  const getPageObjectsRef = useRef(getPageObjects);
  getPageObjectsRef.current = getPageObjects;
  // UX: annotation right-click menu — anchored to the pointer.
  // { x, y, pageNumber, annotationIndex, calloutId, kind, groupIndices }.
  const [annotationContextMenu, setAnnotationContextMenu] = useState(null);

  const openAnnotationContextMenu = useCallback((descriptor) => {
    // KAL-75 (G4): the annotation context menu is an EDIT menu (Cut / Paste /
    // Delete / z-order call the save path directly) — suppress it entirely on
    // locked/read-only documents. Keyboard Cmd+C still covers copy.
    if (document.body.getAttribute('data-readonly') === 'true') return;
    // Hidden marks (Nightly 'hide-marks') get no mark menu: only the page's.
    if (marksHidden() && descriptor?.kind && descriptor.kind !== 'page') return;
    setAnnotationContextMenu(descriptor);
  }, []);

  const closeAnnotationContextMenu = useCallback(() => {
    setAnnotationContextMenu(null);
  }, []);
  // Back (phone gesture, Android button) closes the menu, not the document
  // (Nightly 'back-button'; it has no focus trap, so it registers itself).
  useBackLayer(Boolean(annotationContextMenu), closeAnnotationContextMenu);

  // Register the global annotation right-click handler for the active tab only.
  // Every open document tab keeps its PDFViewer mounted (tabBehind.js), so a
  // background tab must never overwrite or delete the front tab's handler (#1661).
  useEffect(() => {
    if (isActive === false) return undefined;
    const handler = (target) => {
      // Hidden marks (Nightly 'hide-marks') are not there to right-click:
      // the press opens the page's menu instead.
      const hidden = marksHidden() && target?.kind && target.kind !== 'page';
      const { pageNumber, annotationIndex, calloutId, kind, groupIndices, groupMarkerIds, surveyMarkerId, event } = hidden
        ? { pageNumber: target.pageNumber, event: target.event, kind: 'page', annotationIndex: null, calloutId: null, groupIndices: null, groupMarkerIds: null, surveyMarkerId: null }
        : target;
      // KAL-75 (G4): locked/read-only documents — this menu's items (Cut /
      // Paste / Delete / z-order) call the save path directly; suppress at
      // THIS entry too (the route from contextMenuDiagnostics lands here,
      // not on openAnnotationContextMenu).
      if (document.body.getAttribute('data-readonly') === 'true') return;
      // Opt-in diagnostic hook for right-click menu routing.
      const snapshot = {
        page: pageNumber,
        kind,
        annoIdx: annotationIndex,
        calloutId,
        groupCount: Array.isArray(groupIndices) ? groupIndices.length : 0,
        clientX: event?.clientX,
        clientY: event?.clientY
      };
      const line = `[CTXDIAG menu-open] ${JSON.stringify(snapshot)}`;
      appDebug(line);
      try {
        if (typeof window !== 'undefined' && typeof window.__ctxDiagMenuOpenWatcher === 'function') {
          window.__ctxDiagMenuOpenWatcher(snapshot);
        }
      } catch { /* ignore */ }
      const pageObjects = (() => {
        try { return getPageObjectsRef.current?.(pageNumber) || null; } catch { return null; }
      })();
      setAnnotationContextMenu(stampMenuTargetIds({
        x: event.clientX,
        y: event.clientY,
        pageNumber,
        annotationIndex,
        calloutId,
        kind, // 'page' | 'callout' | 'counter' | 'annotation' | 'group'
        // UX: Phase 19 follow-up — when kind === 'group', this holds the
        // array of selected annotation indices so batch handlers (cut,
        // copy, delete, z-order) can iterate them in one go.
        groupIndices: Array.isArray(groupIndices) ? groupIndices.slice() : null,
        // w53: Survey Markers — the one right-clicked ('surveyMarker' kind)
        // or those in the right-clicked selection ('group' kind).
        surveyMarkerId: surveyMarkerId || null,
        groupMarkerIds: Array.isArray(groupMarkerIds) ? groupMarkerIds.slice() : [],
        // Touch audit 2026-10-13 (T1/S2): 'touch' | 'pen' | 'mouse' - a menu
        // opened by a long press (or a touch screen's own contextmenu) takes
        // 44px rows.
        input: contextMenuInputOf(event),
      }, pageObjects));
    };
    window.__onAnnotationContextMenu = handler;
    return () => {
      if (window.__onAnnotationContextMenu === handler) delete window.__onAnnotationContextMenu;
    };
  }, [isActive]);

  // Dismiss the annotation context menu on outside click or Escape.
  // UX: capture phase + data-annotation-context-menu marker check. Capture
  // fires BEFORE any descendant's stopPropagation (e.g. Pdfjs's own
  // click handlers on its text/annotation layers), which is why the earlier
  // bubble-phase listener silently dropped clicks on Pdfjs surfaces.
  // Marker check replaces the menu-div's own onMouseDown stopPropagation
  // so the logic lives in one place: "is the click target inside the menu?"
  //
  // 2026-09-23: now one of the shared dismiss rules' light popovers
  // (src/components/dismissRules.js): an outside press still closes it and
  // still does its job (R1 — select the mark pressed, press the button); a
  // press on the bare page only closes it (R2); Escape closes it and nothing
  // under it (R5). Still capture phase, so descendants cannot stop it.
  // KAL-66: keyboard focus goes into the annotation menu as it opens, Up/Down move,
  // and focus returns to its button when it closes (mouse/touch unchanged).
  useMenuFocus(ANNOTATION_MENU_REF, Boolean(annotationContextMenu), { pageKeys: true });
  useEffect(() => {
    if (!annotationContextMenu) return undefined;
    let stop = null;
    // Delay attaching so the opening right-click's own press doesn't
    // instantly re-close the menu.
    const t = window.setTimeout(() => {
      stop = watchLightPopover({
        contains: (target) => Boolean(target.closest('[data-annotation-context-menu]')),
        close: () => setAnnotationContextMenu(null),
      });
    }, 0);
    return () => {
      window.clearTimeout(t);
      stop?.();
    };
  }, [annotationContextMenu]);

  return { annotationContextMenu, openAnnotationContextMenu, closeAnnotationContextMenu };
}

// Drawboard canvas audit chunk 7 (2026-10-13): the body of a mark menu - an
// icon row for the everyday actions, then the rest as rows, with the four
// order items folded into "Arrange ▸" (utils/contextMenuLayout.js sorts them).
// Keyboard: Up / Down between rows, Left / Right along the icon row, Right or
// Enter on Arrange opens it, Left closes it, Enter runs the focused item,
// Escape closes the menu (dismissRules). A menu opened by touch keeps 44 px
// targets (touchTargets.css + annotationContextMenu.css).
// Design review 2026-10-27: the rows under the icon row carry an icon too,
// like every other action menu (components/MenuRows.jsx picks by label).
const MARK_ROW_ICONS = { group: 'group', ungroup: 'ungroup', arrange: 'arrange', moveToLayer: 'layers', align: 'alignLeft', lock: 'lock', unlock: 'lock', saveToLibrary: 'library', copyFormat: 'brush', pasteFormat: 'paintBucket', applyToPages: 'pages', editNote: 'comment', flip: 'flipHorizontal', editSubject: 'edit', dockSelectionBar: 'alignBottom', floatSelectionBar: 'alignBottom' };
const markRowIcon = (it) => it.icon || MARK_ROW_ICONS[it.key] || menuIconFor(it.label);
// A row that is only a line or a title (the page menu has both).
const isPlainRow = (it) => Boolean(it?.separator || it?.header);
const MENU_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'];

const MENU_IS_MAC = typeof navigator !== 'undefined'
  && /(Mac|iPhone|iPod|iPad)/i.test(`${navigator.platform || ''} ${navigator.userAgent || ''}`);

function MarkMenuBody({ layout, touchRows, menuTarget, keyHints = true }) {
  const tip = useTooltip();
  // Nightly 'menu-keys': each item's key on its row and in its hint. Not on
  // a finger- or pen-opened menu, which has no keyboard to hand.
  const [keysOn] = useState(() => isFeatureOn('menu-keys'));
  const keyOf = (key) => (keysOn && keyHints && !touchRows ? menuKeyHint(key, { isMac: MENU_IS_MAC, binding: shortcutBinding }) : null);
  const keyCap = (key) => {
    const hint = keyOf(key);
    return hint ? <span className="annotation-menu-key" aria-hidden="true">{hint}</span> : null;
  };
  const rootRef = useRef(null);
  // The row whose submenu is open (Arrange, or Move to layer with the
  // 'layers' beta), its element, and the open submenu's element.
  const subRowRefs = useRef({});
  const submenuRef = useRef(null);
  const focusSubmenuOnOpenRef = useRef(false);
  // The open submenu row's key ('arrange', 'align', 'moveToLayer'), or null.
  // One at a time.
  const [openKey, setOpenKey] = useState(null);
  const setArrangeOpen = (open, key = null) => setOpenKey(open ? key : null);
  // Hover opens / closes Arrange for a real mouse only. A finger's tap also
  // sends compatibility mouse events (and the browser re-sends them when the
  // submenu appears), which shut the submenu the tap had just opened.
  const onMouseHover = (open, key = null) => (event) => {
    if (event.pointerType === 'mouse') setArrangeOpen(open, key);
  };
  const arrange = layout.rows.find((row) => row.submenu && row.key === openKey)
    || layout.rows.find((row) => row.submenu) || null;
  const isSubmenuKey = (key) => layout.rows.some((row) => row.submenu && row.key === key);

  const focusEl = (el) => { try { el?.focus({ preventScroll: true }); } catch { /* detached */ } };

  // Place the open submenu beside the Arrange row: to the right, or to the
  // left when the right side (less the desktop right rail) has no room; kept
  // above the bottom of the window.
  useLayoutEffect(() => {
    if (!openKey) return;
    const sub = submenuRef.current;
    const row = subRowRefs.current[openKey];
    const panel = rootRef.current?.closest('[data-annotation-context-menu]');
    if (!sub || !row || !panel) return;
    const pr = panel.getBoundingClientRect();
    const rr = row.getBoundingClientRect();
    const sr = sub.getBoundingClientRect();
    const side = submenuSide({
      menuLeft: pr.left,
      menuRight: pr.right,
      submenuWidth: sr.width,
      boundLeft: 8,
      boundRight: window.innerWidth - (touchRows ? 8 : DESKTOP_RIGHT_RAIL_WIDTH + 8),
    });
    sub.dataset.side = side;
    // KAL-793: fixed to the window, not hung off the menu, so a menu that
    // scrolls (a short window) never clips it. Taller than the window, it
    // scrolls too.
    const room = Math.max(0, window.innerHeight - 16);
    const subHeight = Math.min(sr.height, room);
    sub.style.position = 'fixed';
    sub.style.right = 'auto';
    sub.style.maxHeight = sr.height > room ? `${room}px` : '';
    sub.style.overflowY = sr.height > room ? 'auto' : '';
    sub.style.left = `${Math.round(side === 'right' ? pr.right + 2 : pr.left - 2 - sr.width)}px`;
    // Line the first submenu row up with its row (1px border + 4px pad).
    const wantTop = rr.top - 5;
    sub.style.top = `${Math.round(Math.max(8, Math.min(wantTop, window.innerHeight - 8 - subHeight)))}px`;
    clearMarkMenu(sub, menuTarget, getPageViewportBounds(null, window.innerWidth, window.innerHeight), [pr]);
    if (focusSubmenuOnOpenRef.current) {
      focusSubmenuOnOpenRef.current = false;
      focusEl(sub.querySelector('[data-submenu-key]:not([aria-disabled="true"])'));
    }
  }, [openKey, touchRows, menuTarget]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (!MENU_KEYS.includes(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
      const root = rootRef.current;
      // The copy fading out takes no keys.
      if (!root || root.closest('[data-motion-state="closing"]')) return;
      const active = document.activeElement;
      const inMenu = Boolean(active && root.contains(active));
      const handled = () => { event.preventDefault(); event.stopImmediatePropagation(); };
      if (event.key === 'Enter') {
        if (!inMenu) return;
        handled();
        if (active.getAttribute('aria-disabled') === 'true') return;
        const enterKey = active.getAttribute('data-menu-key');
        if (isSubmenuKey(enterKey)) {
          // Enter on a submenu row opens it with its first item focused.
          if (openKey === enterKey) focusEl(submenuRef.current?.querySelector('[data-submenu-key]:not([aria-disabled="true"])'));
          else { focusSubmenuOnOpenRef.current = true; setArrangeOpen(true, enterKey); }
          return;
        }
        active.click();
        return;
      }
      handled();
      const subKey = inMenu ? active.getAttribute('data-submenu-key') : null;
      if (subKey) {
        const subItems = [...(submenuRef.current?.querySelectorAll('[data-submenu-key]:not([aria-disabled="true"])') || [])];
        const at = subItems.indexOf(active);
        if (event.key === 'ArrowLeft') {
          const back = subRowRefs.current[openKey];
          setArrangeOpen(false);
          focusEl(back);
        } else if (subItems.length > 0) {
          const n = subItems.length;
          const next = event.key === 'ArrowDown' ? (at + 1) % n
            : event.key === 'ArrowUp' ? (at - 1 + n) % n
            : event.key === 'Home' ? 0
            : event.key === 'End' ? n - 1
            : at;
          focusEl(subItems[next]);
        }
        return;
      }
      const activeKey = inMenu ? active.getAttribute('data-menu-key') : null;
      if (event.key === 'ArrowRight' && isSubmenuKey(activeKey)) {
        if (layout.rows.find((row) => row.key === activeKey)?.disabled) return;
        if (openKey === activeKey) {
          focusEl(submenuRef.current?.querySelector('[data-submenu-key]:not([aria-disabled="true"])'));
        } else {
          focusSubmenuOnOpenRef.current = true;
          setArrangeOpen(true, activeKey);
        }
        return;
      }
      const stops = [
        layout.quick.filter((it) => !it.disabled).map((it) => it.key),
        ...layout.rows.filter((it) => !it.disabled && !isPlainRow(it)).map((it) => [it.key]),
      ];
      let current = null;
      if (activeKey) {
        const row = stops.findIndex((keys) => keys.includes(activeKey));
        if (row >= 0) current = { row, col: stops[row].indexOf(activeKey) };
      }
      const next = moveMenuFocus(stops, current, event.key);
      if (!next) return;
      const rows = stops.filter((keys) => keys.length > 0);
      const key = rows[next.row]?.[next.col];
      if (key !== openKey) setArrangeOpen(false);
      focusEl(root.querySelector(`[data-menu-key="${key}"]`));
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [layout, arrange, openKey]);

  // The hint sits above the icon row, clear of the rows below it.
  const tipFor = (label, key) => {
    if (touchRows) return {};
    const hint = keyOf(key);
    return tip(hint ? `${label} (${hint})` : label, 'above');
  };
  return (
    <div ref={rootRef} className="annotation-menu-body">
      <MenuGlide />
      {layout.quick.length > 0 && (
      <div role="group" aria-label="Edit" className="annotation-menu-quick">
        {layout.quick.map((it) => {
          const hint = tipFor(it.label, it.key);
          return (
          <button
            key={it.key}
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-menu-key={it.key}
            aria-label={it.label}
            aria-disabled={it.disabled ? 'true' : undefined}
            className={`annotation-menu-icon${it.key === 'delete' ? ' annotation-menu-icon--danger' : ''}`}
            onClick={it.disabled ? undefined : it.onClick}
            {...hint}
            onPointerEnter={(e) => { onMouseHover(false)(e); hint.onPointerEnter?.(e); }}
          >
            <Icon name={QUICK_ACTION_ICONS[it.key]} size={16} color="currentColor" />
          </button>
          );
        })}
      </div>
      )}
      {layout.quick.length > 0 && layout.rows.length > 0 && <div role="separator" className="annotation-menu-separator" />}
      {layout.rows.map((it) => (it.separator ? (
        <div key={it.key} role="separator" className="annotation-menu-separator" />
      ) : it.header ? (
        <div key={it.key} className="annotation-menu-header">{it.label}</div>
      ) : it.submenu ? (
        <div key={it.key} className="annotation-menu-subhost">
          <div
            ref={(el) => { subRowRefs.current[it.key] = el; }}
            role="menuitem"
            tabIndex={-1}
            data-menu-key={it.key}
            aria-haspopup="menu"
            aria-expanded={openKey === it.key ? 'true' : 'false'}
            aria-disabled={it.disabled ? 'true' : undefined}
            className={`annotation-menu-row${openKey === it.key ? ' is-open' : ''}`}
            // A mouse opens it on hover; a finger or pen taps it.
            onPointerEnter={it.disabled ? undefined : onMouseHover(true, it.key)}
            onClick={it.disabled ? undefined : () => setOpenKey((open) => (touchRows && open === it.key ? null : it.key))}
          >
            {markRowIcon(it) && <Icon name={markRowIcon(it)} size={14} color="currentColor" />}
            <span>{it.label}</span>
            <span className="annotation-menu-chevron" aria-hidden="true">
              <Icon name="chevronRight" size={14} color="currentColor" />
            </span>
          </div>
          {openKey === it.key && (
            <div ref={submenuRef} role="menu" aria-label={it.label} className="annotation-menu-submenu">
              {it.submenu.map((sub) => (
                <div
                  key={sub.key}
                  role="menuitem"
                  tabIndex={-1}
                  data-submenu-key={sub.key}
                  aria-disabled={sub.disabled ? 'true' : undefined}
                  className={`annotation-menu-row${sub.danger ? ' is-danger' : ''}`}
                  onClick={sub.disabled ? undefined : sub.onClick}
                >
                  {sub.icon && <Icon name={sub.icon} size={14} color="currentColor" />}
                  {sub.label}
                  {keyCap(sub.key)}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div
          key={it.key}
          role="menuitem"
          tabIndex={-1}
          data-menu-key={it.key}
          aria-disabled={it.disabled ? 'true' : undefined}
          className={`annotation-menu-row${it.danger ? ' is-danger' : ''}`}
          onPointerEnter={onMouseHover(false)}
          onClick={it.disabled ? undefined : it.onClick}
        >
          {markRowIcon(it) && <Icon name={markRowIcon(it)} size={14} color="currentColor" />}
          {it.label}
          {keyCap(it.key)}
        </div>
      )))}
    </div>
  );
}

// The phone's mark menu: the same icon row, then the rows. A row with a
// submenu swaps the box to its rows, under a row that goes back.
function PhoneMarkMenu({ quick, rows, onPick, onLayout }) {
  const [drilled, setDrilled] = useState(false);
  return (
    <>
      {!drilled && (
        <>
          <div role="group" aria-label="Edit" className="annotation-menu-quick" data-phone-quick="true">
            {quick.map((it) => (
              <button
                key={it.key}
                type="button"
                role="menuitem"
                data-menu-key={it.key}
                aria-label={it.label}
                aria-disabled={it.disabled ? 'true' : undefined}
                className={`annotation-menu-icon${it.key === 'delete' ? ' annotation-menu-icon--danger' : ''}`}
                onClick={it.disabled ? undefined : it.onClick}
              >
                <Icon name={QUICK_ACTION_ICONS[it.key]} size={18} color="currentColor" />
              </button>
            ))}
          </div>
          <div role="separator" className="annotation-menu-separator" />
        </>
      )}
      <PageMenuList
        items={rows}
        mobile
        onPick={onPick}
        onOpenChange={setDrilled}
        onLayout={onLayout}
        hoverBg="var(--surface-2)"
      />
    </>
  );
}

// renderAnnotationContextMenu — the createPortal render builder for the menu.
// Called from PDFViewer's JSX return with the current menu state, the stable
// closeAnnotationContextMenu callback, and an `actions` bundle of the viewer
// collaborators the menu items invoke. Destructures the bundle at the top so
// the body below is a verbatim copy of the previous inline implementation.
// The menu fades out like every other menu (motion.css); the copy that is
// leaving answers to no finder and takes no key or click (MotionPresence).
const MENU_LEAVING_PROPS = Object.freeze({ 'data-annotation-context-menu': undefined });

export function renderAnnotationContextMenu(annotationContextMenu, closeAnnotationContextMenu, actions) {
  if (typeof document === 'undefined') return null;
  const inPresence = (panel) => (
    <MotionPresence open={Boolean(panel)} kind="menu" closingProps={MENU_LEAVING_PROPS}>{panel}</MotionPresence>
  );
  if (!annotationContextMenu) return createPortal(inPresence(null), document.body);
  const {
    pasteAnnotationAt,
    pdfjsViewerRef,
    selectedNativeTextMarkupRef,
    setHasUnsavedAnnotations,
    onUnsavedAnnotationsChange,
    tabId,
    handleCutCallout,
    handleCopyCallout,
    handlePasteCallout,
    annotationsByPageRef,
    // w61: the page lists of the render drawing the menu (optional).
    annotationsByPageNow = null,
    setClipboardAnnotation,
    handleSaveAnnotations,
    setPendingSvgSelection,
    clipboardAnnotation,
    handleReorderAnnotation,
    // UX: one logical clipboard — the shape Cut/Copy items call this to clear
    // the callout clipboard so the most recent Copy/Cut always wins at paste
    // time (mirrors handleCopyCallout clearing the shape clipboard).
    clearCalloutClipboard = () => {},
    // UX: the callout clipboard value, so every menu's Paste item can paste
    // whichever clipboard is populated (shape OR callout) at the right-click
    // point — one paste rule everywhere.
    clipboardCallout = null,
    // UX: mobile parity (Phase D) — when true, the menu is re-skinned to the
    // demo's touch context-menu chrome (154/176px panel, radius 9, #181B20 /
    // #3C424D, 34px action rows, near-invisible dismiss scrim). Desktop
    // (mobileMode falsy) keeps its exact prior styling — demo ref
    // mobile-expo-go/src/styles.ts:856-902.
    mobileMode = false,
    // RULED 2026-09-28 owner: open editing + lock: bulk-delete planner bridge (PDFViewer's
    // requestBulkDeleteRef). Deletes go straight through (no confirmation) and
    // get one History row; user-locked marks are left out. Optional: mounts
    // without it fall back to the direct splice.
    requestBulkDelete = null,
    // Ownership inputs for the delete/cut partition below. Optional — when
    // either is missing (boot window) the legacy permissive behavior applies.
    viewerId = null,
    documentOwnerId = null,
    // w52: callouts selected together with shapes move with the group's
    // z-order items.
    selectedCalloutIds = null,
    // w53: Survey Markers in the family — restack a mixed selection in the
    // page's one stack (one save, one undo step) and delete markers.
    handleReorderFamily = null,
    deleteSurveyMarkers = null,
    // w53: one clipboard for any selection (marks + callouts + Survey
    // Markers) and Duplicate — utils/familyClipboard.js via PDFViewer.
    copyFamilySelection = null,
    duplicateFamilySelection = null,
    familyClipboard = null,
    pasteFamilyAt = null,
    // Mark library ('mark-library' beta): saveFamilyToLibrary(pageNumber,
    // selection) opens the Save to library card on those marks.
    saveFamilyToLibrary = null,
    // Layers ('layers' beta): moveSelectionToLayer(pageNumber, selection,
    // layerId) and the document's layer list ({ layers, pdfOpacity }).
    moveSelectionToLayer = null,
    layerState = null,
    // Nightly 'copy-format' (KAL-718, Drawboard's Copy Format / Paste
    // Format): copyMarkFormat(pageObject) keeps one mark's look,
    // pasteMarkFormat(pageNumber, selection) puts it on the picked marks;
    // markFormat is the kept look (null = nothing kept yet).
    // Nightly 'apply-to-pages' (KAL-720): requestApplyToPages(pageNumber,
    // selection) opens the Apply to pages card. Null on a one-page PDF.
    requestApplyToPages = null,
    // Nightly 'flip-marks': flipSelection(pageNumber, selection, axis).
    flipSelection = null,
    copyMarkFormat = null,
    pasteMarkFormat = null,
    markFormat = null,
    // Nightly 'group-marks' (Drawboard PDF Pro, row B13): PDFViewer's
    // handleGroupSelected(pageNumber, indices, calloutIds) and
    // handleUngroupSelected(...). Optional: without them no Group rows.
    groupSelection = null,
    ungroupSelection = null,
    // Owner ruling 2026-09-28 — Lock / Unlock on every object menu:
    // toggleLockSelection(pageNumber, { indices, calloutIds, markerIds }, lock)
    // and a Survey Marker record lookup by id.
    toggleLockSelection = null,
    resolveSurveyMarker = null,
    // w56: PDFViewer's handleBeginBatchDelete — arms a mixed marks+callouts
    // delete so the group menu's Delete is one save / one Undo.
    beginBatchDelete = null,
    // Owner 2026-10-07: a right-click (phone: long-press) on a bare page with
    // Pan or Select armed opens the page menu - the SAME list as the Pages
    // tab's (sidebar/pageMenuItems.js). { activeTool, pageCount,
    // clipboardPage, clipboardType, pageTransformations, handlers } where
    // handlers are the page operations (runPageMenuAction). Optional.
    pageMenu = null,
  } = actions;

  // May this mark be cut / deleted? RULED 2026-09-28 owner: open editing +
  // lock — any mark that is not user-locked (the boot window stays
  // permissive for unlocked marks, matching canSelectAnnotationByIndex /
  // deleteSelected in useSVGInteraction).
  const canModifyObj = (obj) => {
    if (!obj) return false;
    if (isUserLocked(obj)) return false;
    if (!viewerId || !documentOwnerId) return true;
    return canModify({ annotation: obj, viewerId, documentOwnerId });
  };
  // Lock / Unlock item for a set of members [{ obj, marker? }]. Every
  // member locked -> "Unlock"; otherwise "Lock" (locks the rest). Greyed out
  // when the viewer may toggle none of them (author / document owner only).
  const lockItemFor = (members, selection) => {
    const list = (members || []).filter((m) => m && m.obj);
    if (list.length === 0 || typeof toggleLockSelection !== 'function') return null;
    const allLocked = list.every((m) => isUserLocked(m.obj));
    const mayToggle = (m) => canToggleLock(m.marker
      ? { surveyMarker: m.obj, viewerId, documentOwnerId }
      : { annotation: m.obj, viewerId, documentOwnerId });
    const target = allLocked ? list : list.filter((m) => !isUserLocked(m.obj));
    const enabled = Boolean(viewerId) && target.some(mayToggle);
    return allLocked
      ? { label: 'Unlock', key: 'unlock', lock: false, enabled, selection }
      : { label: 'Lock', key: 'lock', lock: true, enabled, selection };
  };

  // Nightly 'group-marks' (Drawboard PDF Pro push 2026-11-12, row B13). A
  // group is a set of marks / callouts on one page sharing a group id
  // (utils/annotationGroups.js); a click on any member picks them all
  // (useSVGInteraction). Drawboard: Group is greyed for one mark, a pick of
  // two or more offers Group, and a picked group offers Ungroup instead.
  // Survey Markers are survey rows, not drawing, so a pick holding one is
  // not grouped. `objs` are the members' page objects (callouts as their
  // projected objects); `indices` the ordinary marks' page indexes.
  const barDockOn = isFeatureOn('toolbar-settings');
  // Both open the properties panel, which a phone never shows (Drawboard
  // has no panel on a phone), so the phone menu leaves them out (#2053).
  const subjectEditOn = !mobileMode && isFeatureOn('mark-subject') && isFeatureOn('properties-panel');
  const noteEditOn = !mobileMode && isFeatureOn('mark-note') && isFeatureOn('properties-panel');
  const groupMarksOn = isFeatureOn('group-marks')
    && typeof groupSelection === 'function' && typeof ungroupSelection === 'function';
  const groupIdOfObject = (obj) => (obj?.data?.type === 'callout'
    ? getCalloutGroupId(obj?.data?.legacyCallout)
    : getAnnotationGroupId(obj));
  const groupState = (objs, hasMarkers = false) => {
    const list = (objs || []).filter(Boolean);
    const ids = list.map(groupIdOfObject);
    const oneGroup = !hasMarkers && list.length >= 2 && ids.every((id) => id && id === ids[0]);
    // A locked mark keeps its group (the save puts it back, utils/markLock.js),
    // so the rows that would do nothing are greyed.
    const open = list.filter((o) => !isUserLocked(o));
    return {
      oneGroup,
      anyGrouped: ids.some(Boolean),
      canGroup: !hasMarkers && open.length >= 2,
      canUngroup: open.some((o) => groupIdOfObject(o)),
    };
  };

  return createPortal((() => {
    // w61: the targets noted (by id) when the menu opened, found again in
    // the page list as it is now — never a neighbour that slid into place.
    const ctx = resolveMenuTargets(
      annotationContextMenu,
      (annotationsByPageNow || annotationsByPageRef?.current)?.[annotationContextMenu.pageNumber]?.objects || null,
    );
    const logStub = (key) => console.log(`[AnnotCtxMenu] ${key} kind=${ctx.kind} page=${ctx.pageNumber} annoIdx=${ctx.annotationIndex} calloutId=${ctx.calloutId}`);
    // Menu item builder. action = wired callback; omit to log a stub.
    // UX: `enabled` (default true) controls the grayed-out / click-blocked
    // state for items like Paste-when-clipboard-empty. Disabled items still
    // render (so users can see the option exists) but clicks are ignored
    // and styling is muted to match Acrobat / Bluebeam / Figma behavior.
    // w61: an item acts only on the marks the menu was opened on. Paste works
    // at the right-click point with or without them; every other item is
    // greyed out once they are gone, and a click that lands while the list
    // changed under the drawn menu (the page ref runs one step ahead or
    // behind this render) closes the menu without acting.
    const targetFree = (key) => key === 'paste';
    const item = (label, key, action, enabled = true) => {
      const usable = enabled && !(ctx.targetsGone && !targetFree(key));
      return {
        label, key,
        disabled: !usable,
        onClick: usable
          ? () => {
              if (!targetFree(key)) {
                const atClick = resolveMenuTargets(
                  annotationContextMenu,
                  annotationsByPageRef?.current?.[annotationContextMenu.pageNumber]?.objects || null,
                );
                if (!sameMenuTargets(atClick, ctx)) {
                  console.warn(`[AnnotCtxMenu] ${key} skipped: the page changed under the menu (pdf=${(typeof window !== 'undefined' && window.__currentPdfName) || 'unknown.pdf'} page=${ctx.pageNumber})`);
                  closeAnnotationContextMenu();
                  return;
                }
              }
              if (action) action(); else logStub(key);
              closeAnnotationContextMenu();
            }
          : undefined,
      };
    };
    // UX: each separator must have a unique key. Previous `const SEP =
    // {..., key: sep-<rand>}` reused the same object across multiple slots
    // in the items array, which made React warn about duplicate children
    // keys. Factory ensures a fresh key per separator.
    let _sepCounter = 0;
    const sep = () => ({ separator: true, key: `sep-${_sepCounter++}` });

    // UX: right-click Paste just delegates to pasteAnnotationAt (declared
    // at top-level alongside handlePasteCallout so Cmd+V can share it).
    // Keeps this render closure small.
    const doPasteAnnotation = () => pasteAnnotationAt(ctx.pageNumber, ctx.x, ctx.y);
    // UX: one paste rule for every menu — paste whichever clipboard is
    // populated (only one ever is; Copy/Cut clears the other) at the
    // right-click point. Shapes center at the point via pasteAnnotationAt;
    // callouts center their text box there via handlePasteCallout's
    // cursor-anchored mode.
    // While every mark is hidden, nothing pastes (as Ctrl+V): a pasted mark
    // would be picked but unseen.
    const pasteBlocked = marksHidden();
    const doPasteAny = () => {
      if (pasteBlocked) return;
      if (familyClipboard && typeof pasteFamilyAt === 'function') {
        pasteFamilyAt(ctx.pageNumber, ctx.x, ctx.y);
      } else if (clipboardAnnotation) {
        doPasteAnnotation();
      } else if (clipboardCallout) {
        handlePasteCallout(ctx.pageNumber, { clientX: ctx.x, clientY: ctx.y });
      }
    };
    const hasAnyClipboard = !pasteBlocked && Boolean(clipboardAnnotation || clipboardCallout || familyClipboard);
    // Owner 2026-10-06: an item that would do nothing is disabled, not a
    // silent no-op - "Bring forward" on the top mark, "Send to back" on the
    // bottom one, and forward / backward with no overlapping mark that way
    // (handleReorderAnnotation's Figma step). Reads the drawn page once per
    // open; utils/disabledActions.js zOrderMenuState holds the rule.
    const zOrderFor = (index) => {
      const length = annotationsByPageRef.current?.[ctx.pageNumber]?.objects?.length || 0;
      const svg = typeof document !== 'undefined'
        ? queryFrontTab(`[data-svg-annotation-layer="${ctx.pageNumber}"]`)
        : null;
      const bboxOf = (i) => {
        const g = svg?.querySelector(`[data-annotation-index="${i}"]`)
          || svg?.querySelector(`[data-stack-index="${i}"]`);
        if (!g || typeof g.getBBox !== 'function') return null;
        try { return g.getBBox(); } catch (_e) { return null; }
      };
      const own = Number.isInteger(index) ? bboxOf(index) : null;
      const overlapToward = (step) => {
        if (!own) return undefined;
        for (let j = index + step; j >= 0 && j < length; j += step) {
          const b = bboxOf(j);
          if (b && !(own.x + own.width < b.x || b.x + b.width < own.x
            || own.y + own.height < b.y || b.y + b.height < own.y)) return true;
        }
        return false;
      };
      return zOrderMenuState({
        index,
        length,
        hasMarkers: Boolean(svg?.querySelector('[data-survey-marker-id]')),
        overlapAbove: overlapToward(1),
        overlapBelow: overlapToward(-1),
      });
    };
    // w53: Duplicate — a copy 16 page units down-right, one Undo step, the
    // clipboard untouched (same item on every menu).
    const duplicateItem = (selection) => item('Duplicate', 'duplicate', () => {
      if (typeof duplicateFamilySelection === 'function') duplicateFamilySelection(ctx.pageNumber, selection);
    }, typeof duplicateFamilySelection === 'function');
    // Mark library: "Save to library" on every mark menu (flag on only).
    const libraryItems = (selection) => (typeof saveFamilyToLibrary === 'function'
      ? [item('Save to library', 'saveToLibrary', () => saveFamilyToLibrary(ctx.pageNumber, selection))]
      : []);
    // Nightly 'toolbar-settings' (VT-52): dock the picked bar to the bottom of
    // the page area, or float it by the mark again. Not on a phone, where the
    // bar always sits at the bottom.
    const barItems = () => (barDockOn && !mobileMode
      ? [isSelectionBarDocked()
        ? item('Float bar by mark', 'floatSelectionBar', () => setSelectionBarDocked(false))
        : item('Dock bar to bottom', 'dockSelectionBar', () => setSelectionBarDocked(true))]
      : []);
    // Nightly 'mark-subject': "Edit subject" opens the properties panel on the
    // Subject box (page marks only; callouts and Survey Markers have none).
    // Opens the properties panel and puts the cursor in one of its boxes.
    // The panel shows the picked marks, and with the Hand a right click opens
    // the menu of a mark that is not picked, so its marks are picked first.
    const focusPanelBox = (selector, selectAll, indices) => {
      setPendingSvgSelection?.({ pageNumber: ctx.pageNumber, annotationIndices: indices, surveyMarkerIds: [], exclusive: true, tick: Date.now() });
      setPropertiesPanelOpen(true);
      const focusBox = (tries) => {
        // The live panel only: a panel copy still playing its exit (unpinned a
        // moment ago) keeps its boxes, inert, and sits earlier in the page,
        // so an unscoped look-up focused that copy and nothing happened.
        const box = typeof document !== 'undefined' ? document.querySelector(`[data-properties-panel="true"] ${selector}`) : null;
        if (box) {
          box.focus();
          if (selectAll) box.select?.();
          else if (typeof box.value === 'string') box.setSelectionRange?.(box.value.length, box.value.length);
          return;
        }
        if (tries > 0) requestAnimationFrame(() => focusBox(tries - 1));
      };
      requestAnimationFrame(() => focusBox(20));
    };
    const subjectItems = (indices) => [
      ...(subjectEditOn ? [item('Edit subject', 'editSubject', () => focusPanelBox('[data-props-subject]', true, indices))] : []),
      // Nightly 'mark-note' (KAL-721, Drawboard's Edit Note): the panel's
      // Note box, cursor at the end of what is there.
      ...(noteEditOn ? [item('Edit note', 'editNote', () => focusPanelBox('[data-props-note]', false, indices))] : []),
    ];
    // Layers beta: "Move to layer ▸" (Drawboard's Change layer), listing the
    // document's layers. A layer every picked mark is already on is greyed
    // out; a hidden one says so (the marks vanish with it, as in Drawboard).
    const layerItems = (selection) => {
      const layers = layerState?.layers || [];
      if (typeof moveSelectionToLayer !== 'function' || layers.length < 2) return [];
      const objects = annotationsByPageRef.current?.[ctx.pageNumber]?.objects || [];
      const calloutIds = new Set((selection.calloutIds || []).map(String));
      const picked = [
        ...(selection.indices || []).map((i) => objects[i]).filter((o) => o && o?.data?.type !== 'callout'),
        ...objects.filter((o) => o?.data?.type === 'callout' && calloutIds.has(String(o?.data?.id))),
      ];
      if (picked.length === 0) return [];
      const onLayer = new Set(picked.map((o) => resolveLayerId(o, layerState)));
      return [{
        key: 'moveToLayer',
        label: 'Move to layer',
        disabled: ctx.targetsGone === true,
        submenu: layers.map((layer) => item(
          layer.visible ? layer.name : `${layer.name} (hidden)`,
          `moveToLayer:${layer.id}`,
          () => moveSelectionToLayer(ctx.pageNumber, selection, layer.id),
          !(onLayer.size === 1 && onLayer.has(layer.id)),
        )),
      }];
    };
    // Nightly 'apply-to-pages': "Apply to pages…" under Save to library.
    // Survey Markers stay on their page, so a pick of only markers has none.
    const applyPagesItems = (selection) => {
      if (typeof requestApplyToPages !== 'function') return [];
      const marks = (selection.indices || []).length + (selection.calloutIds || []).length;
      if (marks === 0) return [];
      return [item('Apply to pages…', 'applyToPages', () => requestApplyToPages(ctx.pageNumber, selection))];
    };
    // Nightly 'flip-marks' (KAL-723): "Flip ▸ Horizontal / Vertical" mirrors
    // the pick as one piece. Greyed when every picked member is locked or is
    // a text highlight (nothing would move).
    const flipItems = (selection) => {
      if (typeof flipSelection !== 'function') return [];
      const objects = annotationsByPageRef.current?.[ctx.pageNumber]?.objects || [];
      const calloutIds = new Set((selection.calloutIds || []).map(String));
      const picked = [
        ...(selection.indices || []).map((i) => objects[i]).filter((o) => o && o?.data?.type !== 'callout'),
        ...objects.filter((o) => o?.data?.type === 'callout' && calloutIds.has(String(o?.data?.id))),
      ];
      if (picked.length === 0) return [];
      const movable = picked.some((o) => (o?.data?.type === 'callout' ? canModifyObj(o) && !isUserLocked(o) : canFlipMark(o)));
      return [{
        key: 'flip',
        label: 'Flip',
        disabled: ctx.targetsGone === true || !movable,
        submenu: FLIP_MENU_ROWS.map((row) => item(
          row.label,
          `flip:${row.axis}`,
          () => flipSelection(ctx.pageNumber, selection, row.axis),
          movable,
        )),
      }];
    };
    // Nightly 'copy-format': Copy format (one mark with a look to copy) and
    // Paste format (greyed until a look is kept), under Paste.
    const formatItems = (selection, sourceObj = null) => {
      if (typeof copyMarkFormat !== 'function' || typeof pasteMarkFormat !== 'function') return [];
      return [
        item('Copy format', 'copyFormat', () => copyMarkFormat(sourceObj), canCopyMarkFormat(sourceObj)),
        item('Paste format', 'pasteFormat', () => pasteMarkFormat(ctx.pageNumber, selection), Boolean(markFormat)),
      ];
    };
    // Owner ruling 2026-09-28: Lock / Unlock, right under Delete.
    const lockMenuItems = (members, selection) => {
      const spec = lockItemFor(members, selection);
      if (!spec) return [];
      return [item(spec.label, spec.key, () => {
        toggleLockSelection(ctx.pageNumber, spec.selection, spec.lock);
      }, spec.enabled)];
    };

    // Group / Ungroup rows (Nightly 'group-marks'); see groupState above.
    const groupMenuItems = (objs, { indices = [], calloutIds = [], hasMarkers = false } = {}) => {
      if (!groupMarksOn) return [];
      const state = groupState(objs, hasMarkers);
      const run = (fn) => () => fn(ctx.pageNumber, indices, calloutIds);
      if (state.oneGroup) return [item('Ungroup', 'ungroup', run(ungroupSelection), state.canUngroup)];
      return [
        item('Group', 'group', run(groupSelection), state.canGroup),
        ...(state.anyGrouped ? [item('Ungroup', 'ungroup', run(ungroupSelection), state.canUngroup)] : []),
      ];
    };

    let items;
    if (ctx.kind === 'textMarkup') {
      items = [
        item('Delete', 'delete', () => {
          const deleted = pdfjsViewerRef.current?.deleteSelectedTextMarkupAnnotation?.();
          if (!deleted) return;
          selectedNativeTextMarkupRef.current = null;
          setHasUnsavedAnnotations(true);
          if (onUnsavedAnnotationsChange) {
            onUnsavedAnnotationsChange(true, tabId);
          }
        }),
      ];
    } else if (ctx.kind === 'callout') {
      // Group / Ungroup rows come from groupMenuItems (Nightly 'group-marks').
      //
      // UX: 2026-07-17 — callout menu parity with the shape menu, audited
      // item by item. Cut / Copy / Paste / Delete are 1:1 with the shape
      // menu (same clipboard rules, same paste-at-point rule, same gated
      // delete).
      //
      // UX: w52 (2026-09-28, owner: "annotations are annotations") — the four
      // z-order items (Bring to front / Bring forward / Send backward / Send
      // to back) are on the callout menu too, exactly like the shape menu.
      // A callout is a mark in its page's one stacking order
      // (annotationsByPage[page].objects, persisted per mark as `z` —
      // src/services/annotationStackOrder.js), drawn in that order by the SVG
      // layer, the canvas painter, thumbnails, export and print. So any mark
      // can go above or below a callout, and a callout above or below any
      // mark. The items resolve the callout's slot in page.objects and call
      // the SAME handleReorderAnnotation the shape menu uses (one undo step,
      // same Figma-style overlap-aware forward/backward).
      //
      // Resolve the right-clicked callout's projected group object (data.type
      // === 'callout', id at data.id) so Cut / Delete / Lock read its user lock
      // (RULED 2026-09-28 owner: open editing + lock: any editor cuts or deletes it unless it is locked).
      const findCalloutObj = () => {
        const page = annotationsByPageRef.current?.[ctx.pageNumber];
        if (!page?.objects || !ctx.calloutId) return null;
        return page.objects.find(
          (o) => o?.data?.type === 'callout' && o?.data?.id === ctx.calloutId
        ) || null;
      };
      // w52: the callout's slot in its page's stacking order.
      const reorderCallout = (direction) => {
        const page = annotationsByPageRef.current?.[ctx.pageNumber];
        if (!page?.objects || !ctx.calloutId) return;
        const index = page.objects.findIndex(
          (o) => o?.data?.type === 'callout' && o?.data?.id === ctx.calloutId
        );
        if (index < 0) return;
        handleReorderAnnotation(ctx.pageNumber, index, direction);
      };
      const calloutObj = findCalloutObj();
      const calloutEditable = !calloutObj || canModifyObj(calloutObj);
      const calloutZ = zOrderFor(calloutObj
        ? annotationsByPageRef.current?.[ctx.pageNumber]?.objects?.indexOf(calloutObj)
        : null);
      items = [
        item('Cut', 'cut', () => {
          if (!ctx.calloutId) return;
          const obj = findCalloutObj();
          // Lock gate (boot window permissive inside canModifyObj - matches
          // the shape Cut item). A callout that can't be resolved from the
          // page projection is a no-op rather than an ungated cut.
          if (!obj || !canModifyObj(obj)) return;
          handleCutCallout(ctx.calloutId);
        }, calloutEditable),
        item('Copy', 'copy', () => ctx.calloutId && handleCopyCallout(ctx.calloutId)),
        // UX: paste lands at the right-click point (same cursor-anchored rule
        // as Cmd+V and the shape menu's doPasteAnnotation). ctx.x/y are the
        // right-click's client coords. doPasteAny covers both clipboards.
        item('Paste', 'paste', doPasteAny, hasAnyClipboard),
        ...formatItems({ calloutIds: [ctx.calloutId] }, calloutObj),
        duplicateItem({ calloutIds: [ctx.calloutId] }),
        ...libraryItems({ calloutIds: [ctx.calloutId] }),
        ...applyPagesItems({ calloutIds: [ctx.calloutId] }),
        ...flipItems({ calloutIds: [ctx.calloutId] }),
        ...layerItems({ calloutIds: [ctx.calloutId] }),
        ...barItems(),
        // UX: right-click Delete = the SAME gated delete as pressing Delete/
        // Backspace with the callout selected — PDFViewer's
        // handleDeleteSelectedCallouts (canModify ownership check, undo
        // checkpoint, trash history). SVGAnnotationLayer publishes that
        // callback on window.__onDeleteSelectedCallouts (same global-
        // registration pattern as window.__onAnnotationContextMenu above),
        // so the menu never bypasses the ownership gate.
        item('Delete', 'delete', () => {
          if (ctx.calloutId && typeof window.__onDeleteSelectedCallouts === 'function') {
            window.__onDeleteSelectedCallouts([ctx.calloutId]);
          }
        }, calloutEditable),
        ...groupMenuItems([calloutObj], { calloutIds: [ctx.calloutId] }),
        ...lockMenuItems(calloutObj ? [{ obj: calloutObj }] : [], { calloutIds: [ctx.calloutId] }),
        sep(),
        // w52: same z-order block as the shape menu, same handler.
        item('Bring to front', 'bringToFront', () => reorderCallout('front'), calloutZ.front),
        item('Bring forward', 'bringForward', () => reorderCallout('forward'), calloutZ.forward),
        item('Send backward', 'sendBackward', () => reorderCallout('backward'), calloutZ.backward),
        item('Send to back', 'sendToBack', () => reorderCallout('back'), calloutZ.back),
      ];
    } else if (ctx.kind === 'counter') {
      // w52 (2026-09-28): right-clicking the page while the Counter tool is
      // armed. The old lone "Continue pin" item did nothing (no handler ever
      // existed). A pin (or any mark) under the pointer now resolves to the
      // normal annotation menu in annotationHitTest; bare page = the page
      // menu, same as every other tool.
      items = [
        item('Paste', 'paste', doPasteAny, hasAnyClipboard),
      ];
    } else if (ctx.kind === 'annotation') {
      const menuObj = annotationsByPageRef.current?.[ctx.pageNumber]?.objects?.[ctx.annotationIndex] || null;
      const menuObjEditable = !menuObj || canModifyObj(menuObj);
      const menuZ = zOrderFor(ctx.annotationIndex);
      items = [
        // UX: Cut = Copy + Delete. Stashes a deep clone of the shape on
        // the clipboard with mode='cut' (so doPasteAnnotation clears the
        // clipboard after the first paste, matching Acrobat/Figma), then
        // splices the original out of the page. Clears selection after
        // the splice the same way right-click Delete does — the index
        // slot now points at a different shape, so keeping it selected
        // would be confusing. If the page or index isn't resolvable this
        // falls through as a no-op rather than corrupting state.
        item('Cut', 'cut', () => {
          const page = annotationsByPageRef.current?.[ctx.pageNumber];
          if (!page?.objects || ctx.annotationIndex == null) return;
          if (ctx.annotationIndex < 0 || ctx.annotationIndex >= page.objects.length) return;
          const obj = page.objects[ctx.annotationIndex];
          if (!obj) return;
          // RULED 2026-09-28 owner: open editing + lock: Cut takes anyone's mark with no confirmation;
          // a user-locked mark stays (canModifyObj).
          if (!canModifyObj(obj)) return;
          // One clipboard: the family clipboard Paste / Paste in place read.
          if (typeof copyFamilySelection === 'function') {
            copyFamilySelection(ctx.pageNumber, { indices: [ctx.annotationIndex] }, 'cut');
            return;
          }
          setClipboardAnnotation({
            object: deepClone(obj),
            sourcePageNumber: ctx.pageNumber,
            mode: 'cut',
          });
          clearCalloutClipboard();
          const next = deepClone(page);
          next.objects.splice(ctx.annotationIndex, 1);
          handleSaveAnnotations(ctx.pageNumber, next, {
            source: 'object:modified',
            action: 'cut',
            checkpointPolicy: 'normal',
          });
          setPendingSvgSelection({
            pageNumber: ctx.pageNumber,
            annotationIndex: null,
            tick: Date.now(),
          });
        }, menuObjEditable),
        // UX: Copy stashes the targeted shape's Fabric JSON + source page
        // on the clipboardAnnotation state (see ~line 11058). No visual
        // change — Paste is where the user sees the result. Matches the
        // callout clipboard pattern at ~line 11097.
        item('Copy', 'copy', () => {
          const page = annotationsByPageRef.current?.[ctx.pageNumber];
          const obj = page?.objects?.[ctx.annotationIndex];
          if (!obj) return;
          // One clipboard: the family clipboard Paste / Paste in place read.
          if (typeof copyFamilySelection === 'function'
            && copyFamilySelection(ctx.pageNumber, { indices: [ctx.annotationIndex] }, 'copy')) return;
          setClipboardAnnotation({
            object: deepClone(obj),
            sourcePageNumber: ctx.pageNumber,
            mode: 'copy',
          });
          clearCalloutClipboard();
        }),
        // UX: Paste drops a clone of the clipboardAnnotation onto the
        // right-clicked page. See doPasteAnnotation() above for the full
        // behavior + live diagnostic dump. Grayed out when the clipboard
        // is empty — matches Acrobat, Drawboard PDF, Bluebeam, Figma.
        item('Paste', 'paste', doPasteAny, hasAnyClipboard),
        ...formatItems({ indices: [ctx.annotationIndex] }, menuObj),
        duplicateItem({ indices: [ctx.annotationIndex] }),
        ...libraryItems({ indices: [ctx.annotationIndex] }),
        ...applyPagesItems({ indices: [ctx.annotationIndex] }),
        ...flipItems({ indices: [ctx.annotationIndex] }),
        ...layerItems({ indices: [ctx.annotationIndex] }),
        ...subjectItems([ctx.annotationIndex]),
        ...barItems(),
        // UX: right-click Delete mirrors the keyboard Delete/Backspace path.
        // RULED 2026-09-28 owner: open editing + lock: Delete takes anyone's mark with no confirmation
        // (via the planner when present, for the History row); a user-locked mark
        // stays.
        // After the save, broadcast a "clear selection on this page" command
        // via pendingSvgSelection (annotationIndex: null) so the selection
        // doesn't stick to the shape that slides into the deleted index
        // slot after the splice — the user expects everything dismissed.
        item('Delete', 'delete', () => {
          const page = annotationsByPageRef.current?.[ctx.pageNumber];
          if (!page?.objects || ctx.annotationIndex == null) return;
          if (ctx.annotationIndex < 0 || ctx.annotationIndex >= page.objects.length) return;
          const obj = page.objects[ctx.annotationIndex];
          if (!obj) return;
          // Open editing: any mark that is not user-locked.
          if (!canModifyObj(obj)) return;
          const runDelete = () => {
            const next = deepClone(page);
            next.objects.splice(ctx.annotationIndex, 1);
            handleSaveAnnotations(ctx.pageNumber, next, {
              source: 'object:modified',
              action: 'delete',
              checkpointPolicy: 'normal',
            });
            setPendingSvgSelection({
              pageNumber: ctx.pageNumber,
              annotationIndex: null,
              tick: Date.now(),
            });
          };
          if (typeof requestBulkDelete === 'function' && obj.id != null) {
            requestBulkDelete({
              candidateIds: [obj.id],
              snapshotObjects: [deepClone(obj)],
              pageNumber: ctx.pageNumber,
              runDelete,
            });
            return;
          }
          // Direct fallback (planner absent or id-less mark).
          runDelete();
        }, menuObjEditable),
        ...groupMenuItems([menuObj], { indices: [ctx.annotationIndex] }),
        ...lockMenuItems(menuObj ? [{ obj: menuObj }] : [], { indices: [ctx.annotationIndex] }),
        // measure-plus (Drawboard's right-click): a dimension line's leader
        // goes back to the default offset, in one undo step.
        ...(isDimensionMeasure(menuObj) ? [item('Reset leader line', 'resetLeaderLine', () => {
          const page = annotationsByPageRef.current?.[ctx.pageNumber];
          const target = page?.objects?.[ctx.annotationIndex];
          if (!isDimensionMeasure(target) || !canModifyObj(target)) return;
          const next = deepClone(page);
          const measure = next.objects[ctx.annotationIndex].data.measure;
          measure.dim = { ...measure.dim, leader: DIMENSION_LEADER_PT };
          handleSaveAnnotations(ctx.pageNumber, next, {
            source: 'object:modified',
            action: 'leader-reset',
            checkpointPolicy: 'normal',
          });
        }, menuObjEditable && dimensionLeader(menuObj) !== DIMENSION_LEADER_PT),
        item('Reset caption position', 'resetCaptionPosition', () => {
          const page = annotationsByPageRef.current?.[ctx.pageNumber];
          const target = page?.objects?.[ctx.annotationIndex];
          if (!isDimensionMeasure(target) || !canModifyObj(target)) return;
          const next = deepClone(page);
          const measure = next.objects[ctx.annotationIndex].data.measure;
          const dim = { ...measure.dim };
          delete dim.captionOffset;
          delete dim.captionTurn;
          measure.dim = dim;
          handleSaveAnnotations(ctx.pageNumber, next, {
            source: 'object:modified',
            action: 'caption-reset',
            checkpointPolicy: 'normal',
          });
        }, menuObjEditable && Boolean(dimensionCaptionOffset(menuObj) || dimensionCaptionTurn(menuObj)))] : []),
        sep(),
        // UX: z-order — mirrors Illustrator/Figma/Photoshop placement
        // (flat block after Delete, above Group). Handler resolves each
        // direction ('forward' / 'backward' / 'front' / 'back') with a
        // Figma-style overlap-aware target so each press lands the shape
        // past the next spatially-overlapping neighbor. Re-broadcasts
        // the selection at the new slot so the shape
        // stays visibly selected after reorder. Hotkey parity lives in
        // SVGAnnotationLayer's keydown useEffect:
        //   Cmd+Shift+]  → Bring to Front
        //   Cmd+]        → Bring Forward
        //   Cmd+[        → Send Backward
        //   Cmd+Shift+[  → Send to Back
        item('Bring to front', 'bringToFront', () => {
          handleReorderAnnotation(ctx.pageNumber, ctx.annotationIndex, 'front');
        }, menuZ.front),
        item('Bring forward', 'bringForward', () => {
          if (ctx.annotationIndex == null) return;
          handleReorderAnnotation(ctx.pageNumber, ctx.annotationIndex, 'forward');
        }, menuZ.forward),
        item('Send backward', 'sendBackward', () => {
          if (ctx.annotationIndex == null) return;
          handleReorderAnnotation(ctx.pageNumber, ctx.annotationIndex, 'backward');
        }, menuZ.backward),
        item('Send to back', 'sendToBack', () => {
          handleReorderAnnotation(ctx.pageNumber, ctx.annotationIndex, 'back');
        }, menuZ.back),
      ];
    } else if (ctx.kind === 'surveyMarker' && ctx.surveyMarkerId) {
      // UX: w53 (2026-09-28, owner: "annotations are annotations") — the
      // Survey Marker menu is the shape menu: Paste, Delete and the four
      // z-order items (the marker takes its place in the page's one stack).
      // Delete uses the marker's own delete (ownership gate, trash, History
      // row, linked-Excel row removal).
      const reorderMarker = (direction) => {
        if (typeof handleReorderFamily !== 'function') return;
        handleReorderFamily(ctx.pageNumber, { markerIds: [ctx.surveyMarkerId], direction });
      };
      const markerRecord = typeof resolveSurveyMarker === 'function' ? resolveSurveyMarker(ctx.surveyMarkerId) : null;
      const markerEditable = !markerRecord || !isUserLocked(markerRecord);
      items = [
        // Owner ruling 2026-09-28: Cut picks up the survey item's PLACEMENT
        // only - the item, its Excel row and its answers stay (the survey
        // panel shows it "Not on page"); Paste puts the SAME item back.
        item('Cut', 'cut', () => copyFamilySelection?.(ctx.pageNumber, { markerIds: [ctx.surveyMarkerId] }, 'cut'),
          markerEditable && typeof copyFamilySelection === 'function'),
        item('Copy', 'copy', () => copyFamilySelection?.(ctx.pageNumber, { markerIds: [ctx.surveyMarkerId] }, 'copy')),
        item('Paste', 'paste', doPasteAny, hasAnyClipboard),
        duplicateItem({ markerIds: [ctx.surveyMarkerId] }),
        ...libraryItems({ markerIds: [ctx.surveyMarkerId] }),
        item('Delete', 'delete', () => {
          if (typeof deleteSurveyMarkers === 'function') deleteSurveyMarkers([ctx.surveyMarkerId]);
        }, markerEditable),
        ...lockMenuItems(markerRecord ? [{ obj: markerRecord, marker: true }] : [], { markerIds: [ctx.surveyMarkerId] }),
        sep(),
        item('Bring to front', 'bringToFront', () => reorderMarker('front')),
        item('Bring forward', 'bringForward', () => reorderMarker('forward')),
        item('Send backward', 'sendBackward', () => reorderMarker('backward')),
        item('Send to back', 'sendToBack', () => reorderMarker('back')),
      ];
    } else if (ctx.kind === 'group' && Array.isArray(ctx.groupIndices)
      // w56: selected callouts count as members too (a mark + a callout,
      // or two callouts, is a multi-selection with the group menu).
      && (ctx.groupIndices.length + (ctx.groupMarkerIds?.length || 0)
        + (selectedCalloutIds && typeof selectedCalloutIds.size === 'number' ? selectedCalloutIds.size : 0)) >= 2) {
      // UX: Phase 19 follow-up — right-click inside the outer dashed
      // box of a multi-selection. Cut/Copy/Paste/Delete and the four
      // z-order items each operate on every selected annotation at
      // once, sorted descending so splicing doesn't shift indices
      // mid-loop. Group / Ungroup stay visual-only until the user
      // gives the go-ahead to wire them (deferred alongside Shift-
      // add and Alt-subtract parity).
      const sortedDesc = [...ctx.groupIndices].sort((a, b) => b - a);
      const sortedAsc = [...ctx.groupIndices].sort((a, b) => a - b);

      // indicesAsc parameter (default: the whole selection) lets Cut collect
      // only the viewer's own members — see the Cut item below.
      const copyAll = (indicesAsc = sortedAsc) => {
        const page = annotationsByPageRef.current?.[ctx.pageNumber];
        if (!page?.objects) return null;
        const collected = [];
        let minLeft = Infinity, minTop = Infinity;
        for (const idx of indicesAsc) {
          const obj = page.objects[idx];
          if (!obj) continue;
          collected.push(deepClone(obj));
          const l = typeof obj.left === 'number' ? obj.left : 0;
          const t = typeof obj.top === 'number' ? obj.top : 0;
          if (l < minLeft) minLeft = l;
          if (t < minTop) minTop = t;
        }
        if (collected.length === 0) return null;
        return {
          objects: collected,
          bbox: {
            left: Number.isFinite(minLeft) ? minLeft : 0,
            top: Number.isFinite(minTop) ? minTop : 0,
          },
          sourcePageNumber: ctx.pageNumber,
        };
      };

      // A group z-order command is one atomic permutation. Calling the
      // single-object reorder callback repeatedly reads changing indices from
      // the live ref and can move a neighbor instead of the selected object.
      // Keep relative order within the selection and commit only once.
      const reorderAll = (direction) => {
        // w53: family planner (same permutation; Survey Markers too).
        if (typeof handleReorderFamily === 'function') {
          handleReorderFamily(ctx.pageNumber, {
            indices: sortedAsc,
            calloutIds: Array.from(selectedCalloutIds || []),
            markerIds: ctx.groupMarkerIds || [],
            direction,
          });
          return;
        }
        const page = annotationsByPageRef.current?.[ctx.pageNumber];
        if (!page?.objects?.length) return;
        // w52: the selection moves as ONE block through the shared stack
        // helper (same permutation as the keyboard Cmd+]/[ path), and any
        // callouts selected with the shapes move with them.
        const calloutSlots = [];
        if (selectedCalloutIds && typeof selectedCalloutIds.has === 'function' && selectedCalloutIds.size > 0) {
          page.objects.forEach((object, index) => {
            if (object?.data?.type === 'callout' && selectedCalloutIds.has(object?.data?.id)) calloutSlots.push(index);
          });
        }
        const result = reorderSelectionInStack(page.objects, [...sortedAsc, ...calloutSlots], direction);
        if (!result.changed) return;
        const next = deepClone(page);
        next.objects = result.objects.map((object) => deepClone(object));
        handleSaveAnnotations(ctx.pageNumber, next, {
          source: 'object:modified',
          action: 'reorder-group',
          checkpointPolicy: 'normal',
        });
        setPendingSvgSelection({
          pageNumber: ctx.pageNumber,
          // Shapes only: callout selection is keyed by id and survives the move.
          annotationIndices: result.selectedIndices.filter(
            (index) => result.objects[index]?.data?.type !== 'callout'
          ),
          tick: Date.now(),
        });
      };

      // w53: the whole selection — marks, callouts, Survey Markers.
      const familySelection = {
        indices: sortedAsc,
        calloutIds: Array.from(selectedCalloutIds || []),
        markerIds: ctx.groupMarkerIds || [],
      };
      // Owner ruling 2026-09-28: the group's members for Lock / Unlock, and
      // whether any of them can still be cut / deleted (locked ones stay).
      const groupPage = annotationsByPageRef.current?.[ctx.pageNumber];
      const groupCalloutIdSet = new Set(familySelection.calloutIds.map(String));
      const groupMembers = [
        ...sortedAsc.map((idx) => ({ obj: groupPage?.objects?.[idx] })),
        ...(groupPage?.objects || [])
          .filter((o) => o?.data?.type === 'callout' && groupCalloutIdSet.has(String(o?.data?.id)))
          .map((obj) => ({ obj })),
        ...familySelection.markerIds.map((id) => ({
          obj: typeof resolveSurveyMarker === 'function' ? resolveSurveyMarker(id) : null,
          marker: true,
        })),
      ].filter((m) => m.obj);
      const groupHasEditable = groupMembers.length === 0 || groupMembers.some((m) => !isUserLocked(m.obj));
      // Nightly 'group-marks': the drawing members (ordinary marks by page
      // index, callouts by id) and whether the pick is exactly one group.
      const groupDrawn = groupMembers.filter((m) => !m.marker).map((m) => m.obj);
      const groupHasMarkers = familySelection.markerIds.length > 0;
      const pickedGroupState = groupState(groupDrawn, groupHasMarkers);
      const groupRows = groupMenuItems(groupDrawn, {
        indices: sortedAsc.filter((idx) => groupPage?.objects?.[idx]?.data?.type !== 'callout'),
        calloutIds: familySelection.calloutIds,
        hasMarkers: groupHasMarkers,
      });
      items = [
        item('Cut', 'cut', () => {
          if (typeof copyFamilySelection === 'function') {
            copyFamilySelection(ctx.pageNumber, familySelection, 'cut');
            return;
          }
          const page = annotationsByPageRef.current?.[ctx.pageNumber];
          if (!page?.objects) return;
          // RULED 2026-09-28 owner: open editing + lock: Cut takes every member that is not user-locked;
          // the clipboard matches the splice exactly, so Paste never duplicates a
          // member that stayed on the page.
          const ownAsc = sortedAsc.filter((idx) => canModifyObj(page.objects[idx]));
          if (ownAsc.length === 0) return;
          const copy = copyAll(ownAsc);
          if (!copy) return;
          setClipboardAnnotation({ ...copy, mode: 'cut' });
          clearCalloutClipboard();
          const next = deepClone(page);
          for (const idx of [...ownAsc].reverse()) {
            if (idx >= 0 && idx < next.objects.length) next.objects.splice(idx, 1);
          }
          handleSaveAnnotations(ctx.pageNumber, next, {
            source: 'object:modified',
            action: 'cut',
            checkpointPolicy: 'normal',
          });
          setPendingSvgSelection({
            pageNumber: ctx.pageNumber,
            annotationIndex: null,
            tick: Date.now(),
          });
        }, groupHasEditable),
        item('Copy', 'copy', () => {
          if (typeof copyFamilySelection === 'function') {
            copyFamilySelection(ctx.pageNumber, familySelection, 'copy');
            return;
          }
          const copy = copyAll();
          if (!copy) return;
          setClipboardAnnotation({ ...copy, mode: 'copy' });
          clearCalloutClipboard();
        }),
        item('Paste', 'paste', doPasteAny, hasAnyClipboard),
        ...formatItems(familySelection),
        duplicateItem(familySelection),
        ...libraryItems(familySelection),
        ...applyPagesItems(familySelection),
        ...flipItems(familySelection),
        ...layerItems(familySelection),
        ...((familySelection.calloutIds || []).length || (familySelection.markerIds || []).length ? [] : subjectItems(familySelection.indices || [])),
        ...barItems(),
        // RULED 2026-09-28 owner: open editing + lock: multi-select Delete removes every member
        // that is not user-locked, with no confirmation (via the planner for the
        // History row).
        // (planner present + stable id); anything else stays on the page.
        item('Delete', 'delete', () => {
          // w53: the selection's Survey Markers are deleted with the marks
          // in the same save (one undo step, nothing deleted if the
          // cross-author confirm is cancelled); markers alone go through
          // their own delete.
          const markerIds = ctx.groupMarkerIds || [];
          const page = annotationsByPageRef.current?.[ctx.pageNumber];
          const deletable = page?.objects ? sortedDesc
            .map((idx) => ({ idx, obj: page.objects[idx] }))
            .filter(({ obj }) => canModifyObj(obj)) : [];
          // w56: the selection's callouts go too — the same gated delete as
          // pressing Delete with the mixed selection (SVGAnnotationLayer's
          // keyboard path). Cut / Copy / Duplicate / Lock already took them;
          // Delete used to leave them on the page. Only this page's callouts
          // (the same scope Cut / Copy / Duplicate use), and only ones that
          // still exist.
          const pageCalloutIds = new Set((page?.objects || [])
            .filter((o) => o?.data?.type === 'callout' && o?.data?.id != null)
            .map((o) => String(o.data.id)));
          const selectedCalloutIdList = familySelection.calloutIds
            .filter((id) => pageCalloutIds.has(String(id)));
          const deleteSelectedCallouts = () => {
            if (selectedCalloutIdList.length > 0 && typeof window.__onDeleteSelectedCallouts === 'function') {
              window.__onDeleteSelectedCallouts(selectedCalloutIdList);
            }
          };
          if (deletable.length === 0) {
            if (markerIds.length > 0 && typeof deleteSurveyMarkers === 'function') deleteSurveyMarkers(markerIds);
            deleteSelectedCallouts();
            return;
          }
          const runDelete = () => {
            const next = deepClone(page);
            for (const { idx } of deletable) {
              if (idx >= 0 && idx < next.objects.length) next.objects.splice(idx, 1);
            }
            handleSaveAnnotations(ctx.pageNumber, next, {
              source: 'object:modified',
              action: 'delete',
              checkpointPolicy: 'normal',
              ...(markerIds.length > 0 ? { surveyMarkerFamily: { deletes: markerIds } } : {}),
            });
            setPendingSvgSelection({
              pageNumber: ctx.pageNumber,
              annotationIndex: null,
              tick: Date.now(),
            });
          };
          const candidateIds = deletable
            .map(({ obj }) => obj?.id)
            .filter((id) => id != null);
          if (typeof requestBulkDelete === 'function' && candidateIds.length > 0) {
            // w56: arm the mixed marks+callouts batch first (as the keyboard
            // Delete does) so the planner folds this page's callouts into the
            // marks' save — one Undo brings both back; the callout delete
            // below then skips the ones already taken.
            if (selectedCalloutIdList.length > 0 && typeof beginBatchDelete === 'function') {
              beginBatchDelete(2, selectedCalloutIdList);
            }
            requestBulkDelete({
              candidateIds,
              snapshotObjects: deletable.map(({ obj }) => deepClone(obj)),
              pageNumber: ctx.pageNumber,
              runDelete,
            });
            deleteSelectedCallouts();
            return;
          }
          // Direct fallback: no planner (or an all-id-less set).
          runDelete();
          deleteSelectedCallouts();
        }, groupHasEditable),
        ...groupRows,
        ...lockMenuItems(groupMembers, familySelection),
        // Nightly 'align-marks' (Drawboard PDF Pro audit 2026-11-09): line the
        // picked marks up, or space them evenly. The page's layer moves them
        // (one Undo step); spacing needs three or more.
        ...(isFeatureOn('align-marks') ? (() => {
          // A picked group counts as one mark (Drawboard greys Align for it).
          const movable = groupMarksOn && pickedGroupState.oneGroup
            ? 1
            : groupMembers.filter((m) => !isUserLocked(m.obj)).length;
          const align = (mode, label) => item(label, `align${mode[0].toUpperCase()}${mode.slice(1)}`,
            () => requestArrangeSelection(ctx.pageNumber, 'align', mode), movable >= 2);
          const spread = (mode, label) => item(label, `distribute${mode[0].toUpperCase()}${mode.slice(1)}`,
            () => requestArrangeSelection(ctx.pageNumber, 'distribute', mode), movable >= 3);
          return [
            align('left', 'Align left'),
            align('center', 'Align centers'),
            align('right', 'Align right'),
            align('top', 'Align top'),
            align('middle', 'Align middles'),
            align('bottom', 'Align bottom'),
            spread('horizontal', 'Space evenly across'),
            spread('vertical', 'Space evenly down'),
          ];
        })() : []),
        sep(),
        item('Bring to front', 'bringToFront', () => {
          reorderAll('front');
        }),
        item('Bring forward', 'bringForward', () => {
          reorderAll('forward');
        }),
        item('Send backward', 'sendBackward', () => {
          reorderAll('backward');
        }),
        item('Send to back', 'sendToBack', () => {
          reorderAll('back');
        }),
        // Group / Ungroup: see groupRows above (Nightly 'group-marks').
      ];
    } else {
      // Empty canvas / page. Paste (marks) at the press point lives here,
      // shared with the annotation menu above (doPasteAny). Owner 2026-10-07:
      // with Pan or Select armed the page operations are here too (below).
      items = [
        item('Paste', 'paste', doPasteAny, hasAnyClipboard),
      ];
    }

    // The page menu: a bare page, whichever tool is on (KAL-1001: a drawing
    // tool gave a one-row Paste menu). On the phone only Pan and Select have
    // it: there a drawing tool's press is for drawing.
    const pageMenuReadOnly = Boolean(pageMenu?.readOnly);
    const pageMenuItems = (ctx.kind === 'page' || ctx.kind === 'counter')
      && pageMenu && (!mobileMode || PICK_ANY_TOOLS.includes(pageMenu.activeTool))
      && Number.isInteger(ctx.pageNumber) && ctx.pageNumber >= 1
      ? [
        // Marks on the clipboard still paste here first, at the press point.
        ...(hasAnyClipboard && !pageMenuReadOnly ? [
          { key: 'pasteMarks', label: 'Paste', icon: 'paste' },
        ] : []),
        ...buildCanvasPageItems({
          available: availableActions(pageMenu.handlers),
          canPasteInPlace: !pasteBlocked && Boolean(familyClipboard),
          canUnlockAll: Boolean(pageMenu.canUnlockAll?.(ctx.pageNumber)),
          hasMarks: pageMenu.hasMarks?.(ctx.pageNumber) !== false,
          readOnly: pageMenuReadOnly,
        }),
        // Read-only / viewer: no page operation (they all edit).
        ...(pageMenuReadOnly ? [] : [
        { key: 'sep-marks', separator: true },
        ...buildPageMenuItems({
          pageNumber: ctx.pageNumber,
          pageCount: pageMenu.pageCount,
          clipboardPage: pageMenu.clipboardPage,
          clipboardType: pageMenu.clipboardType,
          hasTransform: pageHasTransform(pageMenu.pageTransformations?.[ctx.pageNumber]),
          // Nightly 'page-menu-extras': Move page up / down here too.
          move: typeof pageMenu.handlers?.move === 'function'
            ? { canUp: ctx.pageNumber > 1, canDown: ctx.pageNumber < (pageMenu.pageCount || 0) }
            : null,
          available: availableActions(pageMenu.handlers),
          // KAL-793: nested below (submenus on the desktop, "More"-style
          // drill-downs on the phone), so the flat list here.
          compact: false,
        }),
        ]),
      ]
      : null;
    const pickPageMenuItem = (key) => {
      closeAnnotationContextMenu();
      if (key === 'pasteMarks') { doPasteAny(); return; }
      runPageMenuAction(key, ctx.pageNumber, pageMenu?.handlers);
    };
    // KAL-793: on the desktop the page menu is the mark menu's body (rows,
    // submenus, keys) with the rarer page operations folded into submenus.
    const withPick = (it) => (isPlainRow(it) ? it : {
      ...it,
      ...(it.submenu ? { submenu: it.submenu.map(withPick) } : { onClick: () => pickPageMenuItem(it.key) }),
    });
    const pageLayout = pageMenuItems && !mobileMode
      ? { quick: [], rows: nestPageMenuItems(pageMenuItems).map(withPick) }
      : null;
    // The phone opens a submenu in the same box, under a "< Page 3" row.
    const phonePageItems = pageMenuItems && mobileMode
      ? nestPageMenuItems(pageMenuItems).map((it) => (it.submenu
        ? { ...it, more: it.submenu, backLabel: `Page ${ctx.pageNumber}` }
        : it))
      : null;

    // UX: mobile context-menu chrome (Phase D parity). Panel width tracks the
    // demo per menu type: object menus (annotation / group / callout) = 176px,
    // paste/counter/text-markup = 154px (demo App.tsx:866/897 + styles.ts:861).
    const isMobileMenu = !!mobileMode;
    // Desktop layout, opened by a finger or a pen (an iPad, a touch laptop):
    // the same menu with 44px rows (states.css, data-touch-rows).
    const touchRows = !isMobileMenu && isTouchMenuInput(ctx.input);
    const mobileWidth = pageMenuItems ? 'max-content'
      : (ctx.kind === 'annotation' || ctx.kind === 'group' || ctx.kind === 'callout' || ctx.kind === 'surveyMarker') ? 176 : 154;
    // Chunk 7: a mark menu on the desktop layout (mouse or touch-opened) gets
    // the icon row + Arrange submenu; the short menus keep their plain list.
    // KAL-1018: the phone's mark menu too. It was a plain list of up to 18
    // words that covered the mark; its submenus open in the same box, as the
    // phone's page menu does.
    const markLayout = !pageMenuItems ? layoutContextMenuItems(items) : null;
    const phoneMarkRows = markLayout && isMobileMenu
      ? markLayout.rows.map((it) => ({
        ...it,
        icon: markRowIcon(it),
        ...(it.submenu ? { more: it.submenu, backLabel: it.label } : {}),
      }))
      : null;
    const pickMarkMenuItem = (key) => phoneMarkRows
      .flatMap((it) => (it.more ? it.more : [it]))
      .find((it) => it.key === key)?.onClick?.();
    const mobileTitle = (ctx.kind === 'annotation' || ctx.kind === 'group') ? 'Annotation'
      : ctx.kind === 'surveyMarker' ? 'Survey Marker'
      : ctx.kind === 'callout' ? 'Callout'
      : 'Page';

    // The page as the user sees it (the phone menu stays inside it).
    const pageRectOf = (pageNumber) => {
      if (pageNumber == null) return null;
      const pageEl = queryFrontTab(`[data-diag-svg-wrapper="${pageNumber}"]`)
        || queryFrontTab(`[data-pal-root="${pageNumber}"]`);
      const r = (pageEl?.closest('.survey-pdfjs-page-div') || pageEl)?.getBoundingClientRect();
      return r && r.width > 0 && r.height > 0 ? r : null;
    };
    const placePanel = (el) => {
      // UX: the menu opens at the pointer and flips to its other side only
      // when it does not fit in the window (KAL-1001: it used to flip at the
      // page's own edge, with room to spare beside it). The desktop window
      // ends at the right rail. A menu taller than the window scrolls inside.
      if (!el) return;
      el.style.maxHeight = isMobileMenu ? 'none' : '';
      const rect = el.getBoundingClientRect();
      const bounds = getPageViewportBounds(
        isMobileMenu ? pageRectOf(ctx.pageNumber) : null,
        window.innerWidth,
        window.innerHeight,
        isMobileMenu ? 0 : DESKTOP_RIGHT_RAIL_WIDTH,
      );
      const position = isMobileMenu
        ? clampFloatingMenuPosition({ x: ctx.x, y: ctx.y, width: rect.width, height: rect.height, bounds })
        : placeAnchoredMenu({ anchor: { left: ctx.x, top: ctx.y }, width: rect.width, height: rect.height, bounds });
      if (!isMobileMenu) {
        el.style.maxHeight = position.maxHeight == null ? '' : `${position.maxHeight}px`;
        el.style.overflowY = position.maxHeight == null ? '' : 'auto';
      }
      el.style.left = `${position.left}px`;
      el.style.top = `${position.top}px`;
      // Chunk 7: it slides in from the pointer's side - down when it
      // opens below the pointer, up when it flipped above it.
      el.dataset.side = position.top < ctx.y - 0.5 ? 'top' : 'bottom';
      let clearBounds = getPageViewportBounds(null, window.innerWidth, window.innerHeight);
      if (isMobileMenu) {
        // Polish round 6: on the phone the menu stays between the header
        // and the dock (it ran 25px under the dock on a 375x667), and
        // scrolls inside when it is taller than that band.
        const vv = window.visualViewport;
        let bandTop = 0;
        let bandBottom = vv ? Math.min(window.innerHeight, vv.offsetTop + vv.height) : window.innerHeight;
        const header = document.querySelector('[data-mobile-pdf-header]')?.getBoundingClientRect();
        if (header && header.height > 0) bandTop = Math.max(bandTop, header.bottom);
        const dock = document.querySelector('.mobile-pdf-dock')?.getBoundingClientRect();
        if (dock && dock.height > 0 && dock.top < bandBottom) bandBottom = dock.top;
        clearBounds = { ...clearBounds, top: bandTop, bottom: bandBottom };
        const fit = fitMenuInBand({ top: position.top, height: rect.height, band: { top: bandTop, bottom: bandBottom } });
        el.style.top = `${fit.top}px`;
        el.style.maxHeight = fit.maxHeight == null ? '' : `${fit.maxHeight}px`;
        el.style.overflowY = fit.maxHeight == null ? '' : 'auto';
      }
      clearMarkMenu(el, ctx, clearBounds);
    };

    // A row that opens its submenu in the same box keeps the box where it is,
    // under the finger. Only one too tall for that spot is placed again.
    const keepOrPlacePanel = () => {
      const el = document.querySelector('[data-annotation-context-menu="true"]');
      if (!el) return;
      const was = el.style.maxHeight;
      el.style.maxHeight = 'none';
      const dock = document.querySelector('.mobile-pdf-dock')?.getBoundingClientRect();
      const bottom = dock && dock.height > 0 ? dock.top : window.innerHeight;
      if (el.getBoundingClientRect().bottom <= bottom) return;
      el.style.maxHeight = was;
      placePanel(el);
    };

    const panel = (
      <div
        data-annotation-context-menu="true"
        data-keep-on-screen={!pageMenuItems && ctx.kind !== 'page' ? 'off' : undefined}
        ref={placePanel}
        role="menu"
        className="annotation-context-menu"
        aria-label={pageMenuItems ? `Page ${ctx.pageNumber} actions` : `${mobileTitle} actions`}
        data-page-menu={pageMenuItems ? ctx.pageNumber : undefined}
        data-touch-rows={touchRows ? 'true' : undefined}
        // Polish 3 (2026-10-04): both menus take the one popup corner and
        // shadow (--radius-md / --shadow-popover), and the phone rows are the
        // phone menu row (below). The fills and hover colours are unchanged:
        // the menu shades are an owner decision still pending.
        style={isMobileMenu ? {
          // UX: demo touch context-menu chrome (mobile-expo-go/src/styles.ts:861-871).
          // Fixed panel, per-type width, --surface-1 fill / --border edge,
          // 6px padding.
          position: 'fixed',
          left: ctx.x,
          top: ctx.y,
          background: 'var(--surface-1)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
          boxShadow: 'var(--shadow-popover)',
          zIndex: 10000,
          // A mark's menu is as wide as its row of five 44px icons.
          width: phoneMarkRows ? 240 : mobileWidth,
          // The page menu is as wide as its longest row, at least 188px
          // (the Pages tab's page menu).
          minWidth: pageMenuItems ? 188 : undefined,
          maxWidth: pageMenuItems ? 'calc(100vw - 32px)' : undefined,
          padding: 6,
          fontSize: 13,
          color: 'var(--text-1)',
          letterSpacing: 0,
          fontFamily: 'var(--font-ui)',
        } : {
          // Design.md menu spec: dark card, ink border, small radius,
          // deep soft shadow — matches the home page's portalled menus.
          position: 'fixed',
          left: ctx.x,
          top: ctx.y,
          background: 'var(--surface-2)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
          boxShadow: 'var(--shadow-popover)',
          // The desktop offline notice must not intercept page menu rows.
          zIndex: pageMenuItems || ctx.kind === 'page' ? 100001 : 10000,
          minWidth: 160,
          padding: 4,
          // Design review 2026-10-27: the action menu row (tokens.css --menu-*).
          font: 'var(--menu-font)',
          color: 'var(--text-2)',
          letterSpacing: 0,
        }}
      >
        {/* UX: mobile menus lead with a muted title row + divider, matching the
            demo FloatingContextMenu (styles.ts:872-889). Desktop stays title-less. */}
        {isMobileMenu && !pageMenuItems && !phoneMarkRows && (
          <>
            <div style={{ color: 'var(--text-3)', font: 'var(--sheet-section)', padding: '4px 6px' }}>{mobileTitle}</div>
            <div role="separator" style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
          </>
        )}
        {pageLayout && (
          <MarkMenuBody key={`page:${ctx.pageNumber}:${ctx.x}:${ctx.y}`} layout={pageLayout} touchRows={touchRows} keyHints={false} />
        )}
        {pageMenuItems && !pageLayout && (
          // The Pages tab's own rows (sidebar/PageActionsMenu.jsx); hover is
          // this menu's (it sits on --surface-2 / --surface-1).
          <PageMenuList
            items={phonePageItems || pageMenuItems}
            mobile={isMobileMenu}
            onPick={pickPageMenuItem}
            // A drill-down swaps the rows in the same spot.
            onLayout={keepOrPlacePanel}
            hoverBg={isMobileMenu ? 'var(--surface-2)' : 'var(--hover)'}
            dangerHoverBg={isMobileMenu ? 'var(--surface-2)' : 'var(--hover)'}
          />
        )}
        {phoneMarkRows && (
          <PhoneMarkMenu
            key={`${ctx.kind}:${ctx.pageNumber}:${ctx.x}:${ctx.y}`}
            quick={markLayout.quick}
            rows={phoneMarkRows}
            onPick={pickMarkMenuItem}
            onLayout={keepOrPlacePanel}
          />
        )}
        {markLayout && !isMobileMenu && (
          <MarkMenuBody
            key={`${ctx.kind}:${ctx.pageNumber}:${ctx.x}:${ctx.y}`}
            layout={markLayout}
            menuTarget={ctx}
            touchRows={touchRows}
          />
        )}
        {!pageMenuItems && !markLayout && items.map((it) => (
          it.separator
            ? <div key={it.key} role="separator" style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
            : (
              <div
                key={it.key}
                role="menuitem"
                aria-disabled={it.disabled ? 'true' : undefined}
                onClick={it.disabled ? undefined : it.onClick}
                {...keyboardControlProps(null, { role: 'menuitem', disabled: it.disabled })}
                // UX: disabled items (e.g. Paste when the clipboard is
                // empty) render in muted gray with a default cursor and no
                // hover surveyMarker — the user can see the option exists but
                // that it's not currently actionable. Matches standard
                // desktop-app menu behavior. Danger items (Delete) use
                // --danger-text on both.
                // Polish 3: the phone row is the phone menu row every other
                // phone menu uses (--sheet-menu-item-h, 15px regular, as the
                // More menu and the page menu); it was 34px at 13px/800.
                style={isMobileMenu ? {
                  minHeight: 'var(--sheet-menu-item-h)',
                  display: 'flex',
                  alignItems: 'center',
                  padding: '0 8px',
                  borderRadius: 'var(--radius-xs)',
                  cursor: 'pointer',
                  userSelect: 'none',
                  font: '400 15px/20px var(--font-ui)',
                  color: it.key === 'delete' ? 'var(--danger-text)' : 'var(--text-1)', // off: states.css section 6
                } : {
                  display: 'flex',
                  alignItems: 'center',
                  minHeight: 'var(--menu-item-h)',
                  padding: '0 var(--menu-item-pad-x)',
                  borderRadius: 'var(--radius-xs)',
                  cursor: 'pointer',
                  userSelect: 'none',
                  color: it.key === 'delete' ? 'var(--danger-text)' : 'var(--text-1)', // off: states.css section 6
                }}
                onMouseEnter={(e) => { if (!it.disabled) e.currentTarget.style.background = isMobileMenu ? 'var(--surface-2)' : 'var(--surface-3)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              >
                {it.label}
              </div>
            )
        ))}
      </div>
    );

    // UX: on mobile, back the menu with the demo's near-invisible dismiss
    // layer (rgba(0,0,0,0.01) — NEVER dims the page; styles.ts:856-860). A tap
    // anywhere off the menu closes it. Desktop keeps its window-level
    // mousedown/Escape dismiss (no scrim) untouched.
    if (isMobileMenu) {
      return (
        <>
          <div
            onPointerDown={closeAnnotationContextMenu}
            style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.01)' }}
          />
          {inPresence(panel)}
        </>
      );
    }
    return inPresence(panel);
  })(), document.body);
}
