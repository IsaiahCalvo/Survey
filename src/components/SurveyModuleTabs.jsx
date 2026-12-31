// The Survey panel's module tabs on desktop (owner 2026-10-26):
//  - as many tabs as fit, then a "+N" menu with the rest (no sideways scroll
//    hiding modules past the panel's edge); the open module is always shown;
//  - drag a tab to reorder the modules, the same as the module tabs on the
//    home Templates page; the order is the template's, so both places match.
import { useCallback, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CALM_STRIP_AUTO_SCROLL } from '../reorder/dragAutoScroll.js';
import { restrictToHorizontalAxis } from '../reorder/axisLock.js';
import useTabOverflow from '../reorder/useTabOverflow.js';
import { dragGlide } from '../reorder/dragMotion.js';
import useDropSettle from '../reorder/useDropSettle.js';
import { TAB_LIFT_MS, useHeldTab } from '../tabs/heldTab.js';
import ListItemContextMenu from './ListItemContextMenu';
import Icon from '../Icons';

const nameOf = (module) => module?.name || 'Untitled module';

// A held tab stays inside the tab row (the row clips what passes its edge).
const keepInRow = ({ transform, draggingNodeRect, containerNodeRect }) => {
  if (!draggingNodeRect || !containerNodeRect) return transform;
  const minX = containerNodeRect.left - draggingNodeRect.left;
  const maxX = containerNodeRect.right - draggingNodeRect.right;
  return { ...transform, x: Math.min(Math.max(transform.x, minX), maxX) };
};
const MODIFIERS = [restrictToHorizontalAxis, keepInRow];

function ModuleTab({ module, isActive, canDrag, onSelect }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: module.id, disabled: !canDrag, transition: dragGlide() });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      // dnd-kit's attributes call every sortable a button; these are tabs.
      role="tab"
      // ...and mark a tab that can't be dragged aria-disabled, which drew it
      // in disabled ink. It can still be picked.
      aria-disabled={undefined}
      aria-selected={isActive}
      aria-roledescription={canDrag ? 'draggable tab' : undefined}
      data-survey-module-tab={module.id}
      data-drag-lifted={isDragging ? '' : undefined}
      className={isActive ? 'is-active' : undefined}
      onClick={() => onSelect(module.id)}
      style={{
        // Translate only: a scale would stretch the label of a wider or
        // narrower neighbour's slot (the owner's "stretched and compacted").
        transform: CSS.Translate.toString(transform),
        transition: isDragging ? undefined : transition,
        position: 'relative',
        zIndex: isDragging ? 2 : undefined,
        touchAction: canDrag ? 'none' : undefined,
      }}
    >
      <span>{nameOf(module)}</span>
    </button>
  );
}

export default function SurveyModuleTabs({ modules, activeId, onSelect, onReorder }) {
  const rowRef = useRef(null);
  const measureRef = useRef(null);
  const moreRef = useRef(null);
  const [menu, setMenu] = useState(null);
  const ids = useMemo(() => modules.map((module) => module.id), [modules]);
  const byId = useMemo(() => new Map(modules.map((module) => [module.id, module])), [modules]);
  const contentKey = modules.map(nameOf).join('\u0000');
  const { visible, hidden } = useTabOverflow({ ids, activeId, rowRef, measureRef, contentKey });
  const canDrag = typeof onReorder === 'function' && modules.length > 1;
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const noteDrop = useDropSettle('data-survey-module-tab');
  const handleDragEnd = useCallback(({ active, over }) => {
    noteDrop(active.id);
    if (!over || active.id === over.id) return;
    flushSync(() => onReorder?.(active.id, over.id));
  }, [noteDrop, onReorder]);

  return (
    <div ref={rowRef} className="survey-rail__tabs survey-rail__tabs--fit" role="tablist" aria-label="Modules">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={MODIFIERS}
        autoScroll={CALM_STRIP_AUTO_SCROLL}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={visible} strategy={horizontalListSortingStrategy}>
          {visible.map((id) => (
            <ModuleTab key={id} module={byId.get(id)} isActive={id === activeId} canDrag={canDrag} onSelect={onSelect} />
          ))}
        </SortableContext>
      </DndContext>
      {hidden.length > 0 && (
        <button
          ref={moreRef}
          type="button"
          className="survey-rail__tabs-more"
          aria-haspopup="menu"
          aria-expanded={Boolean(menu)}
          aria-label={`${hidden.length} more module${hidden.length === 1 ? '' : 's'}`}
          onClick={() => {
            const box = moreRef.current?.getBoundingClientRect();
            setMenu(menu ? null : { x: box ? box.right - 180 : 0, y: box ? box.bottom + 4 : 0 });
          }}
        >
          <span>+{hidden.length}</span>
          <Icon name="chevronDown" size={12} color="currentColor" />
        </button>
      )}
      {/* The hidden copy the row is measured from (same classes as above). */}
      <div ref={measureRef} className="survey-rail__tabs survey-rail__tabs-measure" aria-hidden="true">
        {modules.map((module) => (
          <button key={module.id} type="button" tabIndex={-1} data-measure-tab={module.id} className={module.id === activeId ? 'is-active' : undefined}>
            <span>{nameOf(module)}</span>
          </button>
        ))}
        <button type="button" tabIndex={-1} data-measure-more="" className="survey-rail__tabs-more">
          <span>+{Math.max(hidden.length, 9)}</span>
          <Icon name="chevronDown" size={12} color="currentColor" />
        </button>
      </div>
      {menu && (
        <ListItemContextMenu
          point={menu}
          onClose={() => setMenu(null)}
          items={hidden.map((id) => ({ label: nameOf(byId.get(id)), icon: false, onClick: () => onSelect(id) }))}
        />
      )}
    </div>
  );
}

