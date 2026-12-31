/* Survey Hub — Templates tab.
   Faithful port of the Claude Design prototype (survey-hub/templates-new.jsx,
   Templates_Editor — the T1 editor) folded onto the warm-dark theme.

   Three-panel layout:
     LEFT   — list of every template, each with its entity color swatches
              and an entity count; select-mode for bulk actions.
     MIDDLE — the open template: an editable title, a draggable row of module
              tabs, and the open module's categories, each expandable to its
              checklist items.
     RIGHT  — the open template's entities (name + color swatch) with a
              full fill/border colour picker.

   The prototype scoped an editorial "paper-and-ink" palette via an inline
   `.ed-scope` stylesheet injected into <head> at runtime. Survey Hub v2.html
   then overrode it to warm-dark. Here those overrides are folded straight
   into TemplatesEditor.css, so the end result is warm-dark on its own.

   Real data shape (defensive reads — older templates store modules under
   `spaces` or inside a `config` blob, and entities inside `config`):
     template -> modules -> categories -> checklist items
     template.entities  (the right-panel "Entities")

   Interaction model
   -----------------
   The prototype's `RICH` was a frozen module-level constant — most of its
   buttons were visual only. This port keeps a *mutable* local copy of the
   normalised data (`rich` state) seeded from the `templates` prop, so every
   interactive control actually mutates state: New Module / New Category /
   New Entity, the Select/edit bulk actions (Duplicate / Delete), inline
   rename of templates, modules, categories, entities and checklist items,
   drag-reorder of templates, module tabs, categories, and entities, the per-entity colour picker, and the per-row
   "more" menus. None of this is persisted to a backend in this pass — exactly
   as the prototype intended. "New Template" still calls the onCreateTemplate
   prop (template creation is owned by the host).

   The two per-row "more" menus (template rows, entity rows) are rendered into
   a document.body portal at fixed coordinates measured from the trigger, so
   the parent panels' `overflow: hidden` can never clip them or spawn
   scrollbars.
*/
import { isElectronApp } from '../utils/layoutMode.js';
import ClearSearch from '../components/ClearSearch.jsx';
import { listExportKits, subscribeExportKits, getExportKit, DEFAULT_EXPORT_KIT_ID } from '../services/exportFormats/registry.js';
import { DEFAULT_REPORT_KIT_ID, listReportKits } from '../services/reportKits/index.js';
import { DEFAULT_ANSWER_SET, ITEM_ANSWER_KEYS, answerPresetIdOf, answerSetPresets, itemAnswerFields, starterAnswerSets } from '../services/answerSets.js';
import { isFeatureOn } from '../featureFlags.js';
import AnswerSetEditor, { ITEM_KINDS_WITH_SETTINGS, ItemKindPicker, ShowIfPicker } from './AnswerSetEditor.jsx';
import { copyLines, showIfOf } from '../services/conditionalLines.js';
import { BUILT_IN_KIT_IDS, checklistItemKind, manyOptionsOf } from '../../supabase/functions/_shared/kitShape.js';
import { customLayoutAskUrl } from '../services/supportContact.js';
import { Suspense, useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import { lateDialog } from '../utils/lateWindow.js';
import { hoverOnly, useTooltip, withOwnHandlers } from '../components/Tooltip';
import { createPortal, flushSync } from 'react-dom';
import { showToast } from '../utils/toast.js';
import { reloadTemplatesAfterPendingSave, TEMPLATES_PRO_NOTE, templateSaveErrorText } from './templatePersistence.js';
import { clearTemplatesDraft, readTemplatesDraft, writeTemplatesDraft } from './templatesDraft.js';
import { seePlansAction, useTemplatesNeedPro, useTemplatesPlanLocked } from './useTemplatesNeedPro.js';
import { useSampleDrawing } from './useSampleDrawing.js';
import { startProCheckout } from '../hooks/useProLock.js';
import { PRO_LOCK_FLAG, proLockPrompt } from '../utils/proLock.js';
import useMobileEdgeSwipeBack from './useMobileEdgeSwipeBack';
import { usePhoneBackLayer } from '../utils/backNavigation.js';
import useModalFocusTrap from './useModalFocusTrap';
import { useVisibleProjectSelection as useVisibleSelection } from './useVisibleProjectSelection.js';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { HubShell, Icon, Search, EmptyState } from './HubShell';
import { transferTemplateItems } from './templateItemTransfer';
import SectionIconButton, { SectionIconActions, SelectModeButtons } from '../components/SectionIconButton.jsx';
import SwipeActionsRow, { buildSwipeActions } from '../components/SwipeActionsRow.jsx';
import Expander from '../components/Expander.jsx';
import {
  resolveTemplatesReload,
  createStableIdMint,
  createOccurrenceKeyer,
  seedColorMaps,
  resolveTitleCommit,
  fingerprintTemplates,
  workingCopyDiffers,
  loadedBases,
  withEditorFieldsOf,
} from './templatesEditorReload';
import CompactColorPicker from '../components/CompactColorPicker';
import DragRearrangeHandle from '../reorder/DragRearrangeHandle';
import { SortableRearrangeList, SortableRearrangeRow } from '../reorder/SortableRearrangeList';
import { useListGlide } from '../utils/listGlide.js';
import BusyLabel from '../components/BusyLabel';
import { dragGlide } from '../reorder/dragMotion.js';
import useDropSettle from '../reorder/useDropSettle.js';
import { TAB_LIFT_MS, useHeldTab } from '../tabs/heldTab.js';
import { swallowRestOfPress } from '../components/dismissRules.js';
import {
  archiveChecklistItem,
  isActiveChecklistItem,
  isArchivedChecklistItem,
  archivedItemLabel,
} from '../services/checklistOrphanCleanup';
/* The defensive readers for a persisted template's structure. Shared with the
   Archive screen's template preview so the two cannot drift. */
import {
  modulesOf,
  entitiesOf,
  categoriesOf,
  checklistOf,
  itemText,
  toHex6,
} from '../services/templateConfigShape';
import { moveItemById } from '../reorder/flatReorderUtils.js';
import { CALM_STRIP_AUTO_SCROLL } from '../reorder/dragAutoScroll.js';
import { restrictToHorizontalAxis } from '../reorder/axisLock.js';
import useTabOverflow from '../reorder/useTabOverflow.js';
import { copyNameFor, countPickedBefore, pickByIds, removeByIds, duplicateAfterByIds, namesTaken } from './selectionById.js';
import { countLabel } from './countLabel.js';
import { flagRequiredInput, isBlank } from '../components/requiredInput';
import AnswerSetPicker, { AnswerChips } from './AnswerSetPicker.jsx';
import { TEMPLATE_EDITOR_REQUEST_EVENT, takeTemplateEditorRequest } from './templateEditorRequest';
import './TemplatesEditor.css';
import DismissBarrier from '../components/DismissBarrier';
import MenuRows from '../components/MenuRows.jsx';
import ValueSelect from '../components/ValueSelect.jsx';
import { OWN_KIT_PREFIX, ownKitCopyFor, templateOwnKitOf } from '../services/exportFormats/ownKitCopy.js';
import { checkboxProps } from '../utils/keyActivate';
import SharedTemplateBadge from '../components/SharedTemplateBadge.jsx';
import { isSmartFillBetaEnabled } from '../survey/smartFillFlag.js';
import { templateEmptyState } from './templateEmptyText.js';
import { autoCompleteOn, findCompleteEntity } from '../utils/surveyAutoEntity.js';
import { keyboardControlProps } from '../utils/keyboardActivation.js';
import CategoryTypesRow from './CategoryTypesRow.jsx';
import { categoryTypesOf, normalizeEntryName } from '../library/libraryModel.js';
import useMenuExit from '../hooks/useMenuExit.js';
import Spinner from '../components/Spinner.jsx';
import { failureWords } from '../utils/failureWords.js';

// Nightly 'own-excel-layouts': the dialog and its store load when first opened.
const OwnExcelLayoutDialog = lateDialog(() => Promise.all([
  import('./OwnExcelLayoutDialog.jsx'),
  import('../services/exportFormats/ownKitStore.js'),
]).then(([dialog, { ownKitStore }]) => ({
  default: function OwnLayoutDialogWithStore(props) { return <dialog.default store={ownKitStore} {...props} />; },
})), 'your own Excel layout').Component;

// The "make your own" choice in the checklist-answers picker.
const OWN_ANSWERS = '__own__';
const OWN_LAYOUT = '__own_layout__';
const CUSTOM_LAYOUT_ASK = '__custom_layout_ask__';
// The trade layouts that ship in the app (Fire alarm, CCTV, ...). Owner
// 2026-11-12: the menu offers Standard plus a custom build by our team; a
// template already on one of these keeps it and still sees it listed.
const RETIRED_TRADE_KIT_IDS = new Set(BUILT_IN_KIT_IDS.filter((id) => id !== DEFAULT_EXPORT_KIT_ID));
const openCustomLayoutAsk = (templateName) => { window.open(customLayoutAskUrl(templateName), '_blank'); };

/* Desktop/web already use this quiet chevron for category disclosure. Keep
   one shared glyph so mobile cannot drift to a different arrow treatment.

   UX: it is the app's own chevron now, not a local tracing of it. This drew the
   chevron-right shape by hand on an 18-unit grid at stroke 2, which resolves to
   2.67 on the house 24 grid — nearly twice the 1.5 every other chevron in the
   hub paints, so the category carets read bolder than the archive tree's carets
   two screens over. Reference behaviour matched: ArchiveScreen's disclosure
   chevron, the same <Icon> rotated by its button rather than a swapped
   down/right pair. The box stays 18px and the rotation stays on the button, so
   nothing about the control moves. Weight fixed 2026-09-16 (r5-icons). */
const CategoryDisclosureGlyph = () => (
  <Icon name="chevronRight" size={18} style={{ display: 'block', flex: 'none' }} />
);

/* Owner 2026-10-01 ("the name's hit box is too long"): a name field is as
   wide as its text. The wrapper's hidden twin (hub.css .hub-autowidth::after,
   fed by data-value) sets the width, so this works in every engine without
   `field-sizing`. Uncontrolled inputs push each keystroke into data-value. */
const syncAutoWidth = (event) => {
  const wrap = event?.currentTarget?.parentElement;
  if (wrap?.classList?.contains('hub-autowidth')) wrap.dataset.value = event.currentTarget.value;
};
/* Focus the copy of a field the user can SEE (the desktop and phone trees are
   both mounted; one is hidden by CSS) and select its text - the "Rename" menu
   items land here. It runs synchronously inside the menu tap, which is what
   lets iOS raise the keyboard. */
const focusVisibleField = (selector) => {
  if (typeof document === 'undefined') return false;
  const el = [...document.querySelectorAll(selector)].find((node) => node.getClientRects().length > 0);
  if (!el) return false;
  el.focus();
  el.select?.();
  return true;
};

/* The phone tree is the one on screen (hub.css swaps the layouts on the
   phone-layout media query, utils/layoutMode.js). */
const mobileLayoutActive = () => typeof document !== 'undefined'
  && [...document.querySelectorAll('.templates-mobile-layout')].some((node) => node.getClientRects().length > 0);

const CATEGORY_COLLAPSE_TRANSITION = 'grid-template-rows 0.18s ease, opacity 0.16s ease';
const TEMPLATE_ORDER_STORAGE_KEY = 'surveyHub.templateOrder';
const animateCategoryLayoutChanges = undefined;

const templateMatchesSearch = (template, query) => {
  if (!query) return true;
  const haystack = [
    template.name,
    ...(template.modules || []).flatMap((mod) => [
      mod.name,
      ...(mod.categories || []).flatMap((cat) => [
        cat.name,
        ...(cat.items || []).map((item) => item.text || item.lastKnownLabel),
      ]),
    ]),
    ...(template.roster || []).map((entity) => entity.role),
  ];
  return haystack.some((value) => String(value || '').toLowerCase().includes(query));
};

const getModuleTabClampBounds = (activeId) => {
  if (typeof document === 'undefined') return null;
  // The desktop editor stays mounted (hidden) on phones, so the same tab id
  // exists twice. Use the copy that is actually on screen: the hidden one
  // measures 0 wide, which left the drag with no limit on phones.
  const activeNode = Array.from(document.querySelectorAll('[data-module-tab-id]'))
    .find((node) => node.getAttribute('data-module-tab-id') === String(activeId ?? '')
      && node.getBoundingClientRect().width > 0);
  const listNode = activeNode?.closest?.('[data-module-tab-list]');
  if (!activeNode || !listNode) return null;

  const listRect = listNode.getBoundingClientRect();
  const activeRect = activeNode.getBoundingClientRect();
  const tabRects = Array.from(listNode.querySelectorAll('[data-module-tab-id]'))
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        id: node.getAttribute('data-module-tab-id'),
        left: rect.left - listRect.left,
        width: rect.width,
      };
    })
    .filter((rect) => rect.width > 0);

  if (!tabRects.length) return null;

  const activeLeft = activeRect.left - listRect.left;
  const firstSlotLeft = Math.min(...tabRects.map((rect) => rect.left));
  const lastSlotLeft = Math.max(...tabRects.map((rect) => rect.left));

  return {
    minX: firstSlotLeft - activeLeft,
    maxX: lastSlotLeft - activeLeft,
  };
};

/* Accent ribbon — templates may not store an accent colour.
   Survey calm gold (2026-10-01): no user colour equals the app's accent gold
   (#d8a84e) any more - a gold marker or entity read as app chrome. Its slot is
   a distinct orange, #f0883e. */
const ACCENTS = ['#e07a5e', '#7ab7e6', '#c293e6', '#a6e07a', '#f0883e', '#9aa3b2'];

/* Entity colours cycled through when a brand-new entity is created. Real hex
   only: the last slot was 'var(--text-3)', which hexToRgba, the page's marker
   fill and the Excel export cannot read (it became rgba(NaN...)). */
const ENTITY_COLORS = [
  '#e07a5e', '#7ab7e6', '#c293e6', '#a6e07a', '#f0883e', '#ec8a9a',
  '#5fc7b0', '#959eae',
];

/* Monotonic id generator — every new module/category/item/entity gets a
   stable unique React key so renames and reorders don't churn the tree. */
let _uid = 0;
/* The Move / Copy card names what it carries: "Camera" for one Category,
   "3 Categories" for a pick, never "1 item". */
const MOVE_KIND_WORDS = { category: ['Category', 'Categories'], entity: ['Entity', 'Entities'], module: ['Module', 'Modules'] };
const moveModalHeading = ({ count = 0, kind, name }) => {
  if (count === 1 && String(name || '').trim()) return String(name).trim();
  const [one, many] = MOVE_KIND_WORDS[kind] || ['item', 'items'];
  return `${count} ${count === 1 ? one : many}`;
};
const newId = (prefix) => `${prefix}_${Date.now().toString(36)}_${(_uid++).toString(36)}`;

/* Normalise the `templates` prop into the editor's mutable working shape.
   BL-23: `mint(key, prefix)` supplies ids for legacy rows that lack one. The
   component passes a session-stable cached mint so id-less rows keep the same
   id across rebuilds (their keyed inputs would otherwise remount on every
   background refresh and wipe uncommitted typing). Keys are semantic
   (name + occurrence within scope) so a remote insertion above doesn't shift
   surviving rows' ids; identically-named id-less siblings remain the accepted
   occurrence-shift corner pinned in tests. */
const buildRich = (templates, mint = (_key, prefix) => newId(prefix)) => templates.map((t, i) => {
  const keyer = createOccurrenceKeyer();
  const tplScope = t?.id ?? `t${i}`;
  const mods = modulesOf(t).map((m, mi) => {
    const modKey = keyer(tplScope, `m:${m?.name || `Module ${mi + 1}`}`);
    return {
    id: m?.id ?? mint(modKey, 'm'),
    name: m?.name || `Module ${mi + 1}`,
    categories: categoriesOf(m).map((c, ci) => {
      const catKey = keyer(modKey, `c:${c?.name || `Category ${ci + 1}`}`);
      return {
      id: c?.id ?? mint(catKey, 'c'),
      name: c?.name || `Category ${ci + 1}`,
      // Kal Voe suite library link (KAL-585): carried through untouched.
      ...(typeof c?.libraryEntryId === 'string' && c.libraryEntryId ? { libraryEntryId: c.libraryEntryId } : {}),
      // Category Types (KAL-618): carried whole, flag on or off.
      ...(categoryTypesOf(c).length ? { types: categoryTypesOf(c) } : {}),
      items: checklistOf(c).map((it) => {
        /* Preserve stable item ids when the persisted row already has one —
           archived items rely on the same id the marker's checklist_responses
           key was written against. Only mint a new id for legacy rows that
           never had one. Also carry archive metadata through round-trip so
           "saved-then-reopened" archives keep their flag + label. */
        const text = itemText(it);
        const base = {
          id: (it && typeof it.id === 'string' && it.id) ? it.id : mint(keyer(catKey, `i:${text}`), 'i'),
          text,
        };
        if (it && typeof it === 'object') {
          // Typed answer kinds (nightly 'custom-answers'); pick-one stays bare.
          Object.assign(base, itemAnswerFields(it));
          if (showIfOf(it)) base.showIf = showIfOf(it);
          if (it.archived === true) base.archived = true;
          if (typeof it.archivedAt === 'string') base.archivedAt = it.archivedAt;
          if (typeof it.lastKnownLabel === 'string') {
            base.lastKnownLabel = it.lastKnownLabel;
          } else if (it.archived === true && text) {
            base.lastKnownLabel = text;
          }
        }
        return base;
      }),
    };
    }),
  };
  });
  const roster = entitiesOf(t).map((e, ei) => ({
    id: e?.id ?? mint(keyer(tplScope, `e:${e?.name || e?.role || `Entity ${ei + 1}`}`), 'e'),
    role: e?.name || e?.role || `Entity ${ei + 1}`,
    color: toHex6(e?.color),
    /* Optional colour refinements persisted alongside the entity. Older
       templates won't have them — fall back to sensible defaults. */
    opacity: typeof e?.opacity === 'number' ? e.opacity : 0.35,
    borderColor: typeof e?.borderColor === 'string' ? e.borderColor : null,
    borderOpacity: typeof e?.borderOpacity === 'number' ? e.borderOpacity : null,
    matchFill: !!e?.matchFill,
  }));
  return {
    id: t?.id ?? `t${i}`,
    name: t?.name || 'Untitled Template',
    accent: t?.accent || ACCENTS[i % ACCENTS.length],
    modules: mods,
    roster,
    // A template someone shared with me: its owner's face shows on the row.
    ...(t?.sharedFrom ? { sharedFrom: t.sharedFrom } : {}),
    ...(t?.exportKitId ? { exportKitId: t.exportKitId } : {}),
    ...(templateOwnKitOf(t) ? { ownExportKit: t.ownExportKit } : {}),
    ...(t?.reportKitId ? { reportKitId: t.reportKitId } : {}),
    ...(t?.answerSet ? { answerSet: t.answerSet } : {}),
    // "Auto-mark as Complete" switch; unset means on.
    ...(t?.autoComplete === false ? { autoComplete: false } : {}),
    // Smart fill tag shapes taught on drawings (beta); the editor only removes them.
    ...(Array.isArray(t?.smartFillShapes) && t.smartFillShapes.length ? { smartFillShapes: t.smartFillShapes } : {}),
  };
});

/* Owner 2026-10-27: "auto-mark as complete is a toggle". On (the default),
   a marker turns Complete by itself once every checklist line is done; off,
   Complete is only set by hand. Neither way takes Complete away.
   Owner 2026-11-09: the switch sits on the title's line so the sentence under
   it has the full width, and the words say what happens; a template without
   a Complete entity gets a button that adds one. */
function AutoCompleteSwitch({ template, onToggle, onAddComplete, phone = false }) {
  const on = autoCompleteOn(template);
  const complete = findCompleteEntity(template.roster);
  const name = complete?.role || 'Complete';
  const id = `template-auto-complete-${phone ? 'phone' : 'desk'}-${template.id}`;
  return (
    <div
      className={`template-auto-complete${phone ? ' template-auto-complete--phone' : ''}`}
      data-auto-complete={on ? 'on' : 'off'}
      data-auto-complete-ready={complete ? 'true' : 'false'}
    >
      <div className="template-auto-complete__row">
        <div className="template-auto-complete__title" id={id}>Auto-mark as Complete</div>
        <button
          type="button"
          className="template-auto-complete__switch"
          role="switch"
          aria-checked={on}
          aria-labelledby={id}
          onClick={onToggle}
        >
          <span className="template-auto-complete__track" aria-hidden="true" />
        </button>
      </div>
      <p className="template-auto-complete__hint">
        {!complete ? (
          <>
            Works once this template has a Complete entity
            {onAddComplete ? (
              <>
                {': '}
                <button type="button" className="template-auto-complete__add" onClick={onAddComplete}>Add it</button>
              </>
            ) : '.'}
          </>
        ) : on
          ? `Items turn ${name} once every line is answered and none is an issue.`
          : `Items turn ${name} only when set by hand.`}
      </p>
    </div>
  );
}

/* Smart fill (beta, owner 2026-10-22): the tag shapes this template has
   learned. Each is taught on a drawing ("Teach a tag shape"); here they can
   only be seen and removed. */
function SmartFillShapeChips({ shapes, onRemove, tip, hoverOnly, phone = false }) {
  if (!shapes.length) return null;
  return (
    <div data-smart-fill-shapes="true" className={phone ? 'templates-mobile-option' : undefined} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: phone ? 'flex-start' : 'flex-end', alignItems: 'center', gap: phone ? 8 : 4, marginTop: phone ? 0 : 4, paddingBlock: phone ? 6 : 0 }}>
      <span style={{ fontSize: phone ? 14 : 11, color: 'var(--text-2)' }}>Smart fill shapes</span>
      {shapes.map((shape) => {
        const w = 18;
        const h = Math.max(6, Math.min(24, (w * shape.height) / Math.max(0.01, shape.width)));
        const d = shape.ring.map(([u, v], i) => `${i ? 'L' : 'M'}${(u * w).toFixed(1)} ${(v * h).toFixed(1)}`).join(' ') + 'Z';
        return (
          <button
            key={shape.id}
            type="button"
            className="btn btn-ghost"
            aria-label={`Remove ${shape.name || 'tag shape'}`}
            onClick={() => onRemove(shape.id)}
            {...hoverOnly(tip(`${shape.name || 'Tag shape'} (${Math.round(shape.width)} x ${Math.round(shape.height)} pt). Click to remove.`))}
            // Phone: 44px tap targets, like the other per-template rows.
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 2, padding: phone ? '0 8px' : '1px 4px', border: '1px solid var(--rule)', borderRadius: 4, minHeight: phone ? 44 : 0, minWidth: phone ? 44 : undefined }}
          >
            <svg width={w} height={h} viewBox={`-1 -1 ${w + 2} ${h + 2}`} aria-hidden="true">
              <path d={d} fill="rgba(74, 144, 226, 0.25)" stroke="#4A90E2" strokeWidth="1" />
            </svg>
            <span aria-hidden="true" style={{ fontSize: 11, color: 'var(--text-2)' }}>×</span>
          </button>
        );
      })}
    </div>
  );
}

const templateOrderKeyForUser = (user) => `${TEMPLATE_ORDER_STORAGE_KEY}:${user?.id || user?.email || 'local'}`;

const loadTemplateOrderPreference = (user) => {
  if (typeof localStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(templateOrderKeyForUser(user)) || '[]');
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
  } catch {
    return [];
  }
};

const saveTemplateOrderPreference = (user, ids) => {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(templateOrderKeyForUser(user), JSON.stringify(ids.filter(Boolean)));
  } catch {
    /* Preference persistence is non-critical. */
  }
};

const applyTemplateOrderPreference = (templates, user) => {
  const order = loadTemplateOrderPreference(user);
  if (!order.length) return templates;

  const rank = new Map(order.map((id, index) => [id, index]));
  return [...templates].sort((a, b) => {
    const ai = rank.has(a?.id) ? rank.get(a.id) : Number.MAX_SAFE_INTEGER;
    const bi = rank.has(b?.id) ? rank.get(b.id) : Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
    return 0;
  });
};

/* Where the saved list will show templates just made here: newest first, or, once
   the user has dragged the list into an order of their own, where that order has
   them. Placing them there at once means the save never moves them. */
const placeNewTemplates = (templates, newIds, user) => {
  if (loadTemplateOrderPreference(user).length) {
    saveTemplateOrderPreference(user, templates.map((template) => template.id));
    return templates;
  }
  return [
    ...templates.filter((template) => newIds.has(template.id)),
    ...templates.filter((template) => !newIds.has(template.id)),
  ];
};

function SortableModuleTab({
  mod,
  index,
  isOn,
  catCount,
  showCount = true,
  isRenaming,
  onOpen,
  onStartRename,
  onRename,
  onCancelRename,
  onOpenMenu,
}) {
  const tip = useTooltip();
  /* How the last press on the label arrived. A touch screen has no
     double-click, so on touch a tap on the tab that is ALREADY open opens its
     menu (Rename / Delete) instead (owner 2026-10-01: module tabs could not be
     renamed on a phone at all). */
  const pointerTypeRef = useRef('mouse');
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    isSorting,
  } = useSortable({
    id: mod.id,
    disabled: isRenaming,
    transition: dragGlide(),
  });

  const activeInk = isOn ? 'var(--ink)' : 'var(--ink-muted)';
  const tabTransition = [
    isDragging ? null : transition,
    'background 0.15s ease',
    'box-shadow 0.15s ease',
    'opacity 0.15s ease',
  ].filter(Boolean).join(', ');

  return (
    <div
      ref={setNodeRef}
      {...(!isRenaming ? attributes : {})}
      {...(!isRenaming ? listeners : {})}
      data-module-tab-id={mod.id}
      // Owner 2026-10-01: the held tab takes the app's one picked-up look
      // (states.css [data-drag-lifted]) - one solid surface, soft shadow, no
      // gold, no scale, no inner block behind its label or count.
      data-drag-lifted={isDragging ? '' : undefined}
      style={{
        transform: CSS.Translate.toString(transform),
        transition: tabTransition || undefined,
        display: 'flex',
        alignItems: 'center',
        marginBottom: -1,
        borderBottom: isOn ? '2px solid var(--ink)' : '2px solid transparent',
        borderRadius: '5px 5px 0 0',
        background: isOn ? 'var(--hover)' : 'transparent',
        cursor: isRenaming ? 'text' : (isDragging ? 'grabbing' : 'grab'),
        /* Owner 2026-10-01 ("module tab titles not centred"): every tab hugs
           its own label - 12px each side, the count 6px after it - so the
           label is centred in its tab by construction. The tabs used to
           stretch to 140px with the name pushed left and the count right. */
        flex: '0 0 auto',
        gap: 6,
        padding: '0 12px',
        height: 32,
        boxSizing: 'border-box',
        justifyContent: 'center',
        minWidth: 0,
        maxWidth: 220,
        overflow: 'hidden',
        position: 'relative',
        zIndex: isDragging ? 4 : (isOn ? 1 : 0),
        touchAction: 'none',
        userSelect: isDragging || isSorting ? 'none' : undefined,
      }}
    >
      {isRenaming ? (
        <span className="hub-autowidth module-tab-name" data-value={mod.name} style={{ fontSize: 12, fontWeight: 500 }}>
          <input
            size={1}
            className="inline-edit hub-rename"
            defaultValue={mod.name}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onInput={syncAutoWidth}
            onBlur={(e) => onRename(mod.id, e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              else if (e.key === 'Escape') onCancelRename();
            }}
            /* The dotted rename line is .hub-rename (hub.css), shared with
               every other rename field. */
            style={{
              padding: '3px 0',
              color: activeInk,
            }}
          />
        </span>
      ) : (
        <button
          type="button"
          // The open module is said in words too, not by its colour alone.
          aria-current={isOn ? 'true' : undefined}
          // KAL-65: the shared chip, joined with the tab's own pointerdown so
          // the touch/mouse sniff below keeps working.
          {...withOwnHandlers(tip(`${mod.name} · drag to reorder · double-click to rename`), {
            onPointerDown: (e) => { pointerTypeRef.current = e.pointerType || 'mouse'; },
          })}
          onClick={(e) => {
            if (isOn && pointerTypeRef.current === 'touch' && onOpenMenu) {
              onOpenMenu(mod.id, (e.currentTarget.closest('[data-module-tab-id]') || e.currentTarget).getBoundingClientRect());
              return;
            }
            onOpen(index);
          }}
          onDoubleClick={() => onStartRename(mod.id)}
          onContextMenu={onOpenMenu ? (e) => {
            e.preventDefault();
            onOpenMenu(mod.id, (e.currentTarget.closest('[data-module-tab-id]') || e.currentTarget).getBoundingClientRect());
          } : undefined}
          style={{
            background: 'transparent',
            border: 0,
            padding: 0,
            fontFamily: 'inherit',
            color: activeInk,
            fontSize: 12,
            fontWeight: 500,
            cursor: isDragging ? 'grabbing' : 'grab',
            flex: '0 1 auto',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            textAlign: 'center',
          }}
        >
          {mod.name}
        </button>
      )}
      {showCount ? (
        <span className="module-tab-count" style={{ fontSize: 11, color: 'var(--text-3)', fontVariantNumeric: 'tabular-nums', flex: 'none' }}>
          {catCount}
        </span>
      ) : null}
    </div>
  );
}