/* KAL-926 (owner 2026-12-12: the phone app matches the web one to one): the
   phone's module tabs reorder by drag too. The row scrolls sideways, so a
   quick swipe still scrolls it; holding a tab (the home Templates tabs'
   160ms) lifts it, then it follows the finger. Same order handler as the
   desktop tabs. */
function PhoneModuleTab({ module, isActive, canDrag, onSelect }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: module.id, disabled: !canDrag, transition: dragGlide() });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      role="tab"
      aria-disabled={undefined}
      aria-selected={isActive}
      aria-roledescription={canDrag ? 'draggable tab' : undefined}
      data-survey-module-tab={module.id}
      data-drag-lifted={isDragging ? '' : undefined}
      className={isActive ? 'is-active' : undefined}
      onClick={(event) => {
        // Bring a half-hidden tab into the row by scrolling the ROW sideways
        // only (scrollIntoView would also scroll the phone sheet, which can't
        // be scrolled back; owner 2026-10-01, "elements are colliding").
        const tab = event.currentTarget;
        const row = tab.parentElement;
        if (row) {
          const tabBox = tab.getBoundingClientRect();
          const rowBox = row.getBoundingClientRect();
          if (tabBox.left < rowBox.left) row.scrollLeft -= rowBox.left - tabBox.left;
          else if (tabBox.right > rowBox.right) row.scrollLeft += tabBox.right - rowBox.right;
        }
        onSelect(module.id);
      }}
      style={{
        transform: CSS.Translate.toString(transform),
        transition: isDragging ? undefined : transition,
        position: 'relative',
        zIndex: isDragging ? 2 : undefined,
        // A swipe still scrolls the row; only a held tab drags (dnd-kit's
        // advice for a sortable inside a scrolling list).
        touchAction: 'manipulation',
      }}
    >
      <span>{nameOf(module)}</span>
    </button>
  );
}

export function PhoneSurveyModuleTabs({ modules, activeId, onSelect, onReorder }) {
  const ids = useMemo(() => modules.map((module) => module.id), [modules]);
  const canDrag = typeof onReorder === 'function' && modules.length > 1;
  const sensors = useSensors(
    useSensor(TouchSensor, { activationConstraint: { delay: TAB_LIFT_MS, tolerance: 5 } }),
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const noteDrop = useDropSettle('data-survey-module-tab');
  const { lifted, meant } = useHeldTab();
  const handleDragEnd = useCallback((event) => {
    const { active, over } = event;
    noteDrop(active.id);
    // A tap that rested on the tab lifted it: it still picks the module.
    if (meant(event)) { onSelect(active.id); return; }
    if (!over || active.id === over.id) return;
    flushSync(() => onReorder?.(active.id, over.id));
  }, [meant, noteDrop, onReorder, onSelect]);
  return (
    <div className="mobile-survey-module-tabs" role="tablist" aria-label="Modules" data-phone-module-tabs="">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToHorizontalAxis]}
        autoScroll={CALM_STRIP_AUTO_SCROLL}
        onDragStart={(event) => lifted(event, handleDragEnd)}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
          {modules.map((module) => (
            <PhoneModuleTab key={module.id} module={module} isActive={module.id === activeId} canDrag={canDrag} onSelect={onSelect} />
          ))}
        </SortableContext>
      </DndContext>
    </div>
  );
}