function SortableModuleTabs({
  modules,
  openMod,
  modRename,
  onOpenModule,
  onStartRename,
  onRenameModule,
  onCancelRename,
  onReorderModules,
  onOpenMenu,
  showCounts = true,
  // Desktop (owner 2026-10-26): the tabs that fit, then a "+N" menu with the
  // rest. The phone row keeps scrolling sideways.
  fit = false,
  children,
}) {
  const [activeId, setActiveId] = useState(null);
  const dragClampBoundsRef = useRef(null);
  const rowRef = useRef(null);
  const measureRef = useRef(null);
  const [moreMenu, setMoreMenu] = useState(null);
  const ids = modules.map((mod) => mod.id);
  const openId = modules[openMod]?.id ?? null;
  const { visible, hidden } = useTabOverflow({
    ids,
    activeId: openId,
    rowRef,
    measureRef,
    enabled: fit,
    contentKey: `${showCounts}:${modules.map((mod) => `${mod.name}:${(mod.categories || []).length}`).join('|')}`,
  });
  const indexOf = new Map(modules.map((mod, mi) => [mod.id, mi]));
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: TAB_LIFT_MS, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const modifiers = useMemo(() => [
    restrictToHorizontalAxis,
    ({ transform }) => {
      const bounds = dragClampBoundsRef.current;
      if (!bounds) return transform;
      return {
        ...transform,
        x: Math.min(Math.max(transform.x, bounds.minX), bounds.maxX),
      };
    },
  ], []);

  const noteDrop = useDropSettle('data-module-tab-id');
  const { lifted, meant } = useHeldTab();
  const handleDragEnd = useCallback((event) => {
    const { active, over } = event;
    setActiveId(null);
    dragClampBoundsRef.current = null;
    noteDrop(active.id);
    // A finger that rested on the tab lifted it: it still does what a tap does,
    // and held on it opens the tab's menu.
    const held = meant(event);
    if (held) {
      const index = modules.findIndex((mod) => mod.id === active.id);
      const box = active.rect.current.initial;
      if (index >= 0 && onOpenMenu && box && (held === 'menu' || index === openMod)) {
        swallowRestOfPress({ type: 'pointerup' });
        onOpenMenu(active.id, box);
      } else if (index >= 0) onOpenModule(index);
      return;
    }
    if (!over || active.id === over.id) return;
    const fromIndex = modules.findIndex((mod) => mod.id === active.id);
    const toIndex = modules.findIndex((mod) => mod.id === over.id);
    if (fromIndex < 0 || toIndex < 0) return;
    flushSync(() => {
      onReorderModules(fromIndex, toIndex);
    });
  }, [meant, modules, noteDrop, onOpenMenu, onOpenModule, onReorderModules, openMod]);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={modifiers}
      autoScroll={CALM_STRIP_AUTO_SCROLL}
      onDragStart={(event) => {
        const { active } = event;
        lifted(event, handleDragEnd);
        dragClampBoundsRef.current = getModuleTabClampBounds(active.id);
        setActiveId(active.id);
      }}
      onDragEnd={handleDragEnd}
      onDragCancel={() => {
        dragClampBoundsRef.current = null;
        setActiveId(null);
      }}
    >
      <SortableContext items={visible} strategy={horizontalListSortingStrategy}>
        <div
          ref={rowRef}
          data-module-tab-list={String(activeId ?? '')}
          style={{ display: 'flex', alignItems: 'stretch', gap: 0, borderBottom: '1px solid var(--rule)', minHeight: fit ? 32 : 26, ...(fit ? { position: 'relative', overflowX: 'clip' } : null) }}
        >
          {visible.map((id) => modules[indexOf.get(id)]).filter(Boolean).map((mod) => (
            <SortableModuleTab
              key={mod.id}
              mod={mod}
              index={indexOf.get(mod.id)}
              isOn={openMod === indexOf.get(mod.id)}
              catCount={(mod.categories || []).length}
              showCount={showCounts}
              isRenaming={modRename === mod.id}
              onOpen={onOpenModule}
              onStartRename={onStartRename}
              onRename={onRenameModule}
              onCancelRename={onCancelRename}
              onOpenMenu={onOpenMenu}
            />
          ))}
          {fit && hidden.length > 0 && (
            <button
              type="button"
              className="module-tab-more"
              aria-haspopup="menu"
              aria-expanded={Boolean(moreMenu)}
              aria-label={`${hidden.length} more module${hidden.length === 1 ? '' : 's'}`}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setMoreMenu((m) => (m ? null : rect));
              }}
              style={MODULE_TAB_MORE_STYLE}
            >
              +{hidden.length}<span style={{ fontSize: 10, lineHeight: 1 }}>▾</span>
            </button>
          )}
          {fit && (
            /* The hidden copy the row is measured from: each tab's own box
               (12px each side, count 6px after the label), not draggable. */
            <div ref={measureRef} aria-hidden="true" style={{ position: 'absolute', top: 0, left: 0, display: 'flex', width: 'max-content', visibility: 'hidden', pointerEvents: 'none' }}>
              {modules.map((mod, mi) => (
                <div key={mod.id} data-measure-tab={mod.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 12px', height: 32, maxWidth: 220, boxSizing: 'border-box', flex: '0 0 auto' }}>
                  <span style={{ fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>{mod.name}</span>
                  {showCounts ? <span style={{ fontSize: 11, fontVariantNumeric: 'tabular-nums', flex: 'none' }}>{(mod.categories || []).length}</span> : null}
                </div>
              ))}
              <span data-measure-more="" style={MODULE_TAB_MORE_STYLE}>+{Math.max(hidden.length, 9)}<span style={{ fontSize: 10, lineHeight: 1 }}>▾</span></span>
            </div>
          )}
          {children}
        </div>
      </SortableContext>
      {moreMenu && (
        <MoreMenu
          anchorRect={moreMenu}
          onClose={() => setMoreMenu(null)}
          items={hidden.map((id) => ({ label: modules[indexOf.get(id)]?.name || 'Untitled module', onClick: () => onOpenModule(indexOf.get(id)) }))}
        />
      )}
    </DndContext>
  );
}

const MODULE_TAB_MORE_STYLE = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  flex: '0 0 auto',
  height: 32,
  padding: '0 10px',
  boxSizing: 'border-box',
  marginBottom: -1,
  border: 0,
  borderBottom: '2px solid transparent',
  background: 'transparent',
  color: 'var(--ink-muted)',
  fontFamily: 'inherit',
  fontSize: 12,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

/* ============================================================
   Fixed-position "more" menu, portalled to document.body.
   `anchorRect` is the trigger's getBoundingClientRect(); the menu
   pins its top-right corner just under the trigger, then flips
   above / leftwards if it would overflow the viewport.
   ============================================================ */
function MoreMenu({ anchorRect, items, onClose }) {
  const ref = useRef(null);
  // #2365: fades out on the menu exit time instead of vanishing.
  useMenuExit(ref);
  const [pos, setPos] = useState(null);

  /* Scrolling invalidates the anchor rectangle. Outside press / Escape are
     handled by the shared first-gesture dismissal barrier below. */
  useEffect(() => {
    window.addEventListener('scroll', onClose, { capture: true, passive: true });
    return () => {
      window.removeEventListener('scroll', onClose, { capture: true });
    };
  }, [onClose]);

  /* Measure the menu once mounted, then place it inside the viewport. */
  useEffect(() => {
    if (!ref.current || !anchorRect) return;
    const mw = ref.current.offsetWidth || 170;
    const mh = ref.current.offsetHeight || 40;
    let left = anchorRect.right - mw;
    let top = anchorRect.bottom + 4;
    if (left < 8) left = 8;
    if (left + mw > window.innerWidth - 8) left = window.innerWidth - 8 - mw;
    if (top + mh > window.innerHeight - 8) top = anchorRect.top - mh - 4;
    if (top < 8) top = 8;
    setPos({ left, top });
  }, [anchorRect]);

  if (!anchorRect) return null;

  return createPortal(
    <>
      <DismissBarrier insideRefs={[ref]} onDismiss={onClose} menu />
      <div
        ref={ref}
        className="ed-tpl-menu"
        role="menu"
        style={{
          minWidth: 150,
          left: pos ? pos.left : -9999,
          top: pos ? pos.top : -9999,
          visibility: pos ? 'visible' : 'hidden',
        }}
      >
        {/* The shared rows (MenuRows): the same icons, Delete set apart at the
            bottom, and the gliding hover strip as on Documents and Projects. */}
        <MenuRows items={items} onClose={onClose} />
      </div>
    </>,
    document.body,
  );
}

/* A colour pick that lands on the colour the layer already has is not an
   edit (owner 2026-10-02: only a real change asks to be saved). */
const sameEntityColour = (current, color, opacity) => (
  !!current
  && String(current.color || '').toLowerCase() === String(color || '').toLowerCase()
  && Math.abs((current.opacity ?? 0) - (opacity ?? 0)) < 0.0005
);

const PALETTE = [
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#10b981', '#14b8a6',
  '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#ec4899', '#f43f5e', '#64748b',
];

export default function TemplatesEditor({
  templates = [],
  user = null,
  templatesLocked = false,
  initialMobileOpen = false,
  onNav,
  onCreateTemplate,
  onSaveTemplates,
  onArchiveTemplates,
  onReloadTemplates,
  onShare,
  /* KAL-44 — host-provided usage count for a checklist item. Returns the
     number of survey markers that have a response keyed under itemId. When
     > 0, deleting that item shows the archive confirmation modal instead of
     hard-deleting. Optional — when omitted, falls back to zero (hard-delete
     path), preserving pre-KAL-44 behavior for any caller that hasn't wired
     it up yet. */
  getChecklistItemUsageCount = null,
  onDropFiles = null,
}) {
  const tip = useTooltip();
  const smartFillBeta = isSmartFillBetaEnabled();
  /* ---- mutable working data ----
     Seeded from the `templates` prop, then owned locally so every editor
     action below actually mutates it. Re-seeded from the prop only while the
     editor has no unsaved edits (BL-23 dirty guard below). */
  /* Session-stable cached mint: legacy rows without a persisted id keep one
     minted id across every rebuild, so their keyed inputs don't remount on
     background refreshes (which wiped uncommitted typing). Lazy ref init keeps
     the identity stable without effect-dep churn. */
  const mintIdRef = useRef(null);
  if (mintIdRef.current === null) mintIdRef.current = createStableIdMint(new Map(), newId);
  const mintId = mintIdRef.current;
  /* Edits an earlier save could not send (no connection): start from them. */
  const [keptDraft] = useState(() => readTemplatesDraft(user?.id));
  const [rich, setRich] = useState(() => keptDraft?.rich || buildRich(applyTemplateOrderPreference(templates, user), mintId));
  const [search, setSearch] = useState('');
  const [modSearch, setModSearch] = useState('');
  /* `editFlag` turns on once any edit action runs and is reset whenever the
     editor reloads from props, or on Save / Cancel (all the BL-23 rules below
     still govern it). It is NOT the Save bar on its own any more: `dirty`
     (declared after the colour maps) is editFlag AND a real difference from
     `baseline` — the last loaded / saved copy, one fingerprint per template.
     Owner 2026-10-02: double-clicking a module and clicking off, or dragging
     a row away and back, must not ask to save; only a real change does. */
  const [editFlag, setDirty] = useState(Boolean(keptDraft));
  const [baseline, setBaseline] = useState(() => (keptDraft ? keptDraft.baseline : fingerprintTemplates(rich)));
  /* BL-23 — monotonically increasing edit revision. Save/Delete capture it at
     dispatch and clear (or restore) dirty only if no newer edit happened while
     the request was in flight; otherwise an older promise settling would clear
     dirty over newer unsaved edits and expose them to a reload wipe. */
  const editRevisionRef = useRef(0);
  const markEdited = useCallback(() => { editRevisionRef.current += 1; setDirty(true); }, []);
  /* Companion sequence for dispatched save/delete requests: two requests can
     share an edit revision (Save clicked twice with no edit between), so only
     the LATEST dispatched request may settle the dirty flag — an earlier
     request rejecting after a later one succeeded must not re-dirty a saved
     editor. Each later request snapshots a same-or-newer working copy, so
     deferring to the latest is always correct. */
  const saveReqSeqRef = useRef(0);
  /* The edit revision a save is out for: Save spins and takes no second press
     until it lands, fails, or something newer is typed. */
  const [savingRev, setSavingRev] = useState(null);
  /* Serialize the actual persistence calls: two overlapping onSaveTemplates
     runs interleave per-row writes at the backend, letting an OLDER payload's
     rows land after a newer one's (and its refetch republish stale data over
     a clean editor). Chaining guarantees dispatch order = write order, so the
     newest payload always lands last. Payloads are snapshotted at dispatch. */
  const saveChainRef = useRef(Promise.resolve());
  const [persistenceError, setPersistenceError] = useState(() => (keptDraft ? templateSaveErrorText() : ''));
  // Templates are Pro in the database: on Free, New and Duplicate say so
  // instead of making a copy that vanishes on reload (KAL-755).
  const templatesNeedPro = useTemplatesNeedPro();
  const templatesPlanLocked = useTemplatesPlanLocked();
  const { sampleBusy, trySample } = useSampleDrawing(onDropFiles, 'TemplatesEditor');
  /* What each template was when this working copy started from it (KAL-971):
     the save writes only what changed since, so work someone else saved in the
     meantime stays. id -> { rich, raw } as loaded, or { sent } once a save of
     it has landed. */
  const editBasesRef = useRef(null);
  if (editBasesRef.current === null) editBasesRef.current = keptDraft?.bases || loadedBases(rich, templates);
  const exportTemplateRef = useRef(null);
  const dispatchTemplatesSave = useCallback((payload) => {
    const loaded = new Map(payload.map((t) => {
      const base = editBasesRef.current.get(t.id);
      return [t.id, base?.rich ? { base: exportTemplateRef.current(base.rich, seedColorMaps([base.rich])), raw: base.raw } : null];
    }));
    const run = async () => {
      const bases = {};
      payload.forEach((t) => {
        // An earlier save of it may have landed while this one waited its turn.
        const sent = editBasesRef.current.get(t.id)?.sent;
        const from = sent ? { base: sent } : loaded.get(t.id);
        if (from) bases[t.id] = { base: withEditorFieldsOf(t, from.base), raw: from.raw && withEditorFieldsOf(t, from.raw) };
      });
      await Promise.resolve(onSaveTemplates(payload, bases));
      payload.forEach((t) => editBasesRef.current.set(t.id, { sent: t }));
    };
    const p = saveChainRef.current.then(run, run);
    saveChainRef.current = p.then(() => {}, () => {});
    return p;
  }, [onSaveTemplates]);

  /* ---- selection / edit state ---- */
  const [selectedId, setSelected] = useState(() => (initialMobileOpen ? (templates[0]?.id ?? null) : null));
  const [mobileTemplateOpen, setMobileTemplateOpen] = useState(initialMobileOpen);
  const [mobileEntitiesOpen, setMobileEntitiesOpen] = useState(false);
  const mobileEntitiesModalRef = useRef(null);
  const mobileEntitiesCloseRef = useRef(null);
  const [templateContentSearch, setTemplateContentSearch] = useState('');
  const [entitySearch, setEntitySearch] = useState('');
  const [openCat, setOpenCat] = useState(-1);
  const [tplEdit, setTplEdit] = useState(false);
  const [templatePicks, setSelTpls] = useState(() => new Set());
  const toggleTplSel = (id) => setSelTpls((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [tplMenu, setTplMenu] = useState(null);       // { id, rect }
  const [entityMenu, setEntityMenu] = useState(null); // { id, rect }
  const [catMenu, setCatMenu] = useState(null);       // { id, rect } category row "more" menu
  const [modMenu, setModMenu] = useState(null);       // { id, rect } module tab menu (touch / right-click)
  const [entityEdit, setEntityEdit] = useState(false);
  const [entityPicks, setSelEntities] = useState(() => new Set());
  const toggleEntitySel = (id) => setSelEntities((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [openColor, setOpenColor] = useState(null);   // entity id whose picker is open
  // UX 2026-09-23 (owner: the collapse was "too abrupt"). A user fold keeps the
  // panel mounted for 260ms while it shrinks away (hub.css
  // hub-color-panel-fold), from its own measured height, then unmounts it.
  // Programmatic closes (switching template, deleting) stay instant.
  const [foldingColor, setFoldingColor] = useState(null);
  const [foldIsSwitch, setFoldIsSwitch] = useState(false);
  const foldTimerRef = useRef(0);
  const markPanelHeights = () => {
    // Only the panel you can SEE: the phone and desktop trees both render,
    // and the hidden twin measures 0, which made the new panel drop to 0 and
    // then pop open at the end of the motion.
    document.querySelectorAll('[data-entity-color-panel]').forEach((el) => {
      if (el.getBoundingClientRect().height <= 0 || el.dataset.folding) return;
      el.style.setProperty('--panel-h', `${el.getBoundingClientRect().height}px`);
      // The next panel to open is the same picker, so it drops to this height:
      // fold and drop then trade pixels one for one.
      document.documentElement.style.setProperty('--entity-panel-h', `${el.getBoundingClientRect().height}px`);
    });
  };
  // SWITCHING straight from one entity's panel to another's (owner
  // 2026-09-23: "one collapse while the other one expands ... is very
  // disorienting"). Both run at once — the old panel folds, the new one drops
  // — and the row you tapped is held still on screen for the whole motion:
  // each frame, whatever the fold above it removed is scrolled back, so only
  // the panels move and your row never jumps.
  const holdRowStill = (anchorEl) => {
    const row = anchorEl?.closest?.('[data-sortable-rearrange-item]') || anchorEl;
    if (!row) return;
    let scroller = row.parentElement;
    while (scroller && !(/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) {
      scroller = scroller.parentElement;
    }
    const startTop = row.getBoundingClientRect().top;
    const began = performance.now();
    const step = () => {
      if (!row.isConnected) return;
      const drift = row.getBoundingClientRect().top - startTop;
      if (scroller && Math.abs(drift) > 0.5) scroller.scrollTop += drift;
      if (performance.now() - began < 420) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  /* A press that will become a click on another entity's dot or row (both
     open that entity's panel) must not fold the open one first. A press on a
     row's name, grip or More is an ordinary outside press. */
  const isEntitySwitchPress = (event) => {
    // Escape targets the focused swatch too, but no switching click follows it.
    if (event?.key === 'Escape') return false;
    const target = event?.target;
    if (!target?.closest) return false;
    if (target.closest('button[aria-label="Edit color"]')) return true;
    return !!(target.closest('[data-entity-row]')
      && !target.closest('input, button[aria-label="More"], [data-drag-rearrange-handle]'));
  };
  const foldColor = (next, anchorEl) => {
    clearTimeout(foldTimerRef.current);
    if (next === null && openColor) {
      markPanelHeights();
      setFoldIsSwitch(false);
      setFoldingColor(openColor);
      foldTimerRef.current = setTimeout(() => { setOpenColor(null); setFoldingColor(null); }, 260);
      return;
    }
    if (next && openColor && next !== openColor) {
      markPanelHeights();
      setFoldIsSwitch(true);
      setFoldingColor(openColor);
      setOpenColor(next);
      holdRowStill(anchorEl);
      foldTimerRef.current = setTimeout(() => setFoldingColor(null), 340);
      return;
    }
    setFoldingColor(null);
    setOpenColor(next);
  };
  useEffect(() => () => clearTimeout(foldTimerRef.current), []);
  // UX 2026-09-23 (owner: the phone colour panel "overflows/clips at the
  // bottom of the modal"). Opening a colour panel under a low row scrolls the
  // Entities sheet just enough to show the whole panel, once, on open.
  useEffect(() => {
    if (!openColor || !mobileEntitiesOpen) return undefined;
    // Wait for the panel's drop-down (280ms, hub.css) so the user first
    // SEES the rows below slide down — the sheet reads as one scrolling list
    // growing, not a new window (owner 2026-09-23) — then nudge it into view.
    const timer = setTimeout(() => {
      const panel = mobileEntitiesModalRef.current?.querySelector('.templates-mobile-color-panel');
      panel?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    }, 380);
    return () => clearTimeout(timer);
  }, [openColor, mobileEntitiesOpen]);
  const [roleColors, setRoleColors] = useState(keptDraft?.roleColors || {});   // { entityId: { color, opacity } } picker fill state
  const [openMod, setOpenMod] = useState(0);
  const [modEdit, setModEdit] = useState(false);
  const [modRename, setModRename] = useState(null);   // module id in rename mode (null = none)
  // Module bulk selection is keyed by module ID (never array index) so a
  // working-copy rebuild or module insertion/removal between selecting and
  // acting can't retarget Delete/Duplicate. Actions resolve ids at use time.
  const [modulePicks, setSelMods] = useState(() => new Set());
  const toggleModSel = (id) => setSelMods((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [catEdit, setCatEdit] = useState(false);
  const [categoryPicks, setSelCats] = useState(() => new Set());
  const pendingCategoryFocusRef = useRef(null);
  const toggleCatSel = (id) => setSelCats((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [moveError, setMoveError] = useState('');
  const [moveModal, setMoveModal] = useState(null);  // { count, kind: 'category'|'module'|'entity', mode: 'move'|'copy' }
  const moveModalRef = useRef(null);
  const moveModalCloseRef = useRef(null);
  /* Move/Copy modal destination picks — destTpl is always meaningful;
     destMod only applies when a Category is being moved. */
  const [moveDestTpl, setMoveDestTpl] = useState(null);
  const [moveDestMod, setMoveDestMod] = useState(null);
  const [colorTab, setColorTab] = useState({});
  const [layerTab, setLayerTab] = useState({});       // { entityId: 'fill' | 'border' }
  const [borderColors, setBorderColors] = useState(keptDraft?.borderColors || {});
  const [matchFill, setMatchFill] = useState(keptDraft?.matchFill || {});     // { entityId: bool }
  /* Ids of the blank placeholder checklist rows THIS session added and the
     user has not typed into yet (rules at addItemToModule / discardFreshItem).
     Declared here because the real-change check below leaves them out. */
  const freshBlankItemsRef = useRef(new Set());
  /* The Save / Cancel bar, the reload guard and Cancel all read `dirty`: an
     edit happened AND the working copy (with its colour maps) differs from
     the baseline. Change-then-change-back is clean again. */
  const workingFingerprint = useMemo(
    () => fingerprintTemplates(rich, { roleColors, borderColors, matchFill }, freshBlankItemsRef.current),
    [rich, roleColors, borderColors, matchFill],
  );
  const dirty = editFlag && workingCopyDiffers(workingFingerprint, baseline);
  useEffect(() => { if (!dirty) clearTemplatesDraft(user?.id); }, [dirty, user?.id]);
  /* The baseline a save makes once it lands: exactly the copy it sent. */
  const exportKitOptions = useSyncExternalStore(subscribeExportKits, listExportKits);
  /* Checklist answers: a preset, or (nightly 'custom-answers') the
     template's own typed list. */
  const [customAnswers] = useState(() => isFeatureOn('custom-answers'));
  const [conditionalLines] = useState(() => isFeatureOn('conditional-lines'));
  // Category Types on a Category (KAL-618), with the rest of the suite parts.
  const [suiteTypes] = useState(() => isFeatureOn('suite'));
  // Report layout per template (nightly 'survey-report').
  const [surveyReport] = useState(() => isFeatureOn('survey-report'));
  // The per-template pickers: { value, options, onPick }. Desktop shows them
  // as the app's drop-down (ValueSelect); the phone layout keeps the
  // browser's wheel (pickerSelectProps).
  // Nightly 'own-excel-layouts': the last choice makes a layout from their own sheet.
  const [ownLayouts] = useState(() => isFeatureOn('own-excel-layouts'));
  const [ownLayoutFor, setOwnLayoutFor] = useState(null);
  const pickExportKit = (tplId, v) => mutateTpl(tplId, (t) => {
    const { exportKitId: _k, ownExportKit: _own, ...rest } = t;
    if (v === DEFAULT_EXPORT_KIT_ID) return rest;
    const own = ownKitCopyFor(getExportKit(v));
    return { ...rest, exportKitId: v, ...(own ? { ownExportKit: own } : {}) };
  });
  // A line under the names that do not say what they hold (owner 2026-11-09).
  const exportKitDetail = (k) => {
    if (k.id === DEFAULT_EXPORT_KIT_ID) return 'The item name, a column for each checklist line, then Entity and Notes';
    if (String(k.id).startsWith(OWN_KIT_PREFIX)) return 'Made from your own spreadsheet';
    return undefined;
  };
  const exportKitPicker = (tpl, phone = false) => ({
    value: tpl.exportKitId || DEFAULT_EXPORT_KIT_ID,
    options: [
      ...exportKitOptions
        .filter((k) => !RETIRED_TRADE_KIT_IDS.has(k.id) || k.id === tpl.exportKitId)
        .map((k) => ({ value: k.id, label: k.label || k.id, detail: exportKitDetail(k) })),
      ...(ownLayouts ? [{ value: OWN_LAYOUT, label: 'Use your own spreadsheet…', detail: 'Pick the sheet your company already uses; Survey fills in its columns' }] : []),
      { value: CUSTOM_LAYOUT_ASK, label: 'Want your own layout?', detail: 'Our team builds custom spreadsheets, exports and templates for you' },
    ],
    onPick: (v) => {
      if (v === OWN_LAYOUT) { setOwnLayoutFor({ id: tpl.id, phone }); return; }
      if (v === CUSTOM_LAYOUT_ASK) { openCustomLayoutAsk(tpl.name); return; }
      pickExportKit(tpl.id, v);
    },
  });
  const ownLayoutDialog = (t, phone) => (ownLayouts && ownLayoutFor?.id === t.id && ownLayoutFor.phone === phone ? (
    <Suspense fallback={null}>
      <OwnExcelLayoutDialog
        lineNames={(t.modules || []).flatMap((m) => (m.categories || []).flatMap((c) => (c.items || []).filter((it) => !it.archived).map((it) => it.text)))}
        onSaved={(kitId) => { pickExportKit(t.id, kitId); setOwnLayoutFor(null); }}
        onClose={() => setOwnLayoutFor(null)}
        phone={phone}
      />
    </Suspense>
  ) : null);
  const reportKitPicker = (tpl) => ({
    value: tpl.reportKitId || DEFAULT_REPORT_KIT_ID,
    options: listReportKits().map((k) => ({ value: k.id, label: k.label, detail: k.description })),
    onPick: (v) => mutateTpl(tpl.id, (t) => {
      const { reportKitId: _r, ...rest } = t;
      return v === DEFAULT_REPORT_KIT_ID ? rest : { ...rest, reportKitId: v };
    }),
  });
  const answerPresets = answerSetPresets({ extras: customAnswers });
  const starterPresets = useMemo(() => starterAnswerSets(), []);
  const [answerEditorFor, setAnswerEditorFor] = useState(null);
  const ownAnswerSetOf = (t) => t.answerSet || getExportKit(t.exportKitId)?.answerSet;
  // `answerEditorFor` is { id, phone }: the desktop and phone layouts are both
  // mounted, and only the one that opened the dialog may show it.
  const answerPicker = (t, phone = false) => {
    const presetId = answerPresetIdOf(ownAnswerSetOf(t), answerPresets);
    return {
      value: presetId,
      options: [
        ...(presetId ? [] : [{ value: '', label: 'Custom' }]),
        ...answerPresets.map((p) => ({ value: p.id, label: p.label })),
        ...(customAnswers ? [{ value: OWN_ANSWERS, label: 'Edit answers…' }] : []),
      ],
      onPick: (v) => {
        if (v === OWN_ANSWERS) { setAnswerEditorFor({ id: t.id, phone }); return; }
        if (!v) return; // "Custom" is the list already in use
        const preset = answerPresets.find((p) => p.id === v);
        mutateTpl(t.id, (cur) => {
          const { answerSet: _a, ...rest } = cur;
          return !preset || preset.answers === DEFAULT_ANSWER_SET ? rest : { ...rest, answerSet: preset.answers };
        });
      },
    };
  };
  const pickerSelectProps = ({ value, options, onPick }) => ({
    className: 'phone-pick',
    value,
    onChange: (e) => onPick(e.target.value),
    children: options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>),
  });
  const pickerValueProps = ({ value, options, onPick }) => ({ value, options, onChange: onPick });
  // Phone: a native select can't show each choice's detail line, so the
  // picked one's detail sits under the row.
  const pickerDetail = ({ value, options }) => options.find((o) => o.value === value)?.detail || null;
  const phonePickerDetail = (picker) => {
    const detail = pickerDetail(picker);
    return detail ? <small className="templates-mobile-option__detail">{detail}</small> : null;
  };
  // Nightly: the list in use as chips on a labeled button; it opens the
  // picker of ready-made lists, which hands over to the editor below.
  const [answerPickerFor, setAnswerPickerFor] = useState(null);
  const pickAnswerPreset = (t, preset) => mutateTpl(t.id, (cur) => {
    const { answerSet: _a, ...rest } = cur;
    return preset.answers === DEFAULT_ANSWER_SET ? rest : { ...rest, answerSet: preset.answers };
  });
  const answersButton = (t, phone = false) => {
    const set = ownAnswerSetOf(t) || DEFAULT_ANSWER_SET;
    return (
      <>
        <button
          type="button"
          className="template-answers-button"
          aria-haspopup="dialog"
          aria-label={`Checklist answers: ${set.map((a) => a.value).join(', ')}. Change`}
          {...hoverOnly(tip('How people answer this template\'s checklist lines'))}
          onClick={() => setAnswerPickerFor({ id: t.id, phone })}
        >
          <span className="template-answers-button__label">Answers</span>
          <AnswerChips set={set} />
          <Icon name="chevronDown" size={11} />
        </button>
        {answerPickerFor?.id === t.id && answerPickerFor.phone === phone && (
          <AnswerSetPicker
            templateName={t.name}
            set={set}
            presets={starterPresets}
            onPick={(preset) => { pickAnswerPreset(t, preset); setAnswerPickerFor(null); }}
            onMakeOwn={() => { setAnswerPickerFor(null); setAnswerEditorFor({ id: t.id, phone }); }}
            onClose={() => setAnswerPickerFor(null)}
          />
        )}
      </>
    );
  };
  // The answer list opens as a dialog over the editor, seeded with the list
  // in use (a preset too, so a preset can be changed after picking it).
  const answerListEditor = (t, phone) => (customAnswers && answerEditorFor?.id === t.id && answerEditorFor.phone === phone ? (
    <AnswerSetEditor
      key={t.id}
      phone={phone}
      modal={{ kicker: 'Checklist answers', title: t.name || 'Template' }}
      set={ownAnswerSetOf(t) || DEFAULT_ANSWER_SET}
      onCommit={(set) => mutateTpl(t.id, (cur) => ({ ...cur, answerSet: set }))}
      onClose={() => setAnswerEditorFor(null)}
    />
  ) : null);
  const fingerprintOf = (list) => fingerprintTemplates(list, { roleColors, borderColors, matchFill }, freshBlankItemsRef.current);

  const closeMobileTemplate = useCallback(() => {
    setMobileTemplateOpen(false);
    setMobileEntitiesOpen(false);
    setTemplateContentSearch('');
    setOpenColor(null);
    setCatEdit(false);
    setEntityEdit(false);
    setSelCats(new Set());
    setSelEntities(new Set());
  }, []);
  const closeMobileEntities = useCallback(() => {
    setMobileEntitiesOpen(false);
    setOpenColor(null);
    setEntityEdit(false);
    setSelEntities(new Set());
  }, []);
  const closeMoveModal = useCallback(() => { setMoveModal(null); setMoveError(''); }, []);
  useModalFocusTrap({
    active: mobileEntitiesOpen,
    containerRef: mobileEntitiesModalRef,
    initialFocusRef: mobileEntitiesCloseRef,
    onClose: closeMobileEntities,
  });
  useModalFocusTrap({
    active: Boolean(moveModal),
    containerRef: moveModalRef,
    initialFocusRef: moveModalCloseRef,
    onClose: closeMoveModal,
  });
  /* KAL-44 archive flow state. When the user clicks the "×" delete button on
     a checklist item that has marker responses, we open this confirmation
     modal instead of stripping the item — confirming archives the item so
     historical responses survive. The modal carries `categoryIndex`,
     `itemId`, label snapshot, and the marker count for the copy. */
  const [archiveConfirm, setArchiveConfirm] = useState(null);
  const modEditModalRef = useRef(null);
  useModalFocusTrap({
    active: modEdit,
    containerRef: modEditModalRef,
    // The card itself, not its search field: a phone would raise its keyboard.
    initialFocusRef: modEditModalRef,
    onClose: () => {
      // Escape in a half-typed name takes the typing back first, as on the tabs.
      const field = document.activeElement;
      if (field?.dataset?.moduleNameId && field.value !== field.defaultValue) {
        field.value = field.defaultValue;
        field.blur();
        return;
      }
      setModEdit(false);
    },
  });
  const archiveModalRef = useRef(null);
  useModalFocusTrap({
    active: Boolean(archiveConfirm),
    containerRef: archiveModalRef,
    initialFocusRef: archiveModalRef,
    onClose: () => setArchiveConfirm(null),
  });
  const mobileSwipeSurfaceRef = useRef(null);
  const captureMobileTemplateList = useMobileEdgeSwipeBack({
    enabled: mobileTemplateOpen && !mobileEntitiesOpen,
    onBack: closeMobileTemplate,
    surfaceRef: mobileSwipeSurfaceRef,
  });
  usePhoneBackLayer(tplEdit, () => { setTplEdit(false); setSelTpls(new Set()); });
  usePhoneBackLayer(mobileTemplateOpen, closeMobileTemplate);
  usePhoneBackLayer(mobileTemplateOpen && catEdit, () => { setCatEdit(false); setSelCats(new Set()); });
  usePhoneBackLayer(mobileEntitiesOpen && entityEdit, () => { setEntityEdit(false); setSelEntities(new Set()); });

  useEffect(() => {
    if (!modEdit) setModSearch('');
  }, [modEdit]);

  /* Rebuild the working copy + colour-picker maps from the templates prop.
     Seeds the maps from each entity's persisted refinements so saved colours
     round-trip, and clears the dirty flag since the copy now matches the host. */
  /* A checklist line keeps its field while its words change (no remount: Enter
     moves between lines), so a rebuild has to put the new words into every
     field nobody has typed in. Left alone, a field went on showing the old
     words, and leaving it wrote them back over the other person's. */
  const untouchedLinesRef = useRef([]);
  const applyAuthoritativeTemplates = useCallback((sourceTemplates) => {
    untouchedLinesRef.current = [...document.querySelectorAll('input[data-checklist-item-id]')]
      .filter((el) => el.value.trim() === el.defaultValue.trim());
    const next = buildRich(applyTemplateOrderPreference(sourceTemplates, user), mintId);
    const seeded = seedColorMaps(next);
    setRich(next);
    editBasesRef.current = loadedBases(next, sourceTemplates);
    setRoleColors(seeded.roleColors);
    setBorderColors(seeded.borderColors);
    setMatchFill(seeded.matchFill);
    /* BL-17 S1: a rebuild can re-mint ids for legacy id-less modules with the
       known occurrence-shift corner (a surviving module can inherit the id a
       same-named sibling had before), so an id-keyed selection held across a
       rebuild could silently point at different modules. Clear it. KAL-302:
       same hazard for the rename-activation id — exit rename mode too. */
    setSelMods(new Set());
    setModRename(null);
    setDirty(false);
    setBaseline(fingerprintTemplates(next, seeded, freshBlankItemsRef.current));
    setPersistenceError('');
  }, [user?.id, user?.email, mintId]);
  useLayoutEffect(() => {
    const lines = untouchedLinesRef.current;
    untouchedLinesRef.current = [];
    lines.forEach((el) => { if (el.value !== el.defaultValue) el.value = el.defaultValue; });
  }, [rich]);
  const reloadFromProps = useCallback(() => {
    applyAuthoritativeTemplates(templates);
  }, [applyAuthoritativeTemplates, templates]);
  /* BL-23 dirty guard — sync the working copy with the host's templates prop.
     `reloadFromProps`'s useCallback identity changes exactly when
     (templates, user) change, so it doubles as the snapshot key; the guard ref
     is written only inside the effect (no render-phase writes). Reruns caused
     by `dirty`/`rich` changes hit the snapshot guard and return, so a dirty
     transition can never replay a reload over fresh local state.
     - Clean editor → full reload, exactly the pre-BL-23 behavior.
     - Unsaved edits → never rebuild over them; only APPEND templates whose ids
       the working copy doesn't know (e.g. host-created via New Template), and
       seed colour maps for the appended entities. Remote deletes/edits of
       known templates are deferred until Save (which writes only what changed
       here since `editBasesRef`, over what is stored) or Cancel. */
  const lastSyncedReloadRef = useRef(null);
  useEffect(() => {
    if (lastSyncedReloadRef.current === reloadFromProps) return;
    lastSyncedReloadRef.current = reloadFromProps;
    if (!dirty) { reloadFromProps(); return; }
    const next = buildRich(applyTemplateOrderPreference(templates, user), mintId);
    /* The save that left the kept draft landed after all: nothing to save. */
    if (keptDraft && !workingCopyDiffers(workingFingerprint, fingerprintTemplates(next, seedColorMaps(next)))) {
      clearTemplatesDraft(user?.id, keptDraft.id);
      reloadFromProps();
      return;
    }
    const res = resolveTemplatesReload({ dirty: true, prevRich: rich, nextRich: next });
    if (res.mode !== 'append') return;
    setRich((prev) => {
      const have = new Set(prev.map((t) => t.id));
      const add = res.appended.filter((t) => !have.has(t.id));
      return add.length ? [...prev, ...add] : prev;
    });
    editBasesRef.current = new Map([...loadedBases(res.appended, templates), ...editBasesRef.current]);
    const seeded = seedColorMaps(res.appended);
    /* A template the host added is part of what is saved, not a local edit. */
    const appendedBaseline = fingerprintTemplates(res.appended, seeded);
    setBaseline((prev) => ({ ...appendedBaseline, ...prev }));
    setRoleColors((prev) => ({ ...seeded.roleColors, ...prev }));
    setBorderColors((prev) => ({ ...seeded.borderColors, ...prev }));
    setMatchFill((prev) => ({ ...seeded.matchFill, ...prev }));
  }, [reloadFromProps, dirty, rich, templates, user, mintId, keptDraft, workingFingerprint]);

  /* ---- colour math (carried verbatim from the prototype) ---- */
  const hexToHsl = (hex) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return { h: 0, s: 0, l: 50 };
    const n = parseInt(m[1], 16);
    const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  };
  const hslToHex = (h, s, l) => {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    const toHex = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
    return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
  };

  /* Default the open template to the first one once data arrives, and keep
     `selectedId` valid if the open template gets deleted. */
  useEffect(() => {
    if (!rich.length) { if (selectedId != null) setSelected(null); return; }
    if (selectedId == null || !rich.some((t) => t.id === selectedId)) {
      setSelected(rich[0].id);
      setOpenMod(0);
      setOpenCat(-1);
    }
  }, [rich, selectedId]);

  const visibleTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rich.filter((template) => templateMatchesSearch(template, q));
  }, [rich, search]);
  const selTpls = useVisibleSelection(visibleTemplates, templatePicks, setSelTpls);
  // A template that comes or goes lets the others glide.
  const sideListRef = useRef(null);
  useListGlide(sideListRef, visibleTemplates.map((template) => template.id).join(' '), search);

  useEffect(() => {
    if (!visibleTemplates.length || selectedId == null) return;
    if (!visibleTemplates.some((template) => template.id === selectedId)) {
      setSelected(visibleTemplates[0].id);
      setOpenMod(0);
      setOpenCat(-1);
      setMobileTemplateOpen(false);
      setMobileEntitiesOpen(false);
    }
  }, [visibleTemplates, selectedId]);

  // "Edit template" from Survey mode: open that template (on the phone, its
  // detail page), now if the editor is up, else as soon as it mounts.
  useEffect(() => {
    const openRequested = () => {
      const request = takeTemplateEditorRequest();
      if (request?.create) { createTemplateRef.current?.(); return; }
      if (!request?.templateId) return;
      setSearch('');
      setTemplateContentSearch('');
      setSelected(request.templateId);
      setOpenMod(0);
      setOpenCat(-1);
      setMobileEntitiesOpen(false);
      setMobileTemplateOpen(true);
    };
    openRequested();
    window.addEventListener(TEMPLATE_EDITOR_REQUEST_EVENT, openRequested);
    return () => window.removeEventListener(TEMPLATE_EDITOR_REQUEST_EVENT, openRequested);
  }, []);

  const tpl = rich.find((t) => t.id === selectedId) || visibleTemplates[0] || rich[0] || null;
  // A category or line that is added or taken away moves the rest in one glide.
  const categoriesRef = useRef(null);
  const linesKey = (tpl?.modules || []).flatMap((mod) => (mod.categories || []).flatMap((cat) => [cat.id, ...(cat.items || []).map((it) => `${it.id}${it.archived ? '-' : ''}`)])).join(' ');
  useListGlide(categoriesRef, linesKey, `${tpl?.id} ${openMod} ${openCat} ${search}`);
  const orderedMods = tpl ? tpl.modules : [];

  /* Cancel can take away the module that was open (one just added). With no
     such module the first one's Categories showed, no tab was marked open, and
     every edit to them was dropped without a word. */
  useEffect(() => {
    if (openMod > 0 && openMod >= orderedMods.length) { setOpenMod(0); setOpenCat(-1); }
  }, [openMod, orderedMods.length]);

  /* When the Move/Copy modal opens, seed its destination picks: default
     the destination template to the current one, and (for a Category
     move) the destination module to the current module. Cleared on close. */
  useEffect(() => {
    if (!moveModal) { setMoveDestTpl(null); setMoveDestMod(null); return; }
    const tid = tpl ? tpl.id : (rich[0] ? rich[0].id : null);
    setMoveDestTpl(tid);
    if (moveModal.kind === 'category') {
      const seedTpl = rich.find((t) => t.id === tid);
      const mods = seedTpl ? seedTpl.modules : [];
      setMoveDestMod(mods[0] ? mods[0].id : null);
    } else {
      setMoveDestMod(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveModal]);

  /* Keep the destination module valid whenever the destination template
     changes during a Category move — modules belong to a template. */
  useEffect(() => {
    if (!moveModal || moveModal.kind !== 'category') return;
    const destT = rich.find((t) => t.id === moveDestTpl);
    const mods = destT ? destT.modules : [];
    if (!mods.some((m) => m.id === moveDestMod)) {
      setMoveDestMod(mods[0] ? mods[0].id : null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveDestTpl, moveModal]);

  /* ============================================================
     Mutators — every one returns a fresh `rich` array. They are the
     single source of truth for "make every button function".
     ============================================================ */

  /* Map over one template by id and replace it with `fn`'s result.

     `quiet` skips the dirty flag. It exists for ONE case: the placeholder blank
     checklist row that "Add checklist item" drops in. Owner 2026-09-22 — a
     blank row the user walks away from must "act like it was never created",
     and a Save / Cancel bar appearing out of nowhere is a visible trace that it
     was. Adding the blank row and discarding it again are therefore both quiet;
     the moment the user types into it, the normal (dirty) path takes over. */
  const mutateTpl = useCallback((tid, fn, { quiet = false } = {}) => {
    setRich((prev) => prev.map((t) => (t.id === tid ? fn(t) : t)));
    if (!quiet) markEdited();
  }, [markEdited]);

  /* --- template-level --- */
  const renameTemplate = (tid, name) => {
    const v = name.trim();
    if (!v) return;
    /* An unchanged name is a no-op and must NOT raise the Save bar. The old
       Escape path tripped this: Escape restored the field text and then blur
       re-committed the same name, leaving the editor falsely dirty. */
    if (rich.some((t) => t.id === tid && t.name === v)) return;
    mutateTpl(tid, (t) => (t.name === v ? t : { ...t, name: v }));
  };

  /* Renaming a template is an EDIT, so the big title offers the same
     Cancel / Save pair the project detail panel does, in the same place — the
     header's subtitle row (owner, 2026-09-22). Before this, the title committed
     silently on blur: there was no way to back out of a half-typed name and
     nothing told you the name had already changed. `titleDraft` holds the
     pending text for one template; while it differs from the saved name the
     pair appears. Enter saves, Escape cancels, and the pair is the only other
     way out — blur no longer commits, because a Save button that does not have
     to be pressed is a lie. */
  const [titleDraft, setTitleDraft] = useState(null); // { id, value } | null
  const titleDraftTemplate = titleDraft ? (rich.find((t) => t.id === titleDraft.id) || null) : null;
  const titleDirty = !!(titleDraftTemplate
    && titleDraft.value.trim()
    && titleDraft.value.trim() !== titleDraftTemplate.name);
  const cancelTitleDraft = () => setTitleDraft(null);
  /* Applies the pending title to `rich` AND returns the post-rename snapshot,
     because Save has to hand the payload straight to the persistence call —
     reading `rich` back after setState would still see the old name. */
  const commitTitleDraft = () => {
    if (!titleDraft) return rich;
    const name = titleDraft.value.trim();
    const target = rich.find((t) => t.id === titleDraft.id);
    setTitleDraft(null);
    if (!target || !name || name === target.name) return rich;
    renameTemplate(target.id, name);
    return rich.map((t) => (t.id === target.id ? { ...t, name } : t));
  };
  /* A draft belongs to one template. Once that template is no longer the one on
     screen, the draft is dropped rather than carried across to another name. */
  useEffect(() => {
    setTitleDraft((draft) => (draft && draft.id !== tpl?.id ? null : draft));
  }, [tpl?.id]);
  /* Spread onto both the desktop and the phone title input so the two copies
     can never drift apart. */
  const templateTitleField = (template) => ({
    value: titleDraft && titleDraft.id === template.id ? titleDraft.value : template.name,
    onChange: (e) => setTitleDraft({ id: template.id, value: e.target.value }),
    // An emptied title can't be saved, so it goes back to the name it had.
    onBlur: () => setTitleDraft((draft) => (draft && isBlank(draft.value) ? null : draft)),
    onKeyDown: (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commitTitleDraft(); e.currentTarget.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancelTitleDraft(); e.currentTarget.blur(); }
    },
  });

  const liveEntityStyle = (entity) => {
    const fill = roleColors[entity.id] || {
      color: entity.color || '#8c8c8a',
      opacity: entity.opacity ?? 0.35,
    };
    const matched = Object.prototype.hasOwnProperty.call(matchFill, entity.id)
      ? !!matchFill[entity.id]
      : !!entity.matchFill;
    const border = matched
      ? fill
      : (borderColors[entity.id] || {
        color: entity.borderColor || fill.color,
        opacity: entity.borderOpacity ?? fill.opacity,
      });
    return {
      color: fill.color,
      opacity: fill.opacity,
      borderColor: border.color,
      borderOpacity: border.opacity,
      matchFill: matched,
    };
  };
  const seedClonedEntityStyles = (clones) => {
    if (!clones.length) return;
    setRoleColors((prev) => ({
      ...prev,
      ...Object.fromEntries(clones.map(({ id, style }) => [id, { color: style.color, opacity: style.opacity }])),
    }));
    setBorderColors((prev) => ({
      ...prev,
      ...Object.fromEntries(clones.map(({ id, style }) => [id, { color: style.borderColor, opacity: style.borderOpacity }])),
    }));
    setMatchFill((prev) => ({
      ...prev,
      ...Object.fromEntries(clones.map(({ id, style }) => [id, style.matchFill])),
    }));
  };
  const duplicateTemplates = (ids) => {
    if (templatesNeedPro()) return;
    const list = [];
    const copyIds = new Set();
    const clonedEntities = [];
    const taken = namesTaken(rich);
    rich.forEach((t) => {
      list.push(t);
      if (ids.has(t.id)) {
        const copyId = newId('t');
        copyIds.add(copyId);
        list.push({
          ...t,
          id: copyId,
          name: copyNameFor(t.name, taken),
          modules: t.modules.map((m) => ({
            ...m, id: newId('m'),
            categories: m.categories.map((c) => ({
              ...c, id: newId('c'),
              items: copyLines(c.items, () => newId('i')),
              ...(c.types?.length ? { types: c.types.map((type) => ({ ...type, id: newId('ct') })) } : {}),
            })),
          })),
          roster: t.roster.map((r) => {
            const id = newId('e');
            const style = liveEntityStyle(r);
            clonedEntities.push({ id, style });
            return { ...r, ...style, id };
          }),
        });
      }
    });
    const next = placeNewTemplates(list, copyIds, user);
    markEdited();
    setRich(next);
    seedClonedEntityStyles(clonedEntities);
    const savedBaseline = fingerprintOf(next);
    if (onSaveTemplates) {
      const rev = editRevisionRef.current;
      const req = ++saveReqSeqRef.current;
      dispatchTemplatesSave(next.map(richToTemplate))
        .then(() => {
          // What landed is the new baseline, even if newer edits followed.
          if (saveReqSeqRef.current === req) setBaseline(savedBaseline);
          if (editRevisionRef.current === rev && saveReqSeqRef.current === req) {
            setDirty(false);
            setPersistenceError('');
          }
        })
        .catch((err) => {
          console.error('Failed to duplicate templates', err);
          if (editRevisionRef.current === rev && saveReqSeqRef.current === req) {
            setDirty(true);
            setPersistenceError(templateSaveErrorText(err));
          }
        });
    } else {
      setDirty(false);
      setBaseline(savedBaseline);
    }
  };
  /* The five entities every new template starts with. Same set the hub used to
     seed when the old create-template modal existed (GC / Subcontractor / My
     Company / 100% Complete / Removed), expressed in the editor's own roster
     shape and palette so a new template's entities look identical to ones added
     with "Add entity". */
  const DEFAULT_ROLES = ['GC', 'Subcontractor', 'My Company', '100% Complete', 'Removed'];

  /* A just-added name field takes the caret with its text selected, so typing
     names the new row at once. The desktop and phone trees are both in the
     DOM (one hidden by CSS); only the copy on screen is focused. The row may
     render a frame or two after the edit, so look again for a few frames. */
  const focusVisibleInput = (selector, { select = true } = {}) => {
    if (typeof document === 'undefined' || typeof requestAnimationFrame !== 'function') return;
    let tries = 0;
    const look = () => {
      const el = [...document.querySelectorAll(selector)].find((candidate) => candidate.offsetParent !== null);
      if (!el) { if (tries++ < 10) requestAnimationFrame(look); return; }
      el.focus({ preventScroll: true });
      el.scrollIntoView?.({ block: 'nearest' });
      if (select) el.select?.();
    };
    requestAnimationFrame(look);
  };

  /* UX: "New template" adds an empty template and opens it, exactly like Copy
     adds a duplicate — no modal. It is marked dirty so the existing Save bar
     persists it, which is the same path every other edit takes; nothing is
     written to the cloud until the user saves.
     This used to call the hub's onCreateTemplate, which had been reduced to a
     stub when its modal was deleted (KAL-82), so every "New template" button in
     this editor did nothing at all. The hub callback is still invoked for its
     remaining side effect (seeding the viewer's default entities). */
  const createTemplate = () => {
    if (templatesNeedPro()) return;
    const existing = rich.map((t) => t.name);
    let n = rich.length + 1, name;
    do { name = `Template ${n++}`; } while (existing.includes(name));
    const id = newId('t');
    const created = {
      id,
      name,
      accent: ACCENTS[rich.length % ACCENTS.length],
      modules: [],
      roster: DEFAULT_ROLES.map((role, i) => ({
        id: newId('e'),
        role,
        color: ENTITY_COLORS[i % ENTITY_COLORS.length],
      })),
    };
    // A search left in the field would hide the new template and open another.
    setSearch('');
    setRich(placeNewTemplates([...rich, created], new Set([id]), user));
    markEdited();
    /* Open the new template so it reads as "created", matching how a new module
       opens itself, with its name selected so typing names it at once. */
    // On the phone the list stays up unless the new template's page opens
    // (its row can be out of sight in the list).
    const phone = mobileLayoutActive();
    if (phone) captureMobileTemplateList();
    setTimeout(() => {
      setSelected(id);
      if (phone) {
        setOpenMod(0);
        setOpenCat(-1);
        setTemplateContentSearch('');
        setMobileTemplateOpen(true);
      }
    }, 0);
    // By id: the title of the template open before is still on screen for a frame.
    focusVisibleInput(`input[data-template-title="${id}"]`);
    if (onCreateTemplate) onCreateTemplate();
  };

  // A request from the survey panel can arrive before this render's
  // createTemplate exists, so the request effect reads the newest one here.
  // #1971: on Free a template can't be kept (Templates are Pro), so the empty
  // screen doesn't offer New template, which only toasted. It says so, offers
  // Upgrade where paid plans are on (never a price on the phone apps), and
  // the one first-day path Free has: a sample drawing to mark up.
  const freeTemplatesPrompt = templatesPlanLocked ? proLockPrompt('templates') : null;
  const showUpgrade = Boolean(freeTemplatesPrompt?.showUpgrade && isFeatureOn(PRO_LOCK_FLAG));
  const templatesEmptyState = freeTemplatesPrompt ? (
    <EmptyState
      icon="template"
      line={freeTemplatesPrompt.showUpgrade ? 'Templates are part of Pro' : freeTemplatesPrompt.message}
      description="A survey starts from a template. On Free you can still mark up drawings."
      actionLabel={showUpgrade ? freeTemplatesPrompt.upgradeLabel : undefined}
      actionIcon={null}
      onAction={showUpgrade ? startProCheckout : undefined}
      {...(onDropFiles ? { secondaryLabel: <BusyLabel busy={sampleBusy} doing="Opening sample…">Try a sample drawing</BusyLabel>, onSecondary: trySample } : {})}
    />
  ) : (
    <EmptyState
      icon="template"
      line="No templates yet"
      description="Create a template to define your survey structure."
      actionLabel="New template"
      onAction={createTemplate}
    />
  );
  const createTemplateRef = useRef(null);
  createTemplateRef.current = createTemplate;

  const reorderTemplates = (activeId, overId) => {
    if (!activeId || !overId || activeId === overId) return;
    setRich((prev) => {
      const next = moveItemById(prev, activeId, overId);
      if (next !== prev) saveTemplateOrderPreference(user, next.map((template) => template.id));
      return next === prev ? prev : next;
    });
  };
  const deleteTemplates = async (ids) => {
    /* KAL-432: templates archive like everything else. The hub owns the
       confirmation and the archive call; we only drop the rows locally once it
       reports success, so a cancel leaves the list exactly as it was.
       Deliberately NOT routed through the bundle save below: that path infers a
       deletion from the list shrinking and issues a permanent delete, which is
       the behaviour this replaces.
       UX: the hub reports WHICH templates reached Archive, and only those leave
       the list. A template that could not be archived stays visible (the hub
       explains why) — dropping it here would hide a template that still exists,
       and the next bundle save would then read that as a deletion. */
    if (onArchiveTemplates) {
      /* Names travel with the ids: a template that was never saved to the
         cloud is unknown to the hub's own list, and the error it shows has to
         be able to say which template it means. */
      const selection = Array.from(ids).map((id) => ({
        id,
        name: rich.find((t) => t.id === id)?.name || null,
      }));
      const archived = await onArchiveTemplates(selection);
      if (archived === false) return;
      const done = Array.isArray(archived) ? new Set(archived) : ids;
      if (done.size === 0) return;
      setRich((prev) => prev.filter((t) => !done.has(t.id)));
      /* Archived by the hub, so gone from the saved set too — the list
         shrinking must not read as an unsaved change. */
      setBaseline((prev) => {
        const nextBaseline = { ...prev };
        done.forEach((id) => { delete nextBaseline[id]; });
        return nextBaseline;
      });
      return;
    }
    /* Signed-out / local-only fallback keeps the original bundle-save delete.
       BL-23: the save call lives OUTSIDE the setRich updater (updaters must
       stay pure — StrictMode double-invokes them, which would double the
       save). A delete IS an edit: markEdited() keeps dirty=true while the
       save is in flight so a background refetch can't full-reload and
       transiently resurrect the deleted templates; the revision captured
       after the bump gates the dirty clear/restore so a newer edit is never
       exposed to a reload wipe by this promise settling. */
    const next = rich.filter((t) => !ids.has(t.id));
    markEdited();
    setRich(next);
    const savedBaseline = fingerprintOf(next);
    if (onSaveTemplates) {
      const rev = editRevisionRef.current;
      const req = ++saveReqSeqRef.current;
      dispatchTemplatesSave(next.map(richToTemplate))
        .then(() => {
          if (saveReqSeqRef.current === req) setBaseline(savedBaseline);
          if (editRevisionRef.current === rev && saveReqSeqRef.current === req) {
            setDirty(false);
            setPersistenceError('');
          }
        })
        .catch((err) => {
          console.error('Failed to delete templates', err);
          if (editRevisionRef.current === rev && saveReqSeqRef.current === req) {
            setDirty(true);
            setPersistenceError(templateSaveErrorText(err));
          }
        });
    } else {
      setDirty(false);
      setBaseline(savedBaseline);
    }
  };

  /* --- module-level --- */
  const addModule = () => {
    if (!tpl) return;
    const existing = orderedMods.map((m) => m.name);
    let n = 1, name;
    do { name = `Module ${n++}`; } while (existing.includes(name));
    /* Mint the id OUTSIDE the updater: rename mode is keyed by it, and the
       updater stays deterministic under StrictMode double-invoke. */
    const id = newId('m');
    mutateTpl(tpl.id, (t) => ({ ...t, modules: [...t.modules, { id, name, categories: [] }] }));
    /* Focus + open the brand-new tab and drop it straight into rename mode. */
    const newIndex = orderedMods.length;
    // From the Edit modules dialog the name to type in is the dialog's own row:
    // the tab is behind it.
    if (modEdit) setModSearch('');
    setTimeout(() => { setOpenMod(newIndex); setOpenCat(-1); if (!modEdit) setModRename(id); }, 0);
    if (modEdit) focusVisibleInput(`input[data-module-name-id="${id}"]`);
  };
  /* Commits by module ID at blur time — the module list may have been
     rebuilt/reordered since the rename input opened; a missing id is a
     no-op, never a rename of a different module. */
  const renameModule = (id, name) => {
    const v = name.trim();
    if (!v || !tpl) { setModRename(null); return; }
    // Same name (a double-click and click away): nothing to save.
    if (!tpl.modules.some((m) => m.id === id && m.name !== v)) { setModRename(null); return; }
    mutateTpl(tpl.id, (t) => {
      const modules = t.modules.map((m) => (
        m.id === id && m.name !== v ? { ...m, name: v } : m
      ));
      return { ...t, modules };
    });
    setModRename(null);
  };
  const reorderMods = (from, to) => {
    if (from === to || from == null || to == null || !tpl) return;
    mutateTpl(tpl.id, (t) => {
      const modules = t.modules.slice();
      const [moved] = modules.splice(from, 1);
      modules.splice(to, 0, moved);
      return { ...t, modules };
    });
    if (openMod === from) setOpenMod(to);
    else if (from < openMod && to >= openMod) setOpenMod(openMod - 1);
    else if (from > openMod && to <= openMod) setOpenMod(openMod + 1);
  };
  /* Bulk delete/duplicate take module IDS, resolved against the template's
     CURRENT modules at action time. Zero matches bail BEFORE mutateTpl —
     a no-op action must never mark the editor dirty (post-BL-23, a spurious
     dirty would block reloads). Stale ids are silently skipped. */
  const deleteModules = (ids) => {
    if (!tpl || !ids.size) return;
    if (pickByIds(tpl.modules, ids).length === 0) return;
    mutateTpl(tpl.id, (t) => ({ ...t, modules: removeByIds(t.modules, ids) }));
    setSelMods(new Set());
    if (ids.has(tpl.modules[openMod]?.id)) { setOpenMod(0); setOpenCat(-1); }
    else setOpenMod(openMod - countPickedBefore(tpl.modules, ids, openMod));
  };
  const duplicateModules = (ids) => {
    if (!tpl || !ids.size) return;
    if (pickByIds(tpl.modules, ids).length === 0) return;
    mutateTpl(tpl.id, (t) => {
      const taken = namesTaken(t.modules);
      return { ...t, modules: duplicateAfterByIds(t.modules, ids, (m) => ({
        ...m, id: newId('m'), name: copyNameFor(m.name, taken),
        categories: m.categories.map((c) => ({
          ...c, id: newId('c'),
          items: copyLines(c.items, () => newId('i')),
          ...(c.types?.length ? { types: c.types.map((type) => ({ ...type, id: newId('ct') })) } : {}),
        })),
      })) };
    });
    setOpenMod(openMod + countPickedBefore(tpl.modules, ids, openMod));
    setSelMods(new Set());
  };

  /* --- category-level (desktop scopes to open module; mobile can target any module) --- */
  const mutateModuleAt = (moduleIndex, fn, options) => {
    if (!tpl) return;
    mutateTpl(tpl.id, (t) => {
      const modules = t.modules.slice();
      if (!modules[moduleIndex]) return t;
      modules[moduleIndex] = fn(modules[moduleIndex]);
      return { ...t, modules };
    }, options);
  };
  const mutateOpenModule = (fn) => mutateModuleAt(openMod, fn);
  const addCategoryToModule = (moduleIndex) => {
    if (!tpl) return;
    const targetIndex = orderedMods[moduleIndex] ? moduleIndex : (orderedMods.length ? 0 : -1);
    const categoryId = newId('c');
    // "Edit template" in a drawing opens the phone sheet's state on a desktop
    // too, so ask which layout is on screen.
    const phone = mobileTemplateOpen && mobileLayoutActive();
    if (phone) {
      pendingCategoryFocusRef.current = categoryId;
      setTemplateContentSearch('');
    }

    /* A brand-new template can have no module yet. New Category must still
       produce a visible result, so seed its first module and category in the
       same edit instead of silently returning. */
    if (targetIndex < 0) {
      const existingModules = orderedMods.map((m) => m.name);
      let moduleNumber = 1, moduleName;
      do { moduleName = `Module ${moduleNumber++}`; } while (existingModules.includes(moduleName));
      const moduleId = newId('m');
      mutateTpl(tpl.id, (t) => ({
        ...t,
        modules: [...t.modules, {
          id: moduleId,
          name: moduleName,
          categories: [{ id: categoryId, name: 'Category 1', items: [] }],
        }],
      }));
      setOpenMod(orderedMods.length);
      setOpenCat(0);
      if (!phone) focusVisibleInput(`input[data-category-name-id="${categoryId}"]`);
      return;
    }

    const existing = (orderedMods[targetIndex].categories || []).map((c) => c.name);
    let n = 1, name;
    do { name = `Category ${n++}`; } while (existing.includes(name));
    mutateModuleAt(targetIndex, (m) => ({
      ...m,
      categories: [...(m.categories || []), { id: categoryId, name, items: [] }],
    }));
    /* Open the new category so its (empty) checklist is immediately visible. */
    setOpenMod(targetIndex);
    setTimeout(() => setOpenCat((orderedMods[targetIndex].categories || []).length), 0);
    if (!phone) focusVisibleInput(`input[data-category-name-id="${categoryId}"]`);
  };
  const addCategory = () => addCategoryToModule(openMod);
  const renameCategoryInModule = (moduleIndex, ci, name) => {
    const v = name.trim();
    if (!v) return;
    if (tpl?.modules?.[moduleIndex]?.categories?.[ci]?.name === v) return;
    mutateModuleAt(moduleIndex, (m) => {
      const categories = m.categories.slice();
      if (categories[ci] && categories[ci].name !== v) categories[ci] = { ...categories[ci], name: v };
      return { ...m, categories };
    });
  };
  const renameCategory = (ci, name) => renameCategoryInModule(openMod, ci, name);
  const deleteCategories = (ids) => {
    if (!ids.size) return;
    const categories = orderedMods[openMod]?.categories || [];
    mutateOpenModule((m) => ({ ...m, categories: m.categories.filter((c) => !ids.has(c.id)) }));
    setSelCats(new Set());
    if (ids.has(categories[openCat]?.id)) setOpenCat(-1);
    else setOpenCat(openCat - countPickedBefore(categories, ids, openCat));
  };
  const duplicateCategories = (ids) => {
    if (!ids.size) return;
    setOpenCat(openCat + countPickedBefore(orderedMods[openMod]?.categories, ids, openCat));
    mutateOpenModule((m) => {
      const out = [];
      const taken = namesTaken(m.categories);
      m.categories.forEach((c) => {
        out.push(c);
        if (ids.has(c.id)) {
          out.push({
            ...c, id: newId('c'), name: copyNameFor(c.name, taken),
            items: copyLines(c.items, () => newId('i')),
            ...(c.types?.length ? { types: c.types.map((type) => ({ ...type, id: newId('ct') })) } : {}),
          });
        }
      });
      return { ...m, categories: out };
    });
    setSelCats(new Set());
  };
  const reorderCategoriesInModule = (moduleIndex, activeId, overId) => {
    if (!activeId || !overId || activeId === overId) return;
    const categories = orderedMods[moduleIndex]?.categories || [];
    const from = categories.findIndex((category) => category.id === activeId);
    const to = categories.findIndex((category) => category.id === overId);
    if (moveItemById(categories, activeId, overId) === categories) return;   // dropped where it was

    mutateModuleAt(moduleIndex, (module) => {
      const nextCategories = moveItemById(module.categories || [], activeId, overId);
      return nextCategories === module.categories ? module : { ...module, categories: nextCategories };
    });

    if (openMod === moduleIndex) {
      if (openCat === from) setOpenCat(to);
      else if (from < openCat && to >= openCat) setOpenCat(openCat - 1);
      else if (from > openCat && to <= openCat) setOpenCat(openCat + 1);
    }
  };
  const reorderCategories = (activeId, overId) => reorderCategoriesInModule(openMod, activeId, overId);

  /* --- checklist-item-level (scoped to a category in the open module) --- */
  const mutateCategoryInModule = (moduleIndex, ci, fn, options) => {
    mutateModuleAt(moduleIndex, (m) => {
      const categories = m.categories.slice();
      if (!categories[ci]) return m;
      categories[ci] = fn(categories[ci]);
      return { ...m, categories };
    }, options);
  };
  const mutateCategory = (ci, fn) => mutateCategoryInModule(openMod, ci, fn);
  /* Category Types (KAL-618). The row checks the name first (no blank, no
     repeat), so these only write. */
  const addCategoryType = (ci, name) => mutateCategory(ci, (c) => ({
    ...c,
    types: [...(c.types || []), { id: newId('ct'), name: normalizeEntryName(name) }],
  }));
  const removeCategoryType = (ci, typeId) => mutateCategory(ci, (c) => {
    const types = (c.types || []).filter((type) => type.id !== typeId);
    const { types: _dropped, ...rest } = c;
    return types.length ? { ...c, types } : rest;
  });
  /* Ids of the blank placeholder rows THIS session added and the user has not
     typed into yet. Two rules hang off this set (owner 2026-09-22): walking away
     from such a row deletes it silently, and neither adding nor deleting it
     raises the Save bar. A blank row that arrived from the backend is not in the
     set, so it keeps the old behaviour and its removal is a real edit. */
  /* (freshBlankItemsRef is declared with the colour maps, above.) */
  const isFreshBlankItem = (itemId) => freshBlankItemsRef.current.has(itemId);
  /* Put the caret in a checklist row by id. The fresh blank row MUST be focused
     the moment it appears: the only thing that dismisses it is losing focus
     (blur) or Escape, and a row nobody ever focused can never fire either — that
     is how blank rows used to survive Escape, a click on the page and a click on
     the sidebar alike. */
  const focusChecklistItem = (itemId) => {
    if (typeof document === 'undefined') return;
    const focusNow = () => {
      /* The desktop tree and the phone tree are BOTH in the DOM — one of them is
         just hidden by CSS — so every row exists twice under the same id. Focus
         the copy the user can actually see; focusing the hidden one is a silent
         no-op that leaves the blank row undismissable. */
      const el = [...document.querySelectorAll(`input[data-checklist-item-id="${itemId}"]`)]
        .find((candidate) => candidate.offsetParent !== null);
      el?.focus();
      return Boolean(el);
    };
    if (!focusNow() && typeof requestAnimationFrame === 'function') requestAnimationFrame(focusNow);
  };
  // UX 2026-09-22 (owner): "I should not be allowed to add an infinite amount
  // of empty checklist items." One blank row per category at a time: if the
  // category already holds an empty item, Add does not add another - it puts
  // the cursor in the blank row that is already there.
  const addItemToModule = (moduleIndex, ci, { after = null } = {}) => {
    const current = tpl?.modules?.[moduleIndex]?.categories?.[ci];
    // `after` is the line Enter just committed: this render still sees it blank.
    const blank = (current?.items || []).find((item) => item.id !== after && !String(item?.text || '').trim());
    if (blank) { focusChecklistItem(blank.id); return; }
    const id = newId('i');
    freshBlankItemsRef.current.add(id);
    // Drawn before the focus below: a frame later, a fast typist's first letter
    // after Enter went nowhere ("ested"), and a phone's keyboard shut and
    // opened again between lines.
    flushSync(() => mutateCategoryInModule(moduleIndex, ci, (c) => {
      const items = c.items.slice();
      const at = after ? items.findIndex((item) => item.id === after) : -1;
      items.splice(at >= 0 ? at + 1 : items.length, 0, { id, text: '' });
      return { ...c, items };
    }, { quiet: true }));
    focusChecklistItem(id);
  };
  const addItem = (ci, options) => addItemToModule(openMod, ci, options);
  /* A press on Add takes the focus from the empty line, which removes it and
     moves the button from under the pointer: the click was lost and no line
     was left to type in. Keep the caret in the empty line instead. */
  const keepBlankLine = (e) => {
    const line = document.activeElement;
    if (line?.dataset?.checklistItemId && isBlank(line.value)) e.preventDefault();
  };
  /* Enter on a line with text saves it and opens a new line under it, so a
     checklist is typed in one go; Enter on an empty new line ends the list
     (the blank line goes away on blur). */
  const checklistEnter = (e, ci, itemId) => {
    const input = e.currentTarget;
    // Moving the caret to the new line blurs this one, which saves it.
    if (!isBlank(input.value)) addItem(ci, { after: itemId });
    if (document.activeElement === input) input.blur();
  };
  const renameItemInModule = (moduleIndex, ci, itemId, text) => {
    const current = tpl?.modules?.[moduleIndex]?.categories?.[ci]?.items?.find((it) => it.id === itemId);
    if (current && current.text === text) return;   // unchanged: nothing to save
    // Real text: the row has graduated from placeholder to content, so it loses
    // the silent-discard exemption and this edit does raise the Save bar.
    freshBlankItemsRef.current.delete(itemId);
    mutateCategoryInModule(moduleIndex, ci, (c) => ({
      ...c, items: c.items.map((it) => (it.id === itemId ? { ...it, text } : it)),
    }));
  };
  const renameItem = (ci, itemId, text) => renameItemInModule(openMod, ci, itemId, text);
  /* Typed answer kinds (nightly 'custom-answers'). Answers already given
     keep their text; only how the card asks for the next one changes.
     `fields` is the item's whole answer settings ({} for pick-one). */
  // Nightly, hidden 'conditional-lines': `showIf` is { itemId, value } or null.
  const setItemShowIf = (ci, itemId, showIf) => mutateCategoryInModule(openMod, ci, (c) => ({
    ...c,
    items: c.items.map((it) => {
      if (it.id !== itemId) return it;
      const { showIf: _old, ...rest } = it;
      return showIf ? { ...rest, showIf } : rest;
    }),
  }));
  const lineAnswersOf = (t) => (line) => (checklistItemKind(line) === 'many' ? manyOptionsOf(line) : (ownAnswerSetOf(t) || DEFAULT_ANSWER_SET));
  const setItemKind = (ci, itemId, fields) => mutateCategoryInModule(openMod, ci, (c) => ({
    ...c,
    items: c.items.map((it) => {
      if (it.id !== itemId) return it;
      const rest = Object.fromEntries(Object.entries(it).filter(([k]) => !ITEM_ANSWER_KEYS.includes(k)));
      return { ...rest, ...itemAnswerFields(fields) };
    }),
  }));

  /* UX (KAL-69): required-row commit rules, shared by the desktop and mobile
     copies of the checklist and entity rows so they can never drift apart.

     A blank value NEVER commits — before this, blurring an empty checklist item
     wrote `text: ''` straight into the template and saved it, so a stray Tab
     silently emptied a row.

     Which of the two blank outcomes applies depends on whether the row already
     holds a value, and the distinction matters:
       - EXISTING row blanked -> quiet restore, no shake. Clearing a row must
         never be a back-door delete; the row's delete button is the only way.
       - FRESH blank row -> visible refusal (shake + hint), row stays open so
         the user can just type. Escape removes it outright. */
  const CHECKLIST_BLANK_HINT = "Can't be empty — type something or hit Esc to cancel.";

  /* UX 2026-08-19 (KAL-69): checklist items are capped at 100 characters.
     Why 100: the desktop editor's item input is 624px wide at 13px Helvetica,
     which holds roughly 110 characters of ordinary sentence text (81 at the
     worst-case average glyph width) before the text starts scrolling out of
     view inside the field. A real checklist question — "Verify fire alarm
     speaker coverage in the east corridor stairwell" is 65 — sits well under
     that, so 100 never truncates a realistic item, while still stopping
     someone from pasting a paragraph into a one-line row that then reads as
     an unreadable sliver in the Survey rail.

     A silently swallowed keystroke reads as a broken field, so hitting the cap
     REFUSES VISIBLY using the same one-shot shake + self-clearing hint the
     blank-row rule already uses (components/requiredInput.js). Same treatment,
     same vocabulary — the user learns one "not that, try again" signal. */
  const CHECKLIST_ITEM_MAX_LENGTH = 100;
  const CHECKLIST_LIMIT_HINT = `That's the ${CHECKLIST_ITEM_MAX_LENGTH}-character limit for a checklist item.`;

  // Fires on the keystroke the browser is about to drop because maxLength is
  // already reached. Only for keys that would actually insert a character —
  // arrows, Backspace, Tab, Escape and any shortcut chord must stay silent.
  const flagChecklistLimitIfFull = (e) => {
    const el = e.currentTarget;
    if (e.key.length !== 1 || e.metaKey || e.ctrlKey || e.altKey) return;
    if (el.selectionStart !== el.selectionEnd) return;   // typing over a selection replaces, not grows
    if (el.value.length < CHECKLIST_ITEM_MAX_LENGTH) return;
    flagRequiredInput(el, CHECKLIST_LIMIT_HINT);
  };
  const ENTITY_BLANK_HINT = "Can't be empty — type a name or remove the row.";

  const commitRequiredRow = (el, previousValue, hint, commit, onDiscardFresh) => {
    if (isBlank(el.value)) {
      if (previousValue) el.value = previousValue;      // existing row: quiet revert
      // Fresh blank row: owner 2026-09-22 - "if I click in an empty input
      // field and then click outside of it, it should just get dismissed",
      // no red hint. Rows that pass onDiscardFresh vanish as if never added;
      // the others (entities) keep the visible refusal.
      else if (onDiscardFresh) onDiscardFresh();
      else flagRequiredInput(el, hint);
      return;
    }
    commit(el.value.trim());
  };
  const reorderItemsInModule = (moduleIndex, ci, activeId, overId) => {
    if (!activeId || !overId || activeId === overId) return;
    const currentItems = (tpl?.modules?.[moduleIndex]?.categories?.[ci]?.items || []).filter(isActiveChecklistItem);
    if (moveItemById(currentItems, activeId, overId) === currentItems) return;   // dropped where it was
    mutateCategoryInModule(moduleIndex, ci, (c) => {
      const activeItems = (c.items || []).filter(isActiveChecklistItem);
      const archivedItems = (c.items || []).filter(isArchivedChecklistItem);
      const nextActiveItems = moveItemById(activeItems, activeId, overId);
      return nextActiveItems === activeItems ? c : { ...c, items: [...nextActiveItems, ...archivedItems] };
    });
  };
  const reorderItems = (ci, activeId, overId) => reorderItemsInModule(openMod, ci, activeId, overId);

  /* Hard-delete an item from the rich tree. Used when the item has zero
     marker references, or as the resolved action from the archive modal's
     "Permanently delete" path (currently unused — the modal only offers
     Cancel / Archive). */
  const hardDeleteItemInModule = (moduleIndex, ci, itemId, options) => mutateCategoryInModule(moduleIndex, ci, (c) => ({
    ...c, items: c.items.filter((it) => it.id !== itemId),
  }), options);
  const hardDeleteItem = (ci, itemId) => hardDeleteItemInModule(openMod, ci, itemId);
  /* The "walked away from a blank row" exit. Owner 2026-09-22: "if I click in an
     empty input field and then I click outside of it, it should just get
     dismissed ... act like it was never created" — so for a row this session
     added, removing it is quiet and leaves no Save bar behind. */
  const discardFreshItem = (ci, itemId) => {
    const fresh = isFreshBlankItem(itemId);
    freshBlankItemsRef.current.delete(itemId);
    hardDeleteItemInModule(openMod, ci, itemId, fresh ? { quiet: true } : undefined);
  };

  /* Mark an item as archived in the rich tree. The marker UI keeps showing
     its responses under an "Archived" section using lastKnownLabel. */
  const archiveItemInModule = (moduleIndex, ci, itemId) => mutateCategoryInModule(moduleIndex, ci, (c) => ({
    ...c,
    items: c.items.map((it) => (it.id === itemId ? archiveChecklistItem(it) : it)),
  }));
  const archiveItem = (ci, itemId) => archiveItemInModule(openMod, ci, itemId);

  const deleteItemInModule = async (moduleIndex, ci, itemId) => {
    const cat = (orderedMods[moduleIndex]?.categories || [])[ci];
    const item = cat?.items?.find((x) => x.id === itemId);
    if (!item) return;
    /* If the item is already archived, "×" just removes it permanently —
       responses keyed under it become true orphans, but the user explicitly
       asked. We still respect the host's reported usage count to be safe. */
    let usage = 0;
    let trouble = null;
    if (typeof getChecklistItemUsageCount === 'function') {
      try {
        usage = await getChecklistItemUsageCount(itemId);
      } catch (err) {
        console.warn('[ChecklistArchive] usage probe failed:', err);
        usage = null;
        trouble = err;
      }
      if (!Number.isSafeInteger(usage) || usage < 0) {
        showToast(failureWords('Couldn’t check for saved answers. The item is still here', trouble, { alwaysSay: true }), 'warn');
        return;
      }
    }
    if (usage > 0 && !item.archived) {
      setArchiveConfirm({
        moduleIndex,
        categoryIndex: ci,
        itemId,
        label: item.text || item.lastKnownLabel || 'this item',
        usage,
      });
      return;
    }
    hardDeleteItemInModule(moduleIndex, ci, itemId);
  };
  const deleteItem = (ci, itemId) => deleteItemInModule(openMod, ci, itemId);

  /* Owner 2026-10-27: slide a row left for its actions - the same handlers
     as the row's ⋮ menu, in the select-mode order. Share is left off the
     category and entity rows (it shares the whole template, which the
     template row already offers). */
  const templateSwipeActions = (t) => buildSwipeActions({
    onDuplicate: () => duplicateTemplates(new Set([t.id])),
    onShare: onShare ? () => onShare(t) : undefined,
    onDelete: () => deleteTemplates(new Set([t.id])),
    can: { delete: t.sharedFrom ? 'A template shared with you can only be archived by its owner' : true },
  });
  const categorySwipeActions = (cat) => buildSwipeActions({
    onDuplicate: () => duplicateCategories(new Set([cat.id])),
    onMove: () => { setSelCats(new Set([cat.id])); setMoveModal({ count: 1, kind: 'category', mode: 'move', name: cat.name }); },
    onCopy: () => { setSelCats(new Set([cat.id])); setMoveModal({ count: 1, kind: 'category', mode: 'copy', name: cat.name }); },
    onDelete: () => deleteCategories(new Set([cat.id])),
  });
  const entitySwipeActions = (ent) => buildSwipeActions({
    onDuplicate: () => duplicateEntities(new Set([ent.id])),
    onMove: () => { setSelEntities(new Set([ent.id])); setMoveModal({ count: 1, kind: 'entity', mode: 'move', name: ent.role }); },
    onCopy: () => { setSelEntities(new Set([ent.id])); setMoveModal({ count: 1, kind: 'entity', mode: 'copy', name: ent.role }); },
    onDelete: () => deleteEntities(new Set([ent.id])),
  });

  /* --- entity-level --- */
  const addEntity = () => {
    if (!tpl) return;
    setEntitySearch('');
    const existing = tpl.roster.map((r) => r.role);
    let n = 1, role;
    do { role = `Entity ${n++}`; } while (existing.includes(role));
    const color = ENTITY_COLORS[tpl.roster.length % ENTITY_COLORS.length];
    const id = newId('e');
    mutateTpl(tpl.id, (t) => ({ ...t, roster: [...t.roster, { id, role, color }] }));
    /* Open the new entity's colour picker so it reads as "freshly added". */
    setTimeout(() => setOpenColor(id), 0);
    // Named at once by typing, like a new Module or Category.
    if (!mobileLayoutActive()) focusVisibleInput(`input[data-entity-name-id="${id}"]`);
  };
  // "Add Complete" under the Auto-mark switch: a green Complete entity.
  const addCompleteEntity = () => {
    if (!tpl || findCompleteEntity(tpl.roster)) return;
    setEntitySearch('');
    mutateTpl(tpl.id, (t) => ({ ...t, roster: [...t.roster, { id: newId('e'), role: 'Complete', color: ENTITY_COLORS[3] }] }));
  };
  const renameEntity = (eid, role) => {
    const v = role.trim();
    if (!v || !tpl) return;
    if (tpl.roster.some((r) => r.id === eid && r.role === v)) return;   // unchanged
    mutateTpl(tpl.id, (t) => ({
      ...t, roster: t.roster.map((r) => (r.id === eid ? (r.role === v ? r : { ...r, role: v }) : r)),
    }));
  };
  const setEntityColor = (eid, color) => {
    if (!tpl) return;
    if (tpl.roster.some((r) => r.id === eid && r.color === color)) return;   // unchanged
    mutateTpl(tpl.id, (t) => ({
      ...t, roster: t.roster.map((r) => (r.id === eid ? { ...r, color } : r)),
    }));
  };
  const deleteEntities = (ids) => {
    if (!tpl || !ids.size) return;
    mutateTpl(tpl.id, (t) => ({ ...t, roster: t.roster.filter((r) => !ids.has(r.id)) }));
    setSelEntities(new Set());
  };
  const duplicateEntities = (ids) => {
    if (!tpl || !ids.size) return;
    const clonesBySource = new Map();
    const clonedEntities = [];
    const taken = namesTaken(tpl.roster, 'role');
    tpl.roster.forEach((entity) => {
      if (!ids.has(entity.id)) return;
      const id = newId('e');
      const style = liveEntityStyle(entity);
      const clone = { ...entity, ...style, id, role: copyNameFor(entity.role, taken) };
      clonesBySource.set(entity.id, clone);
      clonedEntities.push({ id, style });
    });
    mutateTpl(tpl.id, (t) => {
      const out = [];
      t.roster.forEach((r) => {
        out.push(r);
        const clone = clonesBySource.get(r.id);
        if (clone) out.push(clone);
      });
      return { ...t, roster: out };
    });
    seedClonedEntityStyles(clonedEntities);
    setSelEntities(new Set());
  };
  const reorderEntities = (activeId, overId) => {
    if (!activeId || !overId || activeId === overId || !tpl) return;
    if (moveItemById(tpl.roster || [], activeId, overId) === tpl.roster) return;   // dropped where it was
    mutateTpl(tpl.id, (t) => {
      const nextRoster = moveItemById(t.roster || [], activeId, overId);
      return nextRoster === t.roster ? t : { ...t, roster: nextRoster };
    });
  };

  /* Resolve an entity's fill + border for its identifier swatch (left template
     list AND right entities panel). The swatch shows the colour at FULL
     strength — a Drawboard-style solid chip — so entities stay easy to tell
     apart; the picked opacity still drives the actual PDF annotation, it just
     isn't baked into the tiny dot (35% on white reads as a washed-out pastel).
     Border honours "Match Fill" — when on, it equals the fill colour. */
  const entitySwatch = (r) => {
    const color = roleColors[r.id]?.color || r.color || '#8c8c8a';
    const border = matchFill[r.id]
      ? color
      : ((borderColors[r.id] || {}).color || color);
    return { fill: color, border };
  };

  /* Map the editor's working copy back to the persisted template shape.
     Entity colours pull from the live picker maps so opacity + border
     refinements round-trip; structural ids/names come straight from `rich`.
     The original row is spread first to preserve fields the editor doesn't
     touch (visibility, createdAt, supabaseId, etc.). */
  const exportTemplate = (r, maps) => {
    const { roleColors, borderColors, matchFill } = maps;
    const original = (templates || []).find((t) => t.id === r.id) || {};
    const mods = r.modules.map((m) => ({
      id: m.id,
      name: m.name,
      categories: m.categories.map((c) => ({
        id: c.id,
        name: c.name,
        ...(c.libraryEntryId ? { libraryEntryId: c.libraryEntryId } : {}),
        ...(c.types?.length ? { types: c.types } : {}),
        checklist: c.items.map((it) => {
          /* Persist archived metadata so KAL-44 archive survives save/reload.
             Active items round-trip the simple shape unchanged. */
          const out = { id: it.id, text: it.text };
          Object.assign(out, itemAnswerFields(it));
          if (showIfOf(it)) out.showIf = showIfOf(it);
          if (it.archived === true) {
            out.archived = true;
            if (typeof it.archivedAt === 'string') out.archivedAt = it.archivedAt;
            if (typeof it.lastKnownLabel === 'string' && it.lastKnownLabel) {
              out.lastKnownLabel = it.lastKnownLabel;
            } else if (it.text) {
              out.lastKnownLabel = it.text;
            }
          }
          return out;
        }),
      })),
    }));
    const { exportKitId: _oldKit, ownExportKit: _oldOwnKit, reportKitId: _oldReport, answerSet: _oldAnswers, autoComplete: _oldAuto, smartFillShapes: _oldShapes, ...originalRest } = original;
    // Smart fill shapes: the live list (a drawing may have added one since this
    // editor opened) minus the ones removed here. A template not saved yet (a
    // duplicate) has no live row, so it keeps the shapes it was made with.
    const removedShapes = new Set(r.removedSmartFillShapeIds || []);
    const liveShapes = (original.id ? _oldShapes : r.smartFillShapes) || [];
    const shapes = (Array.isArray(liveShapes) ? liveShapes : []).filter((shape) => !removedShapes.has(shape?.id));
    return {
      ...originalRest,
      ...(shapes.length ? { smartFillShapes: shapes } : {}),
      // Excel layout; unset means the standard export.
      ...(r.exportKitId ? { exportKitId: r.exportKitId } : {}),
      // Your own Excel layout's copy, so teammates export in it too.
      ...(r.exportKitId && r.ownExportKit ? { ownExportKit: r.ownExportKit } : {}),
      // Report layout (nightly 'survey-report'); unset means the full report.
      ...(r.reportKitId ? { reportKitId: r.reportKitId } : {}),
      // Checklist answers; unset means Y / N / N/A.
      ...(r.answerSet ? { answerSet: r.answerSet.map((a) => ({ value: a.value, tone: a.tone, ...(a.means ? { means: a.means } : {}) })) } : {}),
      // Auto-mark as Complete; unset means on.
      ...(r.autoComplete === false ? { autoComplete: false } : {}),
      id: r.id,
      name: r.name,
      modules: mods,
      spaces: mods,
      entities: r.roster.map((e) => {
        const fillColor = roleColors[e.id]?.color || e.color || '#8c8c8a';
        const fillOpacity = roleColors[e.id]?.opacity ?? e.opacity ?? 0.35;
        const mf = Object.prototype.hasOwnProperty.call(matchFill, e.id)
          ? !!matchFill[e.id]
          : !!e.matchFill;
        const bd = mf
          ? { color: fillColor, opacity: fillOpacity }
          : (borderColors[e.id] || {
            color: e.borderColor || fillColor,
            opacity: e.borderOpacity ?? fillOpacity,
          });
        return {
          id: e.id,
          name: e.role,
          color: fillColor,
          opacity: fillOpacity,
          borderColor: bd.color,
          borderOpacity: bd.opacity,
          matchFill: mf,
        };
      }),
      updatedAt: new Date().toISOString(),
    };
  };
  const richToTemplate = (r) => exportTemplate(r, { roleColors, borderColors, matchFill });
  exportTemplateRef.current = exportTemplate;

  /* `snapshot` lets a caller persist a list it just derived (Save committing a
     pending title rename) instead of the `rich` this render closed over, which
     would still hold the old name. Anything else passes nothing. It is never
     wired straight to onClick — a click event must not land here as a list. */
  const handleSaveTemplates = (snapshot) => {
    const payload = Array.isArray(snapshot) ? snapshot : rich;
    /* BL-23: dirty clears only when the save RESOLVES (the host now rethrows
       persistence failures), and only if no newer edit happened while it was
       in flight — an older promise settling must not clear dirty over newer
       unsaved edits (then-branch) or re-dirty an editor whose newer save
       already succeeded (catch-branch). On failure the edits and the Save bar
       survive, so the user can retry. */
    /* The saved copy becomes the baseline once it lands, so a newer edit that
       puts a field back the way it was before this save still counts. */
    const savedBaseline = fingerprintOf(payload);
    if (!onSaveTemplates) { setDirty(false); setBaseline(savedBaseline); return; }
    const rev = editRevisionRef.current;
    const req = ++saveReqSeqRef.current;
    /* A template shared with me saves to its own row, and only when it really
       changed (shared templates, owner 2026-10-07); my own templates always
       go as one whole list. */
    const currentPrints = fingerprintOf(payload);
    const toSave = payload.filter((r) => !r.sharedFrom || !baseline || baseline[r.id] !== currentPrints[r.id]);
    /* On this device until the save lands, so a quit or another tab with no
       connection never loses the edits (templatesDraft.js). */
    const draftId = writeTemplatesDraft(user?.id, {
      rich: payload, roleColors, borderColors, matchFill, baseline, bases: editBasesRef.current,
    });
    setSavingRev(rev);
    dispatchTemplatesSave(toSave.map(richToTemplate))
      .then(() => {
        clearTemplatesDraft(user?.id, draftId);
        if (saveReqSeqRef.current === req) setBaseline(savedBaseline);
        if (editRevisionRef.current === rev && saveReqSeqRef.current === req) {
          setDirty(false);
          setPersistenceError('');
        }
      })
      .catch((err) => {
        console.error('Failed to save templates', err);
        if (editRevisionRef.current === rev && saveReqSeqRef.current === req) {
          setDirty(true);
          setPersistenceError(templateSaveErrorText(err));
        }
      })
      .finally(() => { if (saveReqSeqRef.current === req) setSavingRev(null); });
  };
  const handleCancelEdits = async () => {
    /* BL-23: invalidate any in-flight save/delete so its later settlement
       can't re-dirty (or re-clear) the editor the user just reset. */
    editRevisionRef.current += 1;
    setPersistenceError('');
    clearTemplatesDraft(user?.id);
    try {
      // A save already in flight may settle after Cancel is pressed. Wait for
      // it, then read the authoritative snapshot so Cancel can never restore a
      // stale pre-save prop over a backend write that just committed.
      if (onReloadTemplates) {
        await reloadTemplatesAfterPendingSave({
          pendingSave: saveChainRef.current,
          reload: onReloadTemplates,
          apply: applyAuthoritativeTemplates,
        });
      } else {
        await saveChainRef.current.catch(() => undefined);
        reloadFromProps();
      }
    } catch (error) {
      console.error('Failed to reload authoritative templates', error);
      setDirty(true);
      setPersistenceError('Could not reload templates. Your edits are still here; try Cancel again.');
    }
  };

  /* One Cancel / Save pair serves the whole editor, so a pending template-title
     draft raises the same pair and is committed or dropped by the same buttons.
     Save applies the title FIRST (renameTemplate bumps the edit revision
     synchronously) and then persists the post-rename snapshot, so the new name
     is in the payload and the save can still clear the Save bar. */
  const saveRowVisible = dirty || titleDirty;
  const handleSaveAll = () => { handleSaveTemplates(commitTitleDraft()); };
  /* KAL-461: edits are never dropped by leaving. Going to another tab or
     opening a document unmounts the editor, and iOS may close the app in the
     background - either way the unsaved working copy used to vanish. Leaving
     with the Save bar up now saves (the same as pressing Save); Cancel is
     still how you throw edits away. Autosave rather than an "unsaved
     changes" question: the edits were made on purpose, and a question at
     every tab switch would slow normal work. */
  const saveOnLeaveRef = useRef(null);
  saveOnLeaveRef.current = saveRowVisible ? handleSaveAll : null;
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onHide = () => { if (document.visibilityState === 'hidden') saveOnLeaveRef.current?.(); };
    document.addEventListener('visibilitychange', onHide);
    // A reload or a closed browser tab gives the save no time to finish, so
    // the edits were lost with no word. Start the save and let the browser
    // ask "Leave site?" so the person can stay until it lands.
    const onUnload = (event) => {
      if (!saveOnLeaveRef.current) return;
      saveOnLeaveRef.current();
      // The desktop app shows no "Leave site?" box: a cancelled unload would
      // only leave its window stuck open.
      if (isElectronApp()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onUnload);
      saveOnLeaveRef.current?.();
    };
  }, []);
  const handleCancelAll = async () => {
    cancelTitleDraft();
    if (dirty) await handleCancelEdits();
  };
  const saving = savingRev !== null && savingRev === editRevisionRef.current && !titleDirty;
  const saveRow = (className) => (saveRowVisible ? (
    <span className={className}>
      <button type="button" className="hub-btn" onClick={handleCancelAll}>Cancel</button>
      <button
        type="button"
        className="hub-btn hub-btn--primary"
        aria-busy={saving || undefined}
        disabled={saving}
        aria-label={saving ? 'Saving…' : undefined}
        style={saving ? { position: 'relative', cursor: 'progress' } : undefined}
        onClick={handleSaveAll}
      >
        {/* The word stays, unseen, so the button keeps its width. */}
        <span style={saving ? { visibility: 'hidden' } : undefined}>Save</span>
        {saving && (
          <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
            <Spinner size={14} color="var(--text-2)" />
          </span>
        )}
      </button>
    </span>
  ) : null);

  const mobileTemplateSelectRow = (
    <div className="templates-mobile-select-row mobile-header-select-row">
      <SectionIconButton
        action="select"
        label={tplEdit ? 'Done' : 'Select'}
        nothingToSelect={visibleTemplates.length === 0}
        active={tplEdit}
        className="mobile-header-select-button"
        onClick={() => { const next = !tplEdit; setTplEdit(next); if (!next) setSelTpls(new Set()); }}
      />
      {tplEdit && (() => {
        const visibleSelectedIds = new Set(visibleTemplates.filter((t) => selTpls.has(t.id)).map((t) => t.id));
        const visibleSelCount = visibleSelectedIds.size;
        const allSel = visibleSelCount === visibleTemplates.length && visibleTemplates.length > 0;
        return (
          <span className="documents-select-actions templates-mobile-select-actions mobile-header-select-actions">
            <SelectModeButtons
              phone
              count={visibleSelCount}
              allSelected={allSel}
              onToggleAll={() => {
                setSelTpls((prev) => {
                  const next = new Set(prev);
                  visibleTemplates.forEach((template) => {
                    if (allSel) next.delete(template.id);
                    else next.add(template.id);
                  });
                  return next;
                });
              }}
              onDuplicate={() => { duplicateTemplates(visibleSelectedIds); setSelTpls(new Set()); }}
              can={{ share: visibleSelCount > 1 ? 'Share one template at a time' : true }}
              onShare={() => { const first = visibleTemplates.find((t) => visibleSelectedIds.has(t.id)); if (first) onShare && onShare(first); }}
              onDelete={() => { deleteTemplates(visibleSelectedIds); setSelTpls(new Set()); }}
            />
          </span>
        );
      })()}
    </div>
  );
  // Said up front on Free, before anyone makes a change that can't be kept.
  // Desktop only: the phone header has no room (the subtitle row dissolves
  // into the title row there); New and Duplicate still say it on the phone.
  const planNote = <span data-templates-plan-note="" style={{ color: 'var(--text-3)' }}>Saving needs Pro</span>;
  // On Free trying again never works, also after a refresh brought the kept
  // edits back: it says the plan, with the way to it.
  const planRefused = Boolean(persistenceError) && (templatesPlanLocked || persistenceError === TEMPLATES_PRO_NOTE);
  const plans = planRefused ? seePlansAction() : null;
  const saveError = persistenceError ? (
    <>
      {planRefused ? TEMPLATES_PRO_NOTE : persistenceError}
      {plans ? <button type="button" className="templates-see-plans" onClick={plans.onClick}>{plans.label}</button> : null}
    </>
  ) : null;
  const subtitle = (
    <>
      {/* Owner 2026-09-22: the tagline is gone; when the template has unsaved
          edits, Cancel / Save sit right here in the subtitle row instead. */}
      <span className="templates-desktop-summary" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        <span><b>{visibleTemplates.length}</b> {visibleTemplates.length === 1 ? 'template' : 'templates'}</span>
        {templatesPlanLocked ? planNote : null}
        {saveRow('templates-desktop-save-row')}
        {/* Beside the Save it is about, so it covers nothing. */}
        {saveError ? <span role="alert" className="templates-save-error">{saveError}</span> : null}
      </span>
      <span className="templates-mobile-summary" style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
        <span className="templates-mobile-count" aria-live="polite">
          {!(mobileTemplateOpen && tpl) && tplEdit
            ? <><b>{visibleTemplates.filter((t) => selTpls.has(t.id)).length}</b> selected</>
            : <><b>{mobileTemplateOpen && tpl ? orderedMods.length : visibleTemplates.length}</b> {mobileTemplateOpen && tpl
              ? (orderedMods.length === 1 ? 'module' : 'modules')
              : (visibleTemplates.length === 1 ? 'template' : 'templates')}</>}
        </span>
        {!mobileTemplateOpen ? mobileTemplateSelectRow : null}
      </span>
    </>
  );
  const actions = (
    <>
      <div className="templates-mobile-search-actions hub-mobile-search-actions">
        {mobileTemplateOpen ? (
          <button
            type="button"
            className="templates-mobile-back-button"
            onClick={closeMobileTemplate}
          >
            {/* Owner 2026-10-02: back is chevronLeft, as everywhere else (it
                was a right arrow turned round by .templates-mobile-back-icon). */}
            <span style={{ display: 'inline-flex' }}><Icon name="chevronLeft" size={11} /></span>Templates
          </button>
        ) : null}
        <Search
          placeholder={mobileTemplateOpen ? 'Search template' : 'Search templates'}
          value={mobileTemplateOpen ? templateContentSearch : search}
          onChange={mobileTemplateOpen ? setTemplateContentSearch : setSearch}
          width="100%"
          dismissActionSelector={mobileTemplateOpen ? '[data-search-dismiss-action]' : ''}
        />
        {/* Cancel / Save take the gold action's place at the right end of this
            row while the open template has unsaved edits — the same slot "New
            template" holds on the list, so the header's one gold button never
            moves. */}
        {mobileTemplateOpen ? saveRow('templates-mobile-save-row') : null}
        {!mobileTemplateOpen ? (
          <button className="btn primary templates-mobile-create-button hub-mobile-primary-action" onClick={createTemplate}>
            <Icon name="plus" size={12} />New template
          </button>
        ) : null}
      </div>
      <div className="templates-desktop-search">
        <Search placeholder="Search templates" value={search} onChange={setSearch} />
      </div>
    </>
  );

  /* Categories shown for the open module. */
  const activeMod = orderedMods[openMod] || orderedMods[0] || { categories: [] };
  const visibleCats = activeMod.categories || [];
  const totalCategoryCount = orderedMods.reduce((sum, mod) => sum + ((mod.categories || []).length), 0);
  const templateQuery = templateContentSearch.trim().toLowerCase();
  const mobileVisibleCats = templateQuery
    ? visibleCats.filter((cat) => [
      cat.name,
      ...(cat.items || []).map((item) => item.text || item.lastKnownLabel),
    ].some((value) => String(value || '').toLowerCase().includes(templateQuery)))
    : visibleCats;
  // The template field sits behind the modal. Never filter the entity list
  // by a query the user can't see or clear from this sheet.
  const entityQuery = entitySearch.trim().toLowerCase();
  const mobileVisibleEntities = tpl
    ? (entityQuery
      ? tpl.roster.filter((entity) => String(entity.role || '').toLowerCase().includes(entityQuery))
      : tpl.roster)
    : [];

  // The dialog, toolbar and final transfer must use the same rows. Forget
  // hidden picks when searching or switching modules, even after clearing search.
  const selCats = useVisibleSelection(mobileVisibleCats, categoryPicks, setSelCats);
  const selEntities = useVisibleSelection(mobileVisibleEntities, entityPicks, setSelEntities);
  const moduleQuery = modSearch.trim().toLowerCase();
  const visibleMods = moduleQuery
    ? orderedMods.filter((mod) => (mod.name || '').toLowerCase().includes(moduleQuery))
    : orderedMods;
  const selMods = useVisibleSelection(visibleMods, modulePicks, setSelMods);

  /* New Category is an explicit action, not an ambiguous background tap.
     Reveal the new row even when a template filter was active, then focus its
     title so the result is immediate on a phone and never lands below the
     visible viewport unnoticed. */
  useEffect(() => {
    const categoryId = pendingCategoryFocusRef.current;
    if (!categoryId || !mobileTemplateOpen) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const input = Array.from(document.querySelectorAll(
        '.templates-mobile-detail input[data-mobile-category-id]',
      )).find((candidate) => candidate.dataset.mobileCategoryId === categoryId);
      if (!input) return;
      pendingCategoryFocusRef.current = null;
      input.scrollIntoView({ block: 'nearest' });
      input.focus({ preventScroll: true });
      input.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [mobileTemplateOpen, openCat, rich, templateContentSearch]);

  return (
    <>
    <HubShell
      tab="templates"
      onNav={onNav}
      title="Templates"
      subtitle={subtitle}
      // No templates at all: no search over nothing, and the page's one button is the empty page's (as Archive).
      actions={rich.length === 0 && !mobileTemplateOpen ? null : actions}
      userName={user?.name || user?.email?.split('@')[0] || 'You'}
      templatesLocked={templatesLocked}
      mobileSwipeSurfaceRef={mobileSwipeSurfaceRef}
    >
      <div className="ed-scope" style={{ width: 'auto', height: 'calc(100% - 65px)', position: 'relative', overflow: 'hidden' }}>
        {/* KAL-72: unified error-banner pattern (docs/ui/colors.md) — red is
            the accent edge, not the text colour. */}
        {saveError ? (
          <div role="alert" className="templates-mobile-save-error">
            {saveError}
          </div>
        ) : null}
        <div className="templates-editor-body" style={{ padding: '0 8px 8px 8px', height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {/* Three columns */}
        <div className={`templates-editor-grid${rich.length === 0 ? ' has-no-templates' : ''}`} style={{ display: 'grid', gridTemplateColumns: rich.length === 0 ? '260px 1fr' : '260px 1fr 268px', gap: 8, height: '100%' }}>

          {/* ---------- LEFT: Templates ---------- */}
          <aside style={{
            overflow: 'hidden', minWidth: 0, display: 'flex', flexDirection: 'column', height: '100%',
            background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10, padding: 8,
          }}>
            {/* Owner 2026-10-01: one header line - the page's one gold action
                on the left, the quiet Select on the right, and Done stays
                exactly where Select was, so nothing under the header moves.
                Owner 2026-10-28: the gold button stays in Select mode too; it
                sheds its noun ("New") so the select actions fit beside it. */}
            <div className="hub-section-head hub-panel-head">
              <button
                className={`hub-btn hub-btn--primary hub-new-btn${tplEdit ? ' is-compact' : ''}`}
                aria-label="New template"
                onClick={createTemplate}
              >
                <Icon name="plus" size={11} />New<span className="hub-new-btn__noun" aria-hidden="true">&nbsp;template</span>
              </button>
              <div className="hub-select-actions hub-section-actions">
                <SectionIconButton
                  action="select"
                  label={tplEdit ? 'Done' : 'Select'}
                  nothingToSelect={visibleTemplates.length === 0}
                  active={tplEdit}
                  onClick={() => { const next = !tplEdit; setTplEdit(next); if (!next) setSelTpls(new Set()); }}
                />
                {tplEdit && (
                  <>
                    {(() => {
                      const visibleSelectedIds = new Set(visibleTemplates.filter((t) => selTpls.has(t.id)).map((t) => t.id));
                      const visibleSelCount = visibleSelectedIds.size;
                      const allSel = visibleSelCount === visibleTemplates.length && visibleTemplates.length > 0;
                      return (
                        <SelectModeButtons
                          count={visibleSelCount}
                          allSelected={allSel}
                          onToggleAll={() => {
                            setSelTpls((prev) => {
                              const next = new Set(prev);
                              visibleTemplates.forEach((template) => {
                                if (allSel) next.delete(template.id);
                                else next.add(template.id);
                              });
                              return next;
                            });
                          }}
                          onDuplicate={() => { duplicateTemplates(visibleSelectedIds); setSelTpls(new Set()); }}
                          can={{ share: visibleSelCount > 1 ? 'Share one template at a time' : true }}
              onShare={() => { const first = visibleTemplates.find((t) => visibleSelectedIds.has(t.id)); if (first) onShare && onShare(first); }}
                          onDelete={() => { deleteTemplates(visibleSelectedIds); setSelTpls(new Set()); }}
                        />
                      );
                    })()}
                  </>
                )}
              </div>
            </div>
            <div ref={sideListRef} className="slim-scroll hub-side-list" style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minHeight: 0, overflow: 'auto', paddingRight: 4 }}>
              {/* Polish round 2 (2026-10-04): with no templates at all the
                  centre empty state already says "No templates yet", so the
                  list stays quiet (as on the phone); it still says when a
                  search matches nothing. */}
              {visibleTemplates.length === 0 && rich.length > 0 && (
                <div className="meta" style={{ padding: '20px 8px', fontSize: 12 }}>
                  No templates match your search.
                  <ClearSearch query={search} onClear={() => setSearch('')} />
                </div>
              )}
              <SortableRearrangeList ids={visibleTemplates.map((t) => t.id)} onReorder={reorderTemplates}>
              {visibleTemplates.map((t) => {
                const active = t.id === selectedId;
                const isSel = selTpls.has(t.id);
                return (
                  <SortableRearrangeRow
                    key={t.id}
                    id={t.id}
                  >
                    {({ attributes, listeners, isDragging }) => (
                    <SwipeActionsRow label={t.name} disabled={tplEdit} actions={templateSwipeActions(t)} className="tpl-swipe-row">
                    <div
                      data-drag-rearrange-row
                      data-glide={t.id}
                      className={`tpl-list-row${(tplEdit ? isSel : active) ? ' is-selected' : ''}`}
                      data-held-menu=""
                      onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setTplMenu({ id: t.id, rect: { left: event.clientX, right: event.clientX + 150, top: event.clientY, bottom: event.clientY } }); }}
                      onClick={() => { if (tplEdit) toggleTplSel(t.id); else { setSelected(t.id); setOpenCat(-1); setOpenMod(0); } }}
                      {...keyboardControlProps()}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '28px 1fr auto',
                        gap: 8, alignItems: 'center',
                        /* UX 2026-09-23 (vertical symmetry): the 50px height
                           sets the row; an 8px vertical pad left 34px for a
                           34.5px stack, which pushed every child down. */
                        padding: '0 8px', borderRadius: 6,
                        height: 50, boxSizing: 'border-box',
                        background: tplEdit ? (isSel ? 'var(--ink-600)' : 'transparent') : (active ? 'var(--ink-600)' : 'transparent'),
                        cursor: 'pointer',
                        borderLeft: '2px solid transparent',
                        transition: isDragging ? 'none' : 'background 0.15s ease, opacity 0.15s ease',
                      }}
                    >
                      <DragRearrangeHandle
                        {...attributes}
                        {...listeners}
                        isDragging={isDragging}
                      />
                      <div style={{ minWidth: 0 }}>
                        {/* lineHeight 1.2: the line box hugs the glyphs, so the
                            name + swatches stack is centred by its ink, not by
                            spare leading above the name. */}
                        {t.sharedFrom ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.2, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden', minWidth: 0 }}>{t.name}</div>
                            <SharedTemplateBadge sharedFrom={t.sharedFrom} size={16} />
                          </div>
                        ) : (
                        <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.2, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>{t.name}</div>
                        )}
                        {/* Polish round 2 (2026-10-04): a template with no
                            entities shows no second line at all (it used to
                            show a lone "0"); the name then sits centred in
                            the row, the same as the phone list. */}
                        {t.roster.length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                            {/* Up to 10 entity swatches fit before the row gets crowded;
                               any beyond that collapse into a "+N" overflow pill. */}
                            {t.roster.slice(0, 10).map((r) => {
                              const sw = entitySwatch(r);
                              return (
                                <span key={r.id} data-drag-keep-fill style={{ width: 14, height: 14, borderRadius: '50%', background: sw.fill, border: `1.5px solid ${sw.border}` }}></span>
                              );
                            })}
                            {t.roster.length > 10 && (
                              <span className="nums meta" style={{ fontSize: 11 }}>+{t.roster.length - 10}</span>
                            )}
                          </div>
                          <span className="nums meta" style={{ fontSize: 11 }}>{t.roster.length}</span>
                        </div>
                        )}
                      </div>
                      {tplEdit ? (
                        <span
                          {...checkboxProps(isSel, () => toggleTplSel(t.id), `Select ${t.name}`)}
                          onClick={(e) => { e.stopPropagation(); toggleTplSel(t.id); }}
                          data-drag-keep-fill style={{ width: 14, height: 14, border: `1.4px solid ${isSel ? 'var(--accent)' : 'var(--rule-strong)'}`, background: isSel ? 'var(--accent)' : 'transparent', borderRadius: 'var(--radius-check)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', marginRight: 4 }}
                        >
                          {isSel && <Icon name="check" size={10} color="var(--paper)" />}
                        </span>
                      ) : (
                        <button
                          aria-haspopup="menu"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setTplMenu((m) => (m && m.id === t.id ? null : { id: t.id, rect }));
                          }}
                          className="hub-icon-btn"
                          aria-label="More" aria-description={t.name} {...tip('More')}
                        ><Icon name="more" size={14} /></button>
                      )}
                    </div>
                    </SwipeActionsRow>
                    )}
                  </SortableRearrangeRow>
                );
              })}
              </SortableRearrangeList>
            </div>
          </aside>

          {/* ---------- MIDDLE: Modules + expandable category checklists ---------- */}
          <section className="templates-editor-main" style={{
            minWidth: 0, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column',
            background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10,
          }}>
            {!tpl ? (
              /* `tpl` is only null when there are zero templates (selection
                 falls back to the first visible/rich template otherwise). */
              <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
                {templatesEmptyState}
              </div>
            ) : (
            <>
            <div className="templates-editor-head" style={{ padding: '14px 18px', borderBottom: '1px solid var(--rule)', display: 'flex', alignItems: 'center', gap: 14 }}>
              <span style={{ width: 4, height: 36, background: tpl.accent, borderRadius: 2, flex: 'none' }}></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                {/* Inline rename field. Typing raises Cancel / Save in the
                    header's subtitle row; Enter saves, Escape backs out. Blur
                    deliberately does NOT commit. */}
                {/* Text-width field (owner 2026-10-01): the rename target is
                    the name itself, not the whole header line. */}
                <span className="hub-autowidth hub-title-field" data-value={templateTitleField(tpl).value} style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.015em', lineHeight: 1.2 }}>
                  <input
                    size={1}
                    key={tpl.id}
                    className="inline-edit cat-title hub-rename"
                    data-template-title={tpl.id}
                    {...templateTitleField(tpl)}
                    aria-label="Template name"
                    {...hoverOnly(tip('Click to rename'))}
                    onDoubleClick={(e) => e.currentTarget.select()}
                  />
                </span>
                {customAnswers && <div style={{ marginTop: 6 }}>{answersButton(tpl)}</div>}
              </div>
              {/* minWidth/maxWidth: the two layout pickers must shrink with a
                  narrow middle column (portrait tablet) instead of overflowing it. */}
              <div className="micro" style={{ textAlign: 'right', flex: '0 1 auto', minWidth: 72, maxWidth: '50%' }}>
                {/* Excel layout (export kit). Only shown once there is a choice. */}
                {/* Each pill says what it picks (owner 2026-11-09: a bare
                    "Full report" pill said nothing). */}
                {exportKitOptions.length > 0 && (
                  <div className="hub-template-picker">
                    <span className="hub-template-picker__label" aria-hidden="true">Excel layout</span>
                    <ValueSelect
                      look="pill"
                      width="auto"
                      className="hub-export-kit"
                      label="Excel layout"
                      hint="The columns of this template's Excel export and live sheet"
                      {...pickerValueProps(exportKitPicker(tpl))}
                    />
                  </div>
                )}
                {/* Report layout (report kit) for the Report button. */}
                {surveyReport && (
                  <div className="hub-template-picker">
                    <span className="hub-template-picker__label" aria-hidden="true">Report layout</span>
                    <ValueSelect
                      look="pill"
                      width="auto"
                      className="hub-report-kit"
                      label="Report layout"
                      hint="What the survey's Report button puts in the report"
                      {...pickerValueProps(reportKitPicker(tpl))}
                    />
                  </div>
                )}
                {/* Checklist answers for this template (default Y / N / N/A).
                    Nightly shows them as the Answers button under the name. */}
                {!customAnswers && (
                  <div className="hub-template-picker">
                    <ValueSelect
                      look="pill"
                      width="auto"
                      className="hub-answer-set"
                      label="Checklist answers"
                      hint="Answers for this template's checklist items. Answers already given keep their text."
                      {...pickerValueProps(answerPicker(tpl))}
                    />
                  </div>
                )}
                {/* Smart fill (beta): tag shapes taught on drawings. */}
                {smartFillBeta && (
                  <SmartFillShapeChips
                    shapes={(tpl.smartFillShapes || []).filter((shape) => !(tpl.removedSmartFillShapeIds || []).includes(shape.id))}
                    onRemove={(id) => mutateTpl(tpl.id, (t) => ({ ...t, removedSmartFillShapeIds: [...(t.removedSmartFillShapeIds || []), id] }))}
                    tip={tip}
                    hoverOnly={hoverOnly}
                  />
                )}
              </div>
            </div>
            {answerListEditor(tpl, false)}
            {ownLayoutDialog(tpl, false)}

            <div style={{ padding: '6px 18px 14px', display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>

              {/* Module tabs */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {/* LABEL count ...... [Select] [Add] (owner 2026-10-02:
                    icons). The header's Add is the one way to add a module;
                    the old "+" after the tabs is gone so there is no
                    duplicate. */}
                <div className="hub-section-head">
                  <p className="micro hub-section-label" style={{ margin: 0 }}>Modules<span className="hub-section-count">{orderedMods.length}</span></p>
                  <SectionIconActions className="hub-section-actions">
                    <SectionIconButton
                      action="select"
                      label="Select"
                      onClick={() => { setModEdit(true); setSelMods(new Set()); }}
                      nothingToSelect={orderedMods.length === 0}
                    />
                    <SectionIconButton action="add" label="Add module" onClick={addModule} />
                  </SectionIconActions>
                </div>
                {orderedMods.length > 0 && <SortableModuleTabs
                  modules={orderedMods}
                  openMod={openMod}
                  modRename={modRename}
                  onOpenModule={(mi) => { setOpenMod(mi); setOpenCat(-1); }}
                  onStartRename={setModRename}
                  onRenameModule={renameModule}
                  onCancelRename={() => setModRename(null)}
                  onReorderModules={reorderMods}
                  onOpenMenu={(id, rect) => setModMenu({ id, rect })}
                  fit
                />}
              </div>

              {/* Categories header. A category lives in a module, so with no
                  module yet its Add did nothing: it waits for the first one. */}
              {orderedMods.length > 0 && <div className="hub-section-head" style={{ marginTop: 12, marginBottom: 8 }}>
                <p className="micro hub-section-label" style={{ margin: 0 }}>Categories<span className="hub-section-count">{visibleCats.length}</span></p>
                <div className="hub-section-actions">
                  <SectionIconButton
                    action="select"
                    label={catEdit ? 'Done' : 'Select'}
                    nothingToSelect={visibleCats.length === 0}
                    active={catEdit}
                    onClick={() => { const next = !catEdit; setCatEdit(next); setSelCats(new Set()); }}
                  />
                    {catEdit && (() => {
                      const c = selCats.size;
                      const allSel = c === visibleCats.length && visibleCats.length > 0;
                      return (
                        <SelectModeButtons
                          count={c}
                          allSelected={allSel}
                          onToggleAll={() => setSelCats(allSel ? new Set() : new Set(visibleCats.map((cat) => cat.id)))}
                          onDuplicate={() => duplicateCategories(selCats)}
                          onMove={() => setMoveModal({ count: c, kind: 'category', mode: 'move' })}
                          onCopy={() => setMoveModal({ count: c, kind: 'category', mode: 'copy' })}
                          onShare={() => { if (tpl) onShare && onShare(tpl); }}
                          onDelete={() => deleteCategories(selCats)}
                        />
                      );
                    })()}
                  {!catEdit ? (
                    <SectionIconButton action="add" label="Add category" onClick={addCategory} />
                  ) : null}
                </div>
              </div>}

              {/* Expandable category list */}
              <div ref={categoriesRef} className="slim-scroll" style={{ overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6, paddingRight: 4, flex: 1, minHeight: 0 }}>
                {visibleCats.length === 0 && (
                  <EmptyState icon="template" {...templateEmptyState(orderedMods.length)} onAction={orderedMods.length ? addCategory : addModule} />
                )}
                <SortableRearrangeList
                  ids={visibleCats.map((c) => c.id)}
                  onReorder={reorderCategories}
                  variableHeight
                  gap={6}
                >
                {visibleCats.map((c, i) => {
                  const allItems = c.items || [];
                  /* KAL-44 — active vs archived split. Editor surfaces the
                     active items in the normal list and a collapsed
                     "Archived" tail. Archived items can still be permanently
                     deleted via the × button (which calls deleteItem; the
                     hard-delete branch fires because item.archived is true). */
                  const items = allItems.filter(isActiveChecklistItem);
                  const archivedItems = allItems.filter(isArchivedChecklistItem);
                  const open = openCat === i;
                  const isSel = selCats.has(c.id);
                  return (
                    <SortableRearrangeRow
                      key={c.id}
                      id={c.id}
                      animateLayoutChanges={animateCategoryLayoutChanges}
                    >
                      {({ attributes, listeners, isDragging }) => (
                    <div
                      data-glide={c.id}
                      className="card-line"
                      style={{
                        overflow: 'hidden',
                        flexShrink: 0,
                        transition: isDragging ? 'none' : 'background 0.15s ease, opacity 0.15s ease',
                      }}
                    >
                      {/* Row header. Owner 2026-10-01: a click ANYWHERE on the
                          row opens or closes it (the chevron is only the cue);
                          the grip only drags; the name renames, and its hit
                          box is just its text; ⋮ holds Rename / Delete. In
                          Select mode a click anywhere ticks the row.
                          [grip 24][chevron 22][name][...][count][⋮ 28] */}
                      <SwipeActionsRow label={c.name} disabled={catEdit} actions={categorySwipeActions(c)}>
                      <div
                        data-drag-rearrange-row
                        data-held-menu=""
                        onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setCatMenu({ id: c.id, rect: { left: event.clientX, right: event.clientX + 150, top: event.clientY, bottom: event.clientY } }); }}
                        className={`tpl-cat-row${open ? ' is-open' : ''}${catEdit ? ' is-selecting' : ''}${catEdit && isSel ? ' is-selected' : ''}`}
                        onClick={() => { if (catEdit) toggleCatSel(c.id); else setOpenCat(open ? -1 : i); }}
                        {...keyboardControlProps()}
                        aria-label={c.name}
                      >
                        <DragRearrangeHandle
                          {...attributes}
                          {...listeners}
                          isDragging={isDragging}
                          style={{ width: 24, height: 28 }}
                        />
                        <button
                          type="button"
                          className="tpl-cat-chevron"
                          {...tip(open ? 'Collapse' : 'Expand')}
                          aria-label={`${open ? 'Collapse' : 'Expand'} ${c.name}`}
                          // KAL-66: the open/closed state belongs on this
                          // button (the keyboard's way in), not the plain row div.
                          aria-expanded={catEdit ? undefined : open}
                        ><CategoryDisclosureGlyph /></button>
                        <span className="hub-autowidth tpl-cat-name" data-value={c.name}>
                          <input
                            size={1}
                            className="inline-edit cat-title hub-rename"
                            data-category-name-id={c.id}
                            defaultValue={c.name}
                            key={c.id + ':' + c.name}
                            aria-label={`Category name, ${c.name}`}
                            {...hoverOnly(tip('Rename'))}
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => e.currentTarget.select()}
                            onInput={syncAutoWidth}
                            onBlur={(e) => {
                              /* BL-23: empty titles snap back visibly to the old
                                 name (the model never accepted them), and an
                                 unchanged title is a no-op that must not dirty
                                 the editor (incl. the Escape-then-blur path). */
                              const r = resolveTitleCommit(e.currentTarget.value, c.name);
                              if (r.action === 'commit') renameCategory(i, r.name);
                              e.currentTarget.value = r.name;
                              syncAutoWidth(e);
                            }}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = c.name; e.currentTarget.blur(); } }}
                          />
                        </span>
                        <span className="tpl-cat-count" {...tip(`${items.length} ${items.length === 1 ? 'item' : 'items'}${archivedItems.length > 0 ? `, ${archivedItems.length} archived` : ''}`)}>
                          {items.length} {items.length === 1 ? 'item' : 'items'}{archivedItems.length > 0 ? ` (+${archivedItems.length} archived)` : ''}
                        </span>
                        {catEdit ? (
                          <span
                            className="tpl-cat-check"
                            {...checkboxProps(isSel, () => toggleCatSel(c.id), `Select ${c.name}`)}
                          onClick={(e) => { e.stopPropagation(); toggleCatSel(c.id); }}
                            data-drag-keep-fill style={{ width: 14, height: 14, border: `1.4px solid ${isSel ? 'var(--accent)' : 'var(--rule-strong)'}`, background: isSel ? 'var(--accent)' : 'transparent', borderRadius: 'var(--radius-check)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                          >
                            {isSel && <Icon name="check" size={10} color="var(--paper)" />}
                          </span>
                        ) : (
                          <button
                            aria-haspopup="menu"
                            type="button"
                            className="hub-icon-btn tpl-cat-more"
                            aria-label="More" aria-description={c.name} {...tip('More')}
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              setCatMenu((m) => (m && m.id === c.id ? null : { id: c.id, rect }));
                            }}
                          ><Icon name="more" size={14} /></button>
                        )}
                      </div>
                      </SwipeActionsRow>

                      {/* Expanded body — checklist items */}
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateRows: open ? '1fr' : '0fr',
                          opacity: open ? 1 : 0,
                          visibility: open ? 'visible' : 'hidden',
                          transition: `${CATEGORY_COLLAPSE_TRANSITION}, visibility 0s linear ${open ? '0s' : '0.18s'}`,
                          // No border while shut: a see-through line left a 1px strip of card
                          // under a hovered or ticked header.
                          borderTop: open ? '1px solid var(--rule)' : 0,
                          minHeight: 0,
                        }}
                      >
                        <div style={{ overflow: 'hidden', minHeight: 0 }}>
                          {/* 26 + grip 24 + gap 6 = 56: item text starts under the category name. */}
                          <div style={{ padding: '4px 14px 12px 26px', background: 'var(--paper-deep)' }}>
                          {suiteTypes && (
                            <CategoryTypesRow category={c} types={c.types || []} onAdd={(name) => addCategoryType(i, name)} onRemove={(typeId) => removeCategoryType(i, typeId)} />
                          )}
                          <div style={{ display: 'grid', gap: 1, marginTop: 6 }}>
                            {items.length === 0 && (
                              <div className="meta" style={{ fontSize: 11, padding: '3px 0' }}>No checklist items yet.</div>
                            )}
                            <SortableRearrangeList ids={items.map((it) => it.id)} onReorder={(activeId, overId) => reorderItems(i, activeId, overId)} gap={0}>
                            {items.map((it, j) => (
                              <SortableRearrangeRow
                                key={it.id}
                                id={it.id}
                              >
                                {({ attributes, listeners, isDragging }) => (
                              <SwipeActionsRow label={it.text || 'Checklist item'} actions={buildSwipeActions({ onDelete: () => deleteItem(i, it.id) })} style={{ '--swipe-row-bg': 'var(--paper-deep)' }}>
                              <div
                                data-drag-rearrange-row
                                data-glide={it.id}
                                style={{
                                  display: 'grid', gridTemplateColumns: '24px minmax(0, 1fr) 16px',
                                  alignItems: 'center', gap: 6, padding: '3px 0',
                                  borderBottom: j === items.length - 1 ? 0 : '1px dashed var(--rule)',
                                }}
                              >
                                <DragRearrangeHandle
                                  {...attributes}
                                  {...listeners}
                                  isDragging={isDragging}
                                  style={{ width: 18, height: 18 }}
                                />
                                {/* The answer kind goes under the words when both don't fit. */}
                                <div className="te-item-words">
                                <input
                                  className="inline-edit hub-rename"
                                  data-checklist-item-id={it.id}
                                  defaultValue={it.text}
                                  placeholder="Add checklist item"
                                  maxLength={CHECKLIST_ITEM_MAX_LENGTH}
                                  onBlur={(e) => commitRequiredRow(e.currentTarget, it.text, CHECKLIST_BLANK_HINT, (v) => renameItem(i, it.id, v), () => discardFreshItem(i, it.id))}
                                  onKeyDown={(e) => { if (e.key === 'Enter') checklistEnter(e, i, it.id); else if (e.key === 'Escape') { if (!it.text) { discardFreshItem(i, it.id); return; } e.currentTarget.value = it.text; e.currentTarget.blur(); } else flagChecklistLimitIfFull(e); }}
                                />
                                {customAnswers && (
                                  <ItemKindPicker item={it} onChange={(fields) => setItemKind(i, it.id, fields)}>
                                    {conditionalLines && <ShowIfPicker item={it} lines={items} answersOf={lineAnswersOf(tpl)} onChange={(c) => setItemShowIf(i, it.id, c)} />}
                                  </ItemKindPicker>
                                )}
                                </div>
                                <button
                                  aria-label="Delete item" {...tip('Delete item')}
                                  onClick={(e) => { e.stopPropagation(); deleteItem(i, it.id); }}
                                  className="hub-icon-btn is-danger te-item-delete"
                                ><Icon name="close" size={11} /></button>
                              </div>
                              </SwipeActionsRow>
                                )}
                              </SortableRearrangeRow>
                            ))}
                            </SortableRearrangeList>
                            <button
                              data-glide={`add ${c.id}`}
                              onMouseDown={keepBlankLine}
                              onClick={() => addItem(i)}
                              style={{
                                width: '100%', padding: '6px 10px', marginTop: 6,
                                border: '1px dashed var(--rule-strong)', background: 'transparent',
                                color: 'var(--ink-muted)', borderRadius: 2, fontSize: 12,
                                cursor: 'pointer', fontFamily: 'inherit',
                                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                              }}
                            >
                              {/* The words sit in a span: an icon beside bare text counts as
                                  icon-only to the app's hover and press rules, so the button
                                  showed neither. */}
                              <Icon name="plus" size={13} /> <span>Add checklist item</span>
                            </button>

                            {/* KAL-44 — Archived items live in the template
                                structure so historical responses survive
                                reload, but they're not editable as active
                                prompts. Surface them in a quiet section so
                                template authors can see what's been retired
                                without restoring it. */}
                            {archivedItems.length > 0 && (
                              <div
                                data-testid={`archived-items-${c.id}`}
                                style={{ marginTop: 14, paddingTop: 10, borderTop: '1px dashed var(--rule)' }}
                              >
                                <div className="meta" style={{ fontSize: 11, marginBottom: 6, letterSpacing: 0, color: 'var(--text-3)' }}>
                                  Archived ({archivedItems.length})
                                </div>
                                {archivedItems.map((it, j) => (
                                  <div
                                    key={it.id}
                                    data-archived-item-id={it.id}
                                    style={{
                                      display: 'grid', gridTemplateColumns: '14px 1fr 16px',
                                      alignItems: 'center', gap: 6, padding: '3px 0',
                                      borderBottom: j === archivedItems.length - 1 ? 0 : '1px dashed var(--rule)',
                                      opacity: 0.65,
                                    }}
                                  >
                                    <span style={{ color: 'var(--text-3)', fontSize: 11 }}>—</span>
                                    <span
                                      {...tip(`Archived${it.archivedAt ? ` ${new Date(it.archivedAt).toLocaleString()}` : ''}. Saved answers are kept.`)}
                                      style={{ fontSize: 12, color: 'var(--ink-muted)', fontStyle: 'italic', textDecoration: 'line-through' }}
                                    >
                                      {archivedItemLabel(it)}
                                    </span>
                                    <button
                                      aria-label="Delete for good (its saved answers no longer show)" {...tip('Delete for good (its saved answers no longer show)')}
                                      onClick={(e) => { e.stopPropagation(); hardDeleteItem(i, it.id); }}
                                      className="hub-icon-btn is-danger"
                                    ><Icon name="close" size={11} /></button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          </div>
                        </div>
                      </div>
                    </div>
                      )}
                    </SortableRearrangeRow>
                  );
                })}
                </SortableRearrangeList>
              </div>
            </div>
            </>
            )}
          </section>

          {/* ---------- RIGHT: Entities rail ---------- */}
          {/* data-keyboard-lift: on an iPad the whole card can stand behind the
              keyboard, where no scrolling of its short list brings a name up. */}
          {rich.length > 0 && <aside data-keyboard-lift="" style={{ minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div className="card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              {/* One header line (owner 2026-10-01): ENTITIES n ... [Select] [+ Entity].
                  In select mode the bulk actions fill the line and Done keeps
                  the right edge; the label steps aside so they fit the rail. */}
              <div className="hub-section-head" style={{ padding: '8px 8px 8px 12px', borderBottom: '1px solid var(--rule)', flex: 'none', minHeight: 64, boxSizing: 'border-box' }}>
                {!entityEdit ? (
                  <p className="micro hub-section-label" style={{ margin: 0 }}>Entities<span className="hub-section-count">{tpl ? tpl.roster.length : 0}</span></p>
                ) : null}
                <div className="hub-section-actions">
                <SectionIconButton
                  action="select"
                  label={entityEdit ? 'Done' : 'Select'}
                  nothingToSelect={!tpl || (tpl.roster || []).length === 0}
                  active={entityEdit}
                  onClick={() => { const next = !entityEdit; setEntityEdit(next); setSelEntities(new Set()); }}
                />
                {entityEdit && tpl && (() => {
                  const c = selEntities.size;
                  const allSel = c === tpl.roster.length && tpl.roster.length > 0;
                  return (
                    <SelectModeButtons
                      count={c}
                      allSelected={allSel}
                      onToggleAll={() => setSelEntities(allSel ? new Set() : new Set(tpl.roster.map((r) => r.id)))}
                      onDuplicate={() => duplicateEntities(selEntities)}
                      onMove={() => setMoveModal({ count: c, kind: 'entity', mode: 'move' })}
                      onCopy={() => setMoveModal({ count: c, kind: 'entity', mode: 'copy' })}
                      onShare={() => { if (tpl) onShare && onShare(tpl); }}
                      onDelete={() => deleteEntities(selEntities)}
                    />
                  );
                })()}
                {!entityEdit ? (
                  <SectionIconButton action="add" label="Add entity" onClick={addEntity} disabled={!tpl} />
                ) : null}
                {/* Save / Cancel moved to the header's subtitle row (owner,
                    2026-09-22) - see `subtitle` above. */}
                </div>
              </div>

              <div className="slim-scroll" style={{ padding: '8px 8px 12px', display: 'flex', flexDirection: 'column', gap: 8, overflow: 'auto', flex: 1, minHeight: 0 }}>
                {/* Only an open template can have no entities; with no
                    template open there is nothing to say here. */}
                {tpl && tpl.roster.length === 0 && (
                  <div className="meta" style={{ fontSize: 12, padding: '12px 4px' }}>No entities on this template yet.</div>
                )}
                {tpl && (
                <SortableRearrangeList ids={tpl.roster.map((r) => r.id)} onReorder={reorderEntities} gap={4}>
                {tpl.roster.map((r) => {
                  const c = roleColors[r.id]?.color || r.color || '#8c8c8a';
                  const op = roleColors[r.id]?.opacity ?? 0.35;
                  /* Glyph border colour: when "Match Fill" is on the border equals the
                     fill; otherwise it shows the entity's own border choice (defaulting
                     to the fill so an untouched border looks unified). */
                  const rowBorderColor = !!matchFill[r.id]
                    ? c
                    : ((borderColors[r.id] || {}).color || c);
                  const isOpen = openColor === r.id;
                  const showPanel = isOpen || foldingColor === r.id;
                  const isSel = selEntities.has(r.id);
                  return (
                    <SortableRearrangeRow
                      key={r.id}
                      id={r.id}
                    >
                      {({ attributes, listeners, isDragging }) => (
                      <>
                      <SwipeActionsRow label={r.role} disabled={entityEdit || isOpen} actions={entitySwipeActions(r)}>
                      {/* Same row rules as a category (owner 2026-10-01):
                          a click on the row opens / closes its colour panel,
                          the name renames (text-width hit box), the grip
                          drags; in Select mode a click ticks the row.
                          [grip 24][dot 22][name][...][⋮ 28] */}
                      <div
                        data-drag-rearrange-row
                        data-entity-row
                        data-held-menu=""
                        onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setEntityMenu({ id: r.id, rect: { left: event.clientX, right: event.clientX + 150, top: event.clientY, bottom: event.clientY } }); }}
                        className={`card-line tpl-entity-row${isOpen ? ' is-open' : ''}${entityEdit ? ' is-selecting' : ''}${entityEdit && isSel ? ' is-selected' : ''}`}
                        aria-expanded={entityEdit ? undefined : isOpen}
                        onClick={(e) => { if (entityEdit) toggleEntitySel(r.id); else foldColor(isOpen ? null : r.id, e.currentTarget); }}
                        {...keyboardControlProps()}
                        aria-label={r.role}
                        style={{
                          transition: isDragging ? 'none' : 'background 0.15s ease, opacity 0.15s ease',
                        }}
                      >
                        <DragRearrangeHandle
                          {...attributes}
                          {...listeners}
                          isDragging={isDragging}
                          style={{ width: 24, height: 28 }}
                          collapseOpen={isOpen && foldingColor !== r.id}
                          onCollapse={() => foldColor(null)}
                        />
                        <button
                          onClick={(e) => { if (entityEdit) return; e.stopPropagation(); foldColor(isOpen ? null : r.id, e.currentTarget); }}
                          aria-label="Edit color" {...tip('Edit color')}
                          style={{
                            width: 18, height: 18, borderRadius: '50%', margin: '0 2px',
                            /* Solid full-strength chip (Drawboard-style) so entity
                               colours stay vibrant and easy to tell apart — the picked
                               opacity drives the PDF annotation, not this identifier. */
                            background: c,
                            /* No edge (owner 2026-09-23): no other template
                               colour dot has one. */
                            border: 0,
                            cursor: 'pointer', padding: 0,
                          }}
                        ></button>
                        <span className="hub-autowidth tpl-entity-name" data-value={r.role || 'Entity name'}>
                          <input
                            size={1}
                            className="inline-edit cat-title hub-rename"
                            data-entity-name-id={r.id}
                            defaultValue={r.role}
                            key={r.id + ':' + r.role}
                            placeholder="Entity name"
                            aria-label="Rename"
                            {...hoverOnly(tip('Rename'))}
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => e.currentTarget.select()}
                            onInput={syncAutoWidth}
                            onBlur={(e) => { commitRequiredRow(e.currentTarget, r.role, ENTITY_BLANK_HINT, (v) => renameEntity(r.id, v)); syncAutoWidth(e); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = r.role; e.currentTarget.blur(); } }}
                          />
                        </span>
                        {!isOpen && (
                          entityEdit ? (
                            <span
                              className="tpl-entity-check"
                              {...checkboxProps(isSel, () => toggleEntitySel(r.id), `Select ${r.role}`)}
                          onClick={(e) => { e.stopPropagation(); toggleEntitySel(r.id); }}
                              data-drag-keep-fill style={{ width: 14, height: 14, border: `1.4px solid ${isSel ? 'var(--accent)' : 'var(--rule-strong)'}`, background: isSel ? 'var(--accent)' : 'transparent', borderRadius: 'var(--radius-check)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', justifySelf: 'center' }}
                            >
                              {isSel && <Icon name="check" size={10} color="var(--paper)" />}
                            </span>
                          ) : (
                            <button
                              aria-haspopup="menu"
                              aria-label="More" aria-description={r.name} {...tip('More')}
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                setEntityMenu((m) => (m && m.id === r.id ? null : { id: r.id, rect }));
                              }}
                              className="hub-icon-btn tpl-entity-more"
                            ><Icon name="more" size={14} /></button>
                          )
                        )}
                      </div>
                      </SwipeActionsRow>
                      {showPanel && (() => {
                        const tab = colorTab[r.id] || 'presets';
                        const layer = layerTab[r.id] || 'fill';
                        const match = !!matchFill[r.id];
                        const fillData = { color: c, opacity: op };
                        const borderData = borderColors[r.id] || { color: c, opacity: op };
                        const isBorderMatched = layer === 'border' && match;
                        const activeData = isBorderMatched ? fillData : (layer === 'border' ? borderData : fillData);
                        const activeColor = activeData.color;
                        const activeOp = activeData.opacity;
                        /* The shared colour picker reports colour + opacity together.
                           Write both into the editor's picker state, and for fill also
                           into the entity's working data so the left-rail swatch
                           updates live. No-op while a border is matched to the fill. */
                        const applyColor = (color, opacity) => {
                          if (isBorderMatched) return;
                          // The colour it already is (a click on the current swatch): no edit.
                          if (sameEntityColour(activeData, color, opacity)) return;
                          if (layer === 'border') {
                            setBorderColors({ ...borderColors, [r.id]: { color, opacity } });
                          } else {
                            setRoleColors({ ...roleColors, [r.id]: { color, opacity } });
                            setEntityColor(r.id, color);
                          }
                          markEdited();
                        };
                        return (
                          <div data-entity-color-panel data-folding={foldingColor === r.id ? (foldIsSwitch ? 'switch' : 'true') : undefined} style={{
                            margin: '-4px 0 6px', padding: 0,
                            background: 'var(--paper-deep)', border: '1px solid var(--rule)', borderTop: 0, borderRadius: '0 0 4px 4px',
                            display: 'flex', flexDirection: 'column',
                            overflow: 'hidden',
                          }}>
                            <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                              {/* Shared colour picker — the app's one picker. Dimmed +
                                  read-only while a border is matched to the fill. */}
                              <div>
                                <CompactColorPicker
                                  color={activeColor}
                                  opacity={activeOp}
                                  onChange={applyColor}
                                  onClose={(event) => {
                                    // A press on ANOTHER entity's colour dot is a switch, not a
                                    // close: its click follows ~100ms later and runs the switch.
                                    // Folding here first made the click restart the fold (a jump).
                                    if (isEntitySwitchPress(event)) return;
                                    foldColor(null);
                                  }}
                                  dismissInsideSelector="[data-entity-color-panel], [data-sortable-rearrange-item]:has([data-entity-color-panel])"
                                  /* The entity panel is already the box (owner
                                     2026-09-23: "not a box within a box"). */
                                  chrome={false}
                                  /* The picker's own Fill / Border tabs — the
                                     same segmented control the canvas picker
                                     uses (owner 2026-09-23: "look like that"). */
                                  tabs={{
                                    items: [{ id: 'fill', label: 'Fill' }, { id: 'border', label: 'Border' }],
                                    active: layer,
                                    onSelect: (k) => setLayerTab({ ...layerTab, [r.id]: k }),
                                  }}
                                  /* UX 2026-09-23 (owner: the "Match fill"
                                     row "shoves things out of the way"). Match
                                     fill is the Border tab's first grid cell,
                                     where the Fill tab keeps Transparent, so
                                     the panel is the same height on both tabs.
                                     It is a link: while on, the border takes
                                     the fill's colour and opacity and the rest
                                     of the picker dims; click it to unlink. */
                                  firstPreset={layer === 'border' ? {
                                    kind: 'match', color: c, opacity: op, linked: match,
                                    onToggle: () => { setMatchFill({ ...matchFill, [r.id]: !match }); markEdited(); },
                                  } : 'transparent'}
                                  locked={isBorderMatched}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                      </>
                      )}
                    </SortableRearrangeRow>
                  );
                })}
                </SortableRearrangeList>
                )}
              </div>
              {tpl && <AutoCompleteSwitch template={tpl} onAddComplete={addCompleteEntity} onToggle={() => mutateTpl(tpl.id, (t) => { const { autoComplete: _a, ...rest } = t; return autoCompleteOn(t) ? { ...rest, autoComplete: false } : rest; })} />}
            </div>
          </aside>}

        </div>
        <div className="templates-mobile-layout slim-scroll">
          {!mobileTemplateOpen ? (
            <div className="templates-mobile-browser">
              {visibleTemplates.length === 0 && rich.length > 0 ? (
                /* A search that matches nothing gets the same plain line as
                   Documents and Projects (KAL-653), not the big "start here"
                   card: the user has templates and needs to fix the search. */
                <div className="meta" style={{ padding: '24px 16px', fontSize: 12 }}>No templates match your search.<ClearSearch query={search} onClear={() => setSearch('')} /></div>
              ) : visibleTemplates.length === 0 ? (
                templatesEmptyState
              ) : (
                <>
                  <SortableRearrangeList ids={visibleTemplates.map((t) => t.id)} onReorder={reorderTemplates}>
                    {visibleTemplates.map((t) => {
                      const isSel = selTpls.has(t.id);
                      return (
                        <SortableRearrangeRow key={`mobile-template-${t.id}`} id={t.id}>
                          {({ attributes, listeners, isDragging }) => (
                            <SwipeActionsRow label={t.name} disabled={tplEdit} actions={templateSwipeActions(t)} className="templates-mobile-swipe-row">
                            <div
                              data-drag-rearrange-row
                              role="button"
                              tabIndex={0}
                              /* Selected takes the panel's cue: a --surface-3
                                 step and a 2px gold left edge, matching the
                                 desktop template list. */
                              data-held-menu=""
                              onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setTplMenu({ id: t.id, rect: { left: event.clientX, right: event.clientX + 150, top: event.clientY, bottom: event.clientY } }); }}
                              className={`templates-mobile-row reorderable${tplEdit && isSel ? ' is-selected' : ''}`}
                              onClick={() => {
                                if (tplEdit) {
                                  toggleTplSel(t.id);
                                  return;
                                }
                                captureMobileTemplateList();
                                setSelected(t.id);
                                setOpenCat(-1);
                                setOpenMod(0);
                                setMobileEntitiesOpen(false);
                                setTemplateContentSearch('');
                                setMobileTemplateOpen(true);
                              }}
                              onKeyDown={(e) => {
                                if (e.key !== 'Enter' && e.key !== ' ') return;
                                e.preventDefault();
                                e.currentTarget.click();
                              }}
                            >
                              <DragRearrangeHandle
                                {...attributes}
                                {...listeners}
                                isDragging={isDragging}
                                style={{ width: 24, height: 24 }}
                              />
                              <span className="templates-mobile-copy">
                                {t.sharedFrom ? (
                                  <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name}</span>
                                    <SharedTemplateBadge sharedFrom={t.sharedFrom} size={16} />
                                  </strong>
                                ) : <strong>{t.name}</strong>}
                                <small>{countLabel(t.modules.length, 'module')} · {countLabel(t.modules.reduce((sum, mod) => sum + (mod.categories || []).length, 0), 'category', 'categories')} · {countLabel(t.roster.length, 'entity', 'entities')}</small>
                                <span className="templates-mobile-swatches">
                                  {t.roster.slice(0, 8).map((r) => {
                                    const sw = entitySwatch(r);
                                    return <i key={r.id} style={{ background: sw.fill, borderColor: sw.border }} />;
                                  })}
                                  {t.roster.length > 8 ? <em>+{t.roster.length - 8}</em> : null}
                                </span>
                              </span>
                              {tplEdit ? (
                                <span className={`templates-mobile-check ${isSel ? 'checked' : ''}`}>{isSel ? <Icon name="check" size={11} /> : null}</span>
                              ) : (
                                <button
                                  aria-haspopup="menu"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    setTplMenu((m) => (m && m.id === t.id ? null : { id: t.id, rect }));
                                  }}
                                  className="hub-icon-btn"
                                  aria-label="More" aria-description={t.name} {...tip('More')}
                                ><Icon name="more" size={14} /></button>
                              )}
                            </div>
                            </SwipeActionsRow>
                          )}
                        </SortableRearrangeRow>
                      );
                    })}
                  </SortableRearrangeList>
                </>
              )}
            </div>
          ) : tpl ? (
            <div className="templates-mobile-detail">
              {/* Owner 2026-09-23 picked layout B, "one card, divided": the
                  template name, Modules and Categories share ONE panel (the
                  phone list panel's fill, edge and radius), parted by
                  full-width hairlines, with no card nested inside it. Section
                  actions are quiet words (no gold since 2026-10-01) in each header row. */}
              <div className="templates-mobile-detail-card">
              <div className="templates-mobile-template-card">
                <div className="templates-mobile-title-stack">
                  <span className="hub-autowidth templates-mobile-title-field" data-value={templateTitleField(tpl).value}>
                    <input
                      size={1}
                      key={`mobile-template-title-${tpl.id}`}
                      className="templates-mobile-title-input hub-rename"
                      data-template-title={tpl.id}
                      {...templateTitleField(tpl)}
                      aria-label="Template name"
                      {...hoverOnly(tip('Tap to rename'))}
                    />
                  </span>
                  <span>{orderedMods.length} {orderedMods.length === 1 ? 'module' : 'modules'} · {totalCategoryCount} {totalCategoryCount === 1 ? 'category' : 'categories'} · {tpl.roster.length} {tpl.roster.length === 1 ? 'entity' : 'entities'}</span>
                </div>
                <button
                  type="button"
                  className="templates-mobile-entities-button"
                  onClick={() => {
                    setEntitySearch('');
                    setMobileEntitiesOpen(true);
                    setOpenColor(null);
                    setEntityEdit(false);
                    setSelEntities(new Set());
                  }}
                >
                  <Icon name="users" size={12} />Entities
                </button>
              </div>
              {/* Phone: the same two per-template choices as the desktop
                  header (Excel layout, checklist answers), as full-width
                  44px rows - the desktop header holding them is not rendered here. */}
              <div className="templates-mobile-template-options">
                {exportKitOptions.length > 0 && (
                  <label className="templates-mobile-option templates-mobile-option--detailed">
                    <span>Excel layout</span>
                    <select aria-label="Excel layout" {...pickerSelectProps(exportKitPicker(tpl, true))} />
                    {phonePickerDetail(exportKitPicker(tpl, true))}
                  </label>
                )}
                {surveyReport && (
                  <label className="templates-mobile-option templates-mobile-option--detailed">
                    <span>Report layout</span>
                    <select aria-label="Report layout" {...pickerSelectProps(reportKitPicker(tpl))} />
                    {phonePickerDetail(reportKitPicker(tpl))}
                  </label>
                )}
                {customAnswers ? (
                  <div className="templates-mobile-option">{answersButton(tpl, true)}</div>
                ) : (
                  <label className="templates-mobile-option">
                    <span>Answers</span>
                    <select aria-label="Checklist answers" {...pickerSelectProps(answerPicker(tpl, true))} />
                  </label>
                )}
                {answerListEditor(tpl, true)}
                {ownLayoutDialog(tpl, true)}
                {smartFillBeta && (
                  <SmartFillShapeChips
                    phone
                    shapes={(tpl.smartFillShapes || []).filter((shape) => !(tpl.removedSmartFillShapeIds || []).includes(shape.id))}
                    onRemove={(id) => mutateTpl(tpl.id, (t) => ({ ...t, removedSmartFillShapeIds: [...(t.removedSmartFillShapeIds || []), id] }))}
                    tip={tip}
                    hoverOnly={hoverOnly}
                  />
                )}
              </div>

              <section className="templates-mobile-section templates-mobile-modules-section">
                <div className="templates-mobile-section-head">
                  <span>Modules<b className="hub-section-count">{orderedMods.length}</b></span>
                  <div className="templates-mobile-section-actions">
                    <SectionIconActions phone>
                      <SectionIconButton
                        phone
                        action="select"
                        label="Select"
                        className="templates-mobile-section-select"
                        onClick={() => { setModEdit(true); setSelMods(new Set()); }}
                        nothingToSelect={orderedMods.length === 0}
                      />
                      <SectionIconButton phone action="add" label="Add module" data-search-dismiss-action onClick={addModule} />
                    </SectionIconActions>
                  </div>
                </div>
                {orderedMods.length === 0 ? (
                  <div className="templates-mobile-empty">No modules yet. Tap + to add one.</div>
                ) : (
                  <div className="templates-mobile-module-tabs">
                    <SortableModuleTabs
                      modules={orderedMods}
                      openMod={openMod}
                      modRename={modRename}
                      onOpenModule={(mi) => {
                        setOpenMod(mi);
                        setOpenCat(-1);
                      }}
                      onStartRename={setModRename}
                      onRenameModule={renameModule}
                      onCancelRename={() => setModRename(null)}
                      onReorderModules={reorderMods}
                      onOpenMenu={(id, rect) => setModMenu({ id, rect })}
                      showCounts={false}
                    />
                  </div>
                )}
              </section>

              <section className="templates-mobile-section templates-mobile-categories-section">
                {/* Select swaps the header's right side for the selection
                    actions in place, so the row keeps its height and nothing
                    under it moves when select mode starts or ends. */}
                <div className="templates-mobile-section-head">
                  <span>Categories<b className="hub-section-count">{visibleCats.length}</b></span>
                  <div className={`templates-mobile-section-actions${catEdit ? ' templates-mobile-select-actions' : ''}`}>
                    {catEdit ? (() => {
                      const visibleSelectedIds = new Set(mobileVisibleCats.filter((cat) => selCats.has(cat.id)).map((cat) => cat.id));
                      const c = visibleSelectedIds.size;
                      const allSel = c === mobileVisibleCats.length && mobileVisibleCats.length > 0;
                      return (
                        <>
                          <SectionIconButton
                            phone
                            action="select"
                            label="Done"
                            active
                            className="templates-mobile-section-select"
                            onClick={() => { setCatEdit(false); setSelCats(new Set()); }}
                          />
                          <SelectModeButtons
                            phone
                            count={c}
                            allSelected={allSel}
                            onToggleAll={() => setSelCats((prev) => {
                              const next = new Set(prev);
                              mobileVisibleCats.forEach((cat) => {
                                if (allSel) next.delete(cat.id);
                                else next.add(cat.id);
                              });
                              return next;
                            })}
                            onDuplicate={() => duplicateCategories(visibleSelectedIds)}
                            onMove={() => setMoveModal({ count: c, kind: 'category', mode: 'move' })}
                            onCopy={() => setMoveModal({ count: c, kind: 'category', mode: 'copy' })}
                            onShare={() => { if (tpl) onShare && onShare(tpl); }}
                            onDelete={() => deleteCategories(visibleSelectedIds)}
                          />
                        </>
                      );
                    })() : (
                      <SectionIconActions phone>
                        <SectionIconButton
                          phone
                          action="select"
                          label="Select"
                          className="templates-mobile-section-select"
                          onClick={() => { setCatEdit(true); setSelCats(new Set()); }}
                          nothingToSelect={mobileVisibleCats.length === 0}
                        />
                        <SectionIconButton phone action="add" label="Add category" data-search-dismiss-action onClick={addCategory} />
                      </SectionIconActions>
                    )}
                  </div>
                </div>
                {mobileVisibleCats.length === 0 ? (
                  <div className="templates-mobile-empty">
                    {templateQuery ? 'No categories match your search.' : 'No categories yet. Tap + to add one.'}
                    <ClearSearch query={templateContentSearch} onClear={() => setTemplateContentSearch('')} center />
                  </div>
                ) : (
                  <SortableRearrangeList ids={mobileVisibleCats.map((c) => c.id)} onReorder={reorderCategories} variableHeight gap={7}>
                    {mobileVisibleCats.map((c) => {
                      const ci = visibleCats.findIndex((cat) => cat.id === c.id);
                      const allItems = c.items || [];
                      const items = allItems.filter(isActiveChecklistItem);
                      const archivedItems = allItems.filter(isArchivedChecklistItem);
                      const open = openCat === ci;
                      const isSel = selCats.has(c.id);
                      return (
                        <SortableRearrangeRow key={`mobile-category-${c.id}`} id={c.id}>
                          {({ attributes, listeners, isDragging }) => (
                            <div className="templates-mobile-category-card">
                              {/* Owner 2026-10-01: a tap anywhere on the row opens
                                  or closes it; the grip only drags; the name
                                  renames ONLY once the row is open (a quick tap
                                  on a closed row never raises the keyboard - the
                                  input ignores taps until then, see hub.css);
                                  ⋮ holds Rename / Delete; in Select mode a tap
                                  ticks the row.
                                  [grip 32][chevron 26][name][...][count][⋮ 36]
                                  Owner 2026-10-27: swipe the row left for
                                  Duplicate / Move / Copy / Delete behind it -
                                  the ⋮ menu's own actions (off in Select
                                  mode, where a tap ticks). */}
                              <SwipeActionsRow label={c.name} disabled={catEdit} actions={categorySwipeActions(c)}>
                              <div
                                data-drag-rearrange-row
                                data-held-menu=""
                                onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setCatMenu({ id: c.id, rect: { left: event.clientX, right: event.clientX + 150, top: event.clientY, bottom: event.clientY } }); }}
                                className={`templates-mobile-category-row${open ? ' is-open' : ''}${catEdit ? ' is-selecting' : ''}${catEdit && isSel ? ' is-selected' : ''}`}
                                aria-expanded={catEdit ? undefined : open}
                                onClick={() => { if (catEdit) toggleCatSel(c.id); else setOpenCat(open ? -1 : ci); }}
                                {...keyboardControlProps()}
                                aria-label={c.name}
                              >
                                <DragRearrangeHandle {...attributes} {...listeners} isDragging={isDragging} style={{ width: 24, height: 24 }} />
                                <button
                                  type="button"
                                  className={`templates-mobile-category-toggle ${open ? 'open' : ''}`}
                                  aria-label={`${open ? 'Collapse' : 'Expand'} ${c.name}`}
                                ><CategoryDisclosureGlyph /></button>
                                <span className="hub-autowidth templates-mobile-category-name" data-value={c.name}>
                                  <input
                                    size={1}
                                    className="templates-mobile-inline-input hub-rename"
                                    data-mobile-category-id={c.id}
                                    data-category-name-id={c.id}
                                    defaultValue={c.name}
                                    key={`mobile-cat-${c.id}:${c.name}`}
                                    aria-label={`Category name, ${c.name}`}
                                    onClick={(e) => e.stopPropagation()}
                                    onInput={syncAutoWidth}
                                    onBlur={(e) => {
                                      const r = resolveTitleCommit(e.currentTarget.value, c.name);
                                      if (r.action === 'commit') renameCategory(ci, r.name);
                                      e.currentTarget.value = r.name;
                                      syncAutoWidth(e);
                                    }}
                                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = c.name; e.currentTarget.blur(); } }}
                                  />
                                </span>
                                <span className="templates-mobile-category-count" {...tip(archivedItems.length ? `${items.length} active ${items.length === 1 ? 'item' : 'items'}, ${archivedItems.length} archived` : `${items.length} active ${items.length === 1 ? 'item' : 'items'}`)}>{items.length} {items.length === 1 ? 'item' : 'items'}{archivedItems.length ? ` +${archivedItems.length}` : ''}</span>
                                {catEdit ? (
                                  <i className={`templates-mobile-check ${isSel ? 'checked' : ''}`}>{isSel ? <Icon name="check" size={11} /> : null}</i>
                                ) : (
                                  /* Wrapped so `.templates-mobile-category-row > button`
                                     stays the one disclosure button. */
                                  <span className="templates-mobile-category-more">
                                    <button
                                      aria-haspopup="menu"
                                      type="button"
                                      className="templates-mobile-more"
                                      aria-label="More" aria-description={c.name} {...tip('More')}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        setCatMenu((m) => (m && m.id === c.id ? null : { id: c.id, rect }));
                                      }}
                                    ><Icon name="more" size={14} /></button>
                                  </span>
                                )}
                              </div>
                              </SwipeActionsRow>
                              {/* Folds open and shut (--motion-collapse) instead of
                                  appearing in one frame; opening one category
                                  closes the last, and both fold at once, so the
                                  rows below glide once instead of jumping twice. */}
                              <Expander open={open}>
                                <div className="templates-mobile-items">
                                  {suiteTypes && (
                                    <CategoryTypesRow phone category={c} types={c.types || []} onAdd={(name) => addCategoryType(ci, name)} onRemove={(typeId) => removeCategoryType(ci, typeId)} />
                                  )}
                                  {items.length === 0 ? <div className="templates-mobile-empty">No checklist items yet.</div> : null}
                                  <SortableRearrangeList ids={items.map((it) => it.id)} onReorder={(activeId, overId) => reorderItems(ci, activeId, overId)} gap={0}>
                                    {items.map((it) => (
                                      <SortableRearrangeRow key={`mobile-item-${it.id}`} id={it.id}>
                                        {({ attributes, listeners, isDragging }) => (
                                          /* Owner 2026-10-02: swipe left for Delete
                                             behind the row - the same delete as its x. */
                                          <SwipeActionsRow label={it.text || 'Checklist item'} actions={buildSwipeActions({ onDelete: () => deleteItem(ci, it.id) })}>
                                          <div data-drag-rearrange-row className={`templates-mobile-item-row${customAnswers ? (conditionalLines || ITEM_KINDS_WITH_SETTINGS.has(checklistItemKind(it)) ? ' has-kind-settings' : ' has-kind') : ''}`}>
                                            <DragRearrangeHandle {...attributes} {...listeners} isDragging={isDragging} style={{ width: 20, height: 20 }} />
                                            <input
                                              className="templates-mobile-inline-input hub-rename"
                                              data-checklist-item-id={it.id}
                                              aria-label={`Checklist item in ${c.name}: ${it.text || 'new item'}`}
                                              defaultValue={it.text}
                                              placeholder="Add checklist item"
                                              maxLength={CHECKLIST_ITEM_MAX_LENGTH}
                                              onBlur={(e) => commitRequiredRow(e.currentTarget, it.text, CHECKLIST_BLANK_HINT, (v) => renameItem(ci, it.id, v), () => discardFreshItem(ci, it.id))}
                                              onKeyDown={(e) => { if (e.key === 'Enter') checklistEnter(e, ci, it.id); else if (e.key === 'Escape') { if (!it.text) { discardFreshItem(ci, it.id); return; } e.currentTarget.value = it.text; e.currentTarget.blur(); } else flagChecklistLimitIfFull(e); }}
                                            />
                                            {customAnswers && (
                                              <ItemKindPicker phone item={it} onChange={(fields) => setItemKind(ci, it.id, fields)}>
                                                {conditionalLines && <ShowIfPicker item={it} lines={items} answersOf={lineAnswersOf(tpl)} onChange={(c) => setItemShowIf(ci, it.id, c)} />}
                                              </ItemKindPicker>
                                            )}
                                            <button type="button" aria-label="Delete item" {...tip('Delete item')} onClick={(e) => { e.stopPropagation(); deleteItem(ci, it.id); }}><Icon name="close" size={11} /></button>
                                          </div>
                                          </SwipeActionsRow>
                                        )}
                                      </SortableRearrangeRow>
                                    ))}
                                  </SortableRearrangeList>
                                  <button type="button" className="templates-mobile-add-line" onMouseDown={keepBlankLine} onClick={() => addItem(ci)}>+ Add checklist item</button>
                                  {archivedItems.length > 0 ? (
                                    <div className="templates-mobile-archived" data-testid={`mobile-archived-items-${c.id}`}>
                                      <div>Archived ({archivedItems.length})</div>
                                      {archivedItems.map((it) => (
                                        <div key={`mobile-archived-${it.id}`} data-archived-item-id={it.id}>
                                          <span>{archivedItemLabel(it)}</span>
                                          <button
                                            type="button"
                                            aria-label="Delete for good (its saved answers no longer show)" {...tip('Delete for good (its saved answers no longer show)')}
                                            onClick={(e) => { e.stopPropagation(); hardDeleteItem(ci, it.id); }}
                                          ><Icon name="close" size={11} /></button>
                                        </div>
                                      ))}
                                    </div>
                                  ) : null}
                                </div>
                              </Expander>
                            </div>
                          )}
                        </SortableRearrangeRow>
                      );
                    })}
                  </SortableRearrangeList>
                )}
              </section>
              </div>

              {mobileEntitiesOpen ? (
                <div
                  className="templates-mobile-modal-scrim"
                  onClick={closeMobileEntities}
                >
                  <div
                    ref={mobileEntitiesModalRef}
                    className="templates-mobile-entity-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Entities"
                    tabIndex={-1}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="templates-mobile-entity-modal-head">
                      {/* UX 2026-09-23 (owner: "slim this down, and change the
                          close button to an exit button"): one line — the
                          title, the count beside it in grey, and the app's
                          standard X, the same one every hub modal uses. */}
                      <div>
                        <strong>Entities</strong>
                        <span>{tpl.roster.length} in {tpl.name}</span>
                      </div>
                      <button
                        ref={mobileEntitiesCloseRef}
                        type="button"
                        onClick={closeMobileEntities}
                        className="hub-icon-btn"
                        aria-label="Close"
                        {...tip('Close')}
                      >
                        <Icon name="close" size={13} />
                      </button>
                    </div>
                    <section className="templates-mobile-section templates-mobile-entity-panel">
                {/* UX 2026-09-23 (owner: the "Entities / New entity" row and the
                    Select row "need to be one header that is way slimmer"). The
                    sheet's own title already says Entities, so the label goes;
                    Select sits left and New entity right on one row. */}
                <div className="templates-mobile-select-inline templates-mobile-entity-toolbar">
                  <SectionIconActions phone>
                    <SectionIconButton
                      phone
                      action="select"
                      label={entityEdit ? 'Done' : 'Select'}
                      nothingToSelect={mobileVisibleEntities.length === 0}
                      active={entityEdit}
                      onClick={() => { const next = !entityEdit; setEntityEdit(next); setSelEntities(new Set()); }}
                    />
                    {!entityEdit && (
                      <SectionIconButton phone action="add" label="Add entity" data-search-dismiss-action className="templates-mobile-new-entity" onClick={addEntity} />
                    )}
                  </SectionIconActions>
                  {entityEdit && (() => {
                    const visibleSelectedIds = new Set(mobileVisibleEntities.filter((entity) => selEntities.has(entity.id)).map((entity) => entity.id));
                    const c = visibleSelectedIds.size;
                    const allSel = c === mobileVisibleEntities.length && mobileVisibleEntities.length > 0;
                    return (
                      <span className="templates-mobile-select-actions">
                        <SelectModeButtons
                          phone
                          count={c}
                          allSelected={allSel}
                          onToggleAll={() => setSelEntities((prev) => {
                            const next = new Set(prev);
                            mobileVisibleEntities.forEach((entity) => {
                              if (allSel) next.delete(entity.id);
                              else next.add(entity.id);
                            });
                            return next;
                          })}
                          onDuplicate={() => duplicateEntities(visibleSelectedIds)}
                          onMove={() => setMoveModal({ count: c, kind: 'entity', mode: 'move' })}
                          onCopy={() => setMoveModal({ count: c, kind: 'entity', mode: 'copy' })}
                          onShare={() => { if (tpl) onShare && onShare(tpl); }}
                          onDelete={() => deleteEntities(visibleSelectedIds)}
                        />
                      </span>
                    );
                  })()}
                </div>
                {(tpl.roster.length > 5 || entitySearch) && (
                  <div className="templates-mobile-entity-search">
                    <Search label="Search entities" placeholder="Search entities..." value={entitySearch}
                      onChange={setEntitySearch} width="100%" dismissActionSelector="[data-search-dismiss-action]" />
                  </div>
                )}
                {mobileVisibleEntities.length === 0 ? (
                  <div className="templates-mobile-empty">
                    {entityQuery ? 'No entities match your search.' : 'No entities yet. Tap + to add one.'}
                    <ClearSearch query={entitySearch} onClear={() => setEntitySearch('')} center />
                  </div>
                ) : (
                  <SortableRearrangeList ids={mobileVisibleEntities.map((r) => r.id)} onReorder={reorderEntities} gap={7}>
                    {mobileVisibleEntities.map((r) => {
                      const c = roleColors[r.id]?.color || r.color || '#8c8c8a';
                      const op = roleColors[r.id]?.opacity ?? 0.35;
                      const rowBorderColor = !!matchFill[r.id] ? c : ((borderColors[r.id] || {}).color || c);
                      const isOpen = openColor === r.id;
                      const showPanel = isOpen || foldingColor === r.id;
                      const isSel = selEntities.has(r.id);
                      return (
                        <SortableRearrangeRow key={`mobile-entity-${r.id}`} id={r.id}>
                          {({ attributes, listeners, isDragging }) => (
                            <>
                              <SwipeActionsRow label={r.role} disabled={entityEdit || isOpen} actions={entitySwipeActions(r)}>
                              {/* Same rules as a category row (owner 2026-10-01):
                                  a tap on the row opens / closes its colour
                                  panel; the name renames only while the panel
                                  is open; Select mode ticks the row. */}
                              <div
                                data-drag-rearrange-row
                                data-entity-row
                                data-held-menu=""
                                onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setEntityMenu({ id: r.id, rect: { left: event.clientX, right: event.clientX + 150, top: event.clientY, bottom: event.clientY } }); }}
                                className={`templates-mobile-entity-row${isOpen ? ' is-open' : ''}${entityEdit ? ' is-selecting' : ''}${entityEdit && isSel ? ' is-selected' : ''}`}
                                aria-expanded={entityEdit ? undefined : isOpen}
                                onClick={(e) => { if (entityEdit) toggleEntitySel(r.id); else foldColor(isOpen ? null : r.id, e.currentTarget); }}
                                {...keyboardControlProps()}
                                aria-label={r.role}
                              >
                                <DragRearrangeHandle {...attributes} {...listeners} isDragging={isDragging} style={{ width: 24, height: 24 }} collapseOpen={isOpen && foldingColor !== r.id} onCollapse={() => foldColor(null)} />
                                <button
                                  type="button"
                                  aria-label="Edit color" {...tip('Edit color')}
                                  onClick={(e) => { if (entityEdit) return; e.stopPropagation(); foldColor(isOpen ? null : r.id, e.currentTarget); }}
                                  style={{ '--entity-color': c, '--entity-border-color': rowBorderColor }}
                                ><span aria-hidden="true" /></button>
                                <span className="hub-autowidth templates-mobile-entity-name" data-value={r.role || 'Entity name'}>
                                  <input
                                    size={1}
                                    className="templates-mobile-inline-input hub-rename"
                                    data-entity-name-id={r.id}
                                    defaultValue={r.role}
                                    key={`mobile-entity-${r.id}:${r.role}`}
                                    placeholder="Entity name"
                                    onClick={(e) => e.stopPropagation()}
                                    onInput={syncAutoWidth}
                                    onBlur={(e) => { commitRequiredRow(e.currentTarget, r.role, ENTITY_BLANK_HINT, (v) => renameEntity(r.id, v)); syncAutoWidth(e); }}
                                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = r.role; e.currentTarget.blur(); } }}
                                  />
                                </span>
                                {entityEdit ? (
                                  <i className={`templates-mobile-check ${isSel ? 'checked' : ''}`}>{isSel ? <Icon name="check" size={11} /> : null}</i>
                                ) : (
                                  /* Match the whole height of the entity row. */
                                  <button
                                    aria-haspopup="menu"
                                    type="button"
                                    className="templates-mobile-more"
                                    aria-label="More" aria-description={r.name} {...tip('More')}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      setEntityMenu((m) => (m && m.id === r.id ? null : { id: r.id, rect }));
                                    }}
                                  ><Icon name="more" size={14} /></button>
                                )}
                              </div>
                              </SwipeActionsRow>
                              {showPanel ? (() => {
                                const layer = layerTab[r.id] || 'fill';
                                const match = !!matchFill[r.id];
                                const fillData = { color: c, opacity: op };
                                const borderData = borderColors[r.id] || { color: c, opacity: op };
                                const isBorderMatched = layer === 'border' && match;
                                const activeData = isBorderMatched ? fillData : (layer === 'border' ? borderData : fillData);
                                const applyColor = (color, opacity) => {
                                  if (isBorderMatched) return;
                                  if (sameEntityColour(activeData, color, opacity)) return;
                                  if (layer === 'border') setBorderColors({ ...borderColors, [r.id]: { color, opacity } });
                                  else {
                                    setRoleColors({ ...roleColors, [r.id]: { color, opacity } });
                                    setEntityColor(r.id, color);
                                  }
                                  markEdited();
                                };
                                return (
                                  /* UX 2026-09-23 (owner: the phone picker
                                     and its tabs must "match desktop, where
                                     it's not a box within a box"). The same
                                     picker as the desktop panel: the row's
                                     panel paints the surface (chrome off), the
                                     picker draws its own Fill / Border tabs,
                                     and Match fill is the Border tab's first
                                     grid cell, so nothing moves between tabs. */
                                  <div className="templates-mobile-color-panel" data-entity-color-panel data-folding={foldingColor === r.id ? (foldIsSwitch ? 'switch' : 'true') : undefined}>
                                    <CompactColorPicker
                                      color={activeData.color}
                                      opacity={activeData.opacity}
                                      onChange={applyColor}
                                      onClose={(event) => {
                                    // A press on ANOTHER entity's colour dot is a switch, not a
                                    // close: its click follows ~100ms later and runs the switch.
                                    // Folding here first made the click restart the fold (a jump).
                                    if (isEntitySwitchPress(event)) return;
                                    foldColor(null);
                                  }}
                                      dismissInsideSelector="[data-entity-color-panel], [data-sortable-rearrange-item]:has([data-entity-color-panel])"
                                      platform="phone"
                                      denseLayout
                                      chrome={false}
                                      tabs={{
                                        items: [{ id: 'fill', label: 'Fill' }, { id: 'border', label: 'Border' }],
                                        active: layer,
                                        onSelect: (k) => setLayerTab({ ...layerTab, [r.id]: k }),
                                      }}
                                      firstPreset={layer === 'border' ? {
                                        kind: 'match', color: c, opacity: op, linked: match,
                                        onToggle: () => { setMatchFill({ ...matchFill, [r.id]: !match }); markEdited(); },
                                      } : 'transparent'}
                                      locked={isBorderMatched}
                                    />
                                  </div>
                                );
                              })() : null}
                            </>
                          )}
                        </SortableRearrangeRow>
                      );
                    })}
                  </SortableRearrangeList>
                )}
                <AutoCompleteSwitch phone template={tpl} onAddComplete={addCompleteEntity} onToggle={() => mutateTpl(tpl.id, (t) => { const { autoComplete: _a, ...rest } = t; return autoCompleteOn(t) ? { ...rest, autoComplete: false } : rest; })} />
                    </section>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            templatesEmptyState
          )}
        </div>
        </div>
      </div>
    </HubShell>

    {/* ---------- Per-row "more" menus — portalled, fixed-position ---------- */}
    {tplMenu && (() => {
      const t = rich.find((x) => x.id === tplMenu.id);
      if (!t) return null;
      return (
        <MoreMenu
          anchorRect={tplMenu.rect}
          onClose={() => setTplMenu(null)}
          items={[
            // One order in every ⋮ menu here: Rename, then the selection bar's
            // Duplicate, Move, Copy, Share, then Delete. (A template has no other
            // place to be copied to, so it has Duplicate only.)
            { label: 'Rename', onClick: () => {
              setTplEdit(false);
              if (t.id === tpl?.id && (!mobileLayoutActive() || mobileTemplateOpen)) { focusVisibleField('input[data-template-title]'); return; }
              flushSync(() => {
                setSelected(t.id);
                setOpenCat(-1);
                setOpenMod(0);
                if (mobileLayoutActive()) { captureMobileTemplateList(); setTemplateContentSearch(''); setMobileTemplateOpen(true); }
              });
              focusVisibleField('input[data-template-title]');
            } },
            { label: 'Duplicate', onClick: () => duplicateTemplates(new Set([t.id])) },
            { label: 'Share', onClick: () => onShare && onShare(t) },
            { label: 'Delete', danger: true, onClick: () => deleteTemplates(new Set([t.id])) },
          ]}
        />
      );
    })()}
    {entityMenu && tpl && (() => {
      const ent = tpl.roster.find((x) => x.id === entityMenu.id);
      if (!ent) return null;
      return (
        <MoreMenu
          anchorRect={entityMenu.rect}
          onClose={() => setEntityMenu(null)}
          items={[
            { label: 'Rename', onClick: () => { focusVisibleField(`input[data-entity-name-id="${ent.id}"]`); } },
            { label: 'Duplicate', onClick: () => duplicateEntities(new Set([ent.id])) },
            { label: 'Move', onClick: () => { setSelEntities(new Set([ent.id])); setMoveModal({ count: 1, kind: 'entity', mode: 'move', name: ent.role }); } },
            { label: 'Copy', onClick: () => { setSelEntities(new Set([ent.id])); setMoveModal({ count: 1, kind: 'entity', mode: 'copy', name: ent.role }); } },
            { label: 'Share', onClick: () => { if (tpl) onShare && onShare(tpl); } },
            { label: 'Delete', danger: true, onClick: () => deleteEntities(new Set([ent.id])) },
          ]}
        />
      );
    })()}

    {catMenu && tpl && (() => {
      const ci = visibleCats.findIndex((x) => x.id === catMenu.id);
      if (ci < 0) return null;
      const cat = visibleCats[ci];
      return (
        <MoreMenu
          anchorRect={catMenu.rect}
          onClose={() => setCatMenu(null)}
          items={[
            { label: 'Rename', onClick: () => {
              // A closed phone row ignores taps on its name; opening it first
              // makes the field live for the next tap too.
              if (openCat !== ci && mobileLayoutActive()) flushSync(() => setOpenCat(ci));
              focusVisibleField(`input[data-category-name-id="${cat.id}"]`);
            } },
            { label: 'Duplicate', onClick: () => duplicateCategories(new Set([cat.id])) },
            { label: 'Move', onClick: () => { setSelCats(new Set([cat.id])); setMoveModal({ count: 1, kind: 'category', mode: 'move', name: cat.name }); } },
            { label: 'Copy', onClick: () => { setSelCats(new Set([cat.id])); setMoveModal({ count: 1, kind: 'category', mode: 'copy', name: cat.name }); } },
            { label: 'Share', onClick: () => onShare?.(tpl) },
            { label: 'Delete', danger: true, onClick: () => deleteCategories(new Set([cat.id])) },
          ]}
        />
      );
    })()}
    {modMenu && tpl && (() => {
      const mod = orderedMods.find((x) => x.id === modMenu.id);
      if (!mod) return null;
      return (
        <MoreMenu
          anchorRect={modMenu.rect}
          onClose={() => setModMenu(null)}
          items={[
            // flushSync: the rename field mounts and takes focus inside this
            // tap, so a phone raises its keyboard.
            { label: 'Rename', onClick: () => flushSync(() => setModRename(mod.id)) },
            { label: 'Duplicate', onClick: () => duplicateModules(new Set([mod.id])) },
            { label: 'Move', onClick: () => { setSelMods(new Set([mod.id])); setMoveModal({ count: 1, kind: 'module', mode: 'move', name: mod.name }); } },
            { label: 'Copy', onClick: () => { setSelMods(new Set([mod.id])); setMoveModal({ count: 1, kind: 'module', mode: 'copy', name: mod.name }); } },
            { label: 'Share', onClick: () => onShare?.(tpl) },
            { label: 'Delete', danger: true, onClick: () => deleteModules(new Set([mod.id])) },
          ]}
        />
      );
    })()}

    {/* KAL-44 — Archive checklist item confirmation modal.
        Opened when the user tries to delete an active item that has
        survey-marker responses. Cancel leaves the item untouched. Archive
        marks it `archived: true` with a label snapshot so old marker
        responses still render under the marker UI's "Archived" section. */}
    {archiveConfirm && createPortal(
      <div
        data-testid="archive-confirm-modal"
        onClick={() => setArchiveConfirm(null)}
        style={{ position: 'fixed', inset: 0, background: 'var(--overlay-scrim)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 5100 }}
      >
        <div
          ref={archiveModalRef}
          role="dialog"
          aria-modal="true"
          aria-label="Archive checklist item?"
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          style={{
            width: 440, maxWidth: 'calc(100vw - 32px)',
            background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-dialog)',
            padding: '18px 20px 14px', boxShadow: 'var(--shadow-dialog)',
            fontFamily: 'var(--font-ui)', color: 'var(--text-1)',
          }}
        >
          <h3 style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--text-1)' }}>
            Archive checklist item?
          </h3>
          <p style={{ margin: '0 0 6px', fontSize: 13, lineHeight: 1.55, color: 'var(--text-2)' }}>
            <strong style={{ color: 'var(--text-1)' }}>{archiveConfirm.usage}</strong>
            {' '}
            {archiveConfirm.usage === 1 ? 'survey marker has' : 'survey markers have'}
            {' '}responses for <em style={{ color: 'var(--text-1)' }}>{archiveConfirm.label || 'this item'}</em>.
          </p>
          <p style={{ margin: '0 0 16px', fontSize: 13, lineHeight: 1.55, color: 'var(--text-3)' }}>
            Archiving keeps those responses as historical data, but the item won't appear for new markers. You can permanently delete the archived item later from the Archived section.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button
              type="button"
              data-testid="archive-confirm-cancel"
              onClick={() => setArchiveConfirm(null)}
              className="hub-btn"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="archive-confirm-archive"
              onClick={() => {
                const { moduleIndex = openMod, categoryIndex, itemId } = archiveConfirm;
                archiveItemInModule(moduleIndex, categoryIndex, itemId);
                setArchiveConfirm(null);
              }}
              className="hub-btn hub-btn--primary"
            >
              Archive
            </button>
          </div>
        </div>
      </div>,
      document.body,
    )}

    {/* Edit modules modal */}
    {modEdit && tpl && (() => {
      const mods = orderedMods;
      const selCount = selMods.size;
      return (
        <div
          onClick={() => setModEdit(false)}
          style={{ position: 'fixed', inset: 0, background: 'var(--overlay-scrim)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}
        >
          <div
            ref={modEditModalRef}
            className="templates-module-edit-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Edit modules"
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
            style={{ width: 400, maxWidth: 'calc(100vw - 24px)', maxHeight: 'calc(100dvh - 32px)', overflow: 'hidden', display: 'flex', flexDirection: 'column', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-dialog)' }}
          >
            <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <h3 style={{ margin: 0, fontSize: 13, fontWeight: 700, letterSpacing: '-0.025em', flex: 'none', color: 'var(--text-1)', fontFamily: 'var(--font-ui)' }}>Edit modules</h3>
              <div className="templates-module-edit-search" style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--surface-0)', border: '1px solid var(--border-strong)', borderRadius: 6, padding: '4px 8px', height: 26, boxSizing: 'border-box', flex: 1, maxWidth: 220 }}>
                <Icon name="search" size={12} color="var(--text-3)" />
                <input
                  value={modSearch}
                  onChange={(e) => setModSearch(e.currentTarget.value)}
                  placeholder="Search modules..."
                  style={{ background: 'transparent', border: 0, outline: 'none', color: 'var(--text-1)', fontFamily: 'inherit', fontSize: 12, flex: 1, width: '100%', padding: 0 }}
                />
              </div>
            </div>
            <div className="slim-scroll" style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 420, overflowY: 'auto', flex: '0 1 auto', minHeight: 0 }}>
              {visibleMods.length === 0 && (
                <div className="meta" style={{ padding: '14px 4px', fontSize: 12, color: 'var(--text-3)' }}>
                  {mods.length === 0 ? 'No modules yet.' : 'No modules match your search.'}
                  {mods.length > 0 && <ClearSearch query={modSearch} onClear={() => setModSearch('')} />}
                </div>
              )}
              <SortableRearrangeList
                ids={visibleMods.map((mod) => mod.id)}
                onReorder={(activeId, overId) => {
                  const from = mods.findIndex((mod) => mod.id === activeId);
                  const to = mods.findIndex((mod) => mod.id === overId);
                  reorderMods(from, to);
                }}
                gap={4}
              >
              {visibleMods.map((mod) => {
                const isSel = selMods.has(mod.id);
                return (
                  <SortableRearrangeRow key={mod.id} id={mod.id}>
                    {({ attributes, listeners, isDragging }) => (
                      <div
                        data-drag-rearrange-row
                        style={{
                          display: 'grid', gridTemplateColumns: '24px 14px 1fr auto', gap: 10,
                          alignItems: 'center', padding: '7px 8px', borderRadius: 6,
                          background: isSel ? 'var(--surface-2)' : 'var(--surface-1)',
                          border: '1px solid var(--border)',
                          transition: isDragging ? 'none' : 'background 0.15s ease, opacity 0.15s ease',
                        }}
                      >
                        <DragRearrangeHandle
                          {...attributes}
                          {...listeners}
                          isDragging={isDragging}
                        />
                        <span {...checkboxProps(isSel, () => toggleModSel(mod.id), `Select ${mod.name}`)} onClick={() => toggleModSel(mod.id)} data-drag-keep-fill style={{ width: 14, height: 14, border: `1.4px solid ${isSel ? 'var(--accent)' : 'var(--border-strong)'}`, background: isSel ? 'var(--accent)' : 'transparent', borderRadius: 'var(--radius-check)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {isSel && <Icon name="check" size={10} color="var(--accent-text)" />}
                        </span>
                        <input
                          className="templates-module-edit-name"
                          data-module-name-id={mod.id}
                          aria-label={`Module name, ${mod.name}`}
                          defaultValue={mod.name}
                          key={mod.id + ':' + mod.name}
                          onBlur={(e) => { if (isBlank(e.currentTarget.value)) e.currentTarget.value = mod.name; renameModule(mod.id, e.currentTarget.value); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = mod.name; e.currentTarget.blur(); } }}
                          style={{ background: 'transparent', color: 'var(--text-1)', font: 'inherit', fontSize: 13, fontWeight: 500, padding: '4px 0', width: '100%', outline: 'none' }}
                        />
                        <span style={{ fontSize: 10, color: 'var(--text-3)', fontFamily: '"JetBrains Mono", ui-monospace, monospace' }}>{(mod.categories || []).length}</span>
                      </div>
                    )}
                  </SortableRearrangeRow>
                );
              })}
              </SortableRearrangeList>
            </div>
            <div style={{ padding: '0 10px 8px', flex: 'none' }}>
              <button onClick={addModule} style={{ width: '100%', padding: '6px 10px', border: '1px dashed var(--border-strong)', background: 'transparent', color: 'var(--text-3)', borderRadius: 2, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                <Icon name="plus" size={13} /> <span>New module</span>
              </button>
            </div>
            <div className="templates-module-edit-actions" style={{ padding: '10px 12px', borderTop: '1px solid var(--border)', background: 'var(--surface-1)', display: 'flex', gap: 6, alignItems: 'center', flex: 'none' }}>
              <SelectModeButtons
                phone={mobileLayoutActive()}
                tooltipPlacement="above"
                count={selCount}
                allSelected={selCount === visibleMods.length && visibleMods.length > 0}
                onToggleAll={() => { const allSel = selCount === visibleMods.length; setSelMods(allSel ? new Set() : new Set(visibleMods.map((m) => m.id))); }}
                onDuplicate={() => duplicateModules(selMods)}
                onMove={() => setMoveModal({ count: selCount, kind: 'module', mode: 'move' })}
                onCopy={() => setMoveModal({ count: selCount, kind: 'module', mode: 'copy' })}
                onShare={() => { if (tpl) onShare && onShare(tpl); }}
                onDelete={() => deleteModules(selMods)}
              />
              <span style={{ flex: 1 }} />
              <button onClick={() => setModEdit(false)} className="hub-btn hub-btn--primary">Done</button>
            </div>
          </div>
        </div>
      );
    })()}

    {/* Move or Copy modal - opened already set to the button that opened it
        (owner 2026-10-02 split the one Move/Copy action into Move and Copy). */}
    {moveModal && tpl && (
      <div
        onClick={closeMoveModal}
        style={{ position: 'fixed', inset: 0, background: 'var(--overlay-scrim)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 5400 }}
      >
        <div
          ref={moveModalRef}
          role="dialog"
          aria-modal="true"
          aria-label={moveModal.mode === 'copy' ? 'Copy items' : 'Move items'}
          data-modal-focus-layer="true"
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          style={{ width: 420, maxWidth: 'calc(100vw - 24px)', overflow: 'hidden', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-dialog)' }}
        >
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <p style={{ margin: 0, fontSize: 11, letterSpacing: 0, color: 'var(--text-3)', fontWeight: 600, fontFamily: 'var(--font-ui)' }}>{moveModal.mode === 'copy' ? 'Copy' : 'Move'}</p>
              <h3 style={{ fontSize: 14, fontWeight: 700, margin: '2px 0 0', color: 'var(--text-1)', letterSpacing: '-0.025em', fontFamily: 'var(--font-ui)' }}>{moveModalHeading(moveModal)}</h3>
            </div>
            <button ref={moveModalCloseRef} onClick={closeMoveModal} aria-label="Close" {...tip('Close')} className="hub-icon-btn"><Icon name="close" size={13} /></button>
          </div>
          {/* Destination fields depend on WHAT is being moved/copied:
              - Category → pick a Destination Template, then a Destination
                Module within it (a category lives inside a module).
              - Module  → pick a Destination Template only (a module lives
                inside a template).
              - Entity  → pick a Destination Template only (an entity
                belongs to a template).
              There is never a "Destination Category" — nothing lives
              inside a checklist category. */}
          <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ fontSize: 12, color: 'var(--text-3)' }}>Destination template</label>
            <ValueSelect
              label="Destination template"
              value={moveDestTpl}
              onChange={setMoveDestTpl}
              placeholder="Choose a template…"
              options={rich.map((t) => ({ value: t.id, label: t.name }))}
            />
            {moveModal.kind === 'category' && (() => {
              const destT = rich.find((t) => t.id === moveDestTpl);
              const mods = destT ? destT.modules : [];
              return (
                <>
                  <label style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8 }}>Destination module</label>
                  <ValueSelect
                    label="Destination module"
                    value={moveDestMod}
                    onChange={setMoveDestMod}
                    placeholder={mods.length ? 'Choose a module…' : 'This template has no modules'}
                    disabled={mods.length === 0}
                    options={mods.map((m) => ({ value: m.id, label: m.name }))}
                  />
                </>
              );
            })()}
          </div>
          {moveError && <p role="alert" style={{ color: 'var(--danger)', padding: '0 16px', fontSize: 13 }}>{moveError}</p>}
          <div data-on-ground="" style={{ padding: '12px 14px', borderTop: '1px solid var(--border)', background: 'var(--surface-1)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button onClick={closeMoveModal} className="hub-btn">Cancel</button>
            <button onClick={() => {
              const ids = moveModal.kind === 'category' ? selCats : moveModal.kind === 'module' ? selMods : selEntities;
              if (ids.size !== moveModal.count) {
                setMoveError('The list changed. Close this window and select the items again.');
                return;
              }
              const result = transferTemplateItems(rich, { kind: moveModal.kind, mode: moveModal.mode, sourceTemplateId: tpl.id, sourceModuleId: orderedMods[openMod]?.id, destinationTemplateId: moveDestTpl, destinationModuleId: moveDestMod, ids: [...ids] }, newId, liveEntityStyle);
              if (!result.ok) { setMoveError(result.reason); return; }
              const openModuleId = orderedMods[openMod]?.id;
              setOpenMod(Math.max(0, (result.templates.find((t) => t.id === tpl.id)?.modules || []).findIndex((m) => m.id === openModuleId)));
              setRich(result.templates); markEdited();
              seedClonedEntityStyles(result.entities.map((entity) => ({ id: entity.id, style: entity })));
              setSelCats(new Set()); setSelMods(new Set()); setSelEntities(new Set());
              if (moveModal.kind !== 'entity') setOpenCat(-1);
              closeMoveModal();
            }} className="hub-btn hub-btn--primary">{moveModal.mode === 'copy' ? 'Copy' : 'Move'}</button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
