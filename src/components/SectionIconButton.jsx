/**
 * SectionIconButton.jsx — the ONE control for a section header action.
 *
 * Owner ruling 2026-10-02 (reversing 2026-10-01's quiet words): section header
 * actions such as "Select" and "+ Category" are ICONS, not words — "The icons
 * looked way better." Every list header that offers them puts them on the
 * label row, right-aligned, always in this order:
 *
 *   LABEL count ............................ [Select] [Add]
 *
 * The pair is fixed here so no screen invents its own glyph or size:
 *   select -> list-checks, add -> plus (from the editor proposal the owner
 *   picked the icons from). A header with a different action of the same
 *   kind (Edit, Export, Manage team) passes `icon`.
 *
 * The word lives in the accessible name and the tooltip ("Select",
 * "Add category", ...). A mode toggle (Select / Edit) passes `active` while
 * its mode is on: its name becomes "Done" (the caller passes that label) and
 * the glyph swaps to the edit-list rows with a check where the pen was
 * (editListDone, owner 2026-10-27) in the same calm ink - no gold, no disc
 * around it. The swap morphs (loadoutTransition): Edit's pen turns into the
 * check, Select's checks slide over to it.
 *
 * `word` swaps the glyph for a short word on the same box, ink and states
 * ("All" / "None" in a select-mode row, 13px/500).
 *
 * Tooltip: the app's shared chip (TooltipContext) - the viewer's host inside
 * a document, the hub's own host on the home screen (KAL-65). Only a render
 * with no host at all (a unit test) falls back to the native title.
 */
import { useContext, useState, useRef, useLayoutEffect } from 'react';
import {
  LOADOUT_MOTION, ROW_MOTION, afterPaint, attachLoadoutTransition, measureRevealRow, playRevealRowLeave, prefersReducedMotion,
} from '../utils/loadoutTransition';
import useLoadoutTransition from '../hooks/useLoadoutTransition';
import Icon from '../Icons.jsx';
import { TooltipContext } from './Tooltip.jsx';
import { selectAllState, selectModeActionState } from '../utils/disabledActions.js';
import { activateOrExplain } from '../utils/disabledReasonToast.js';
import './SectionIconButton.css';

export const SECTION_ACTION_ICONS = Object.freeze({
  select: 'listChecks',
  add: 'plus',
  // A list header's edit-mode toggle (owner 2026-10-02: not the Draw pencil).
  edit: 'editList',
  // The select-mode action row (SelectModeButtons below).
  duplicate: 'duplicate',
  move: 'moveTo',
  copy: 'copy',
  share: 'share',
  // Archive's own.
  restore: 'undo',
  delete: 'trash',
});

/** A mode toggle that is on shows this "Done" glyph, in the same ink. */
export const SECTION_DONE_ICON = 'editListDone';

export const SECTION_ICON_SIZES = Object.freeze({
  desktop: { hit: 28, glyph: 16 },
  phone: { hit: 44, glyph: 18 },
});

export default function SectionIconButton({
  action = 'add',
  icon,
  word,
  label,
  tooltip,
  active = false,
  phone = false,
  className = '',
  tooltipPlacement = 'below',
  // A Select / Edit toggle over an empty list (owner 2026-10-06): off, with
  // the reason as its tooltip. Never applies while the mode is on, so Done
  // always works.
  nothingToSelect = false,
  ...rest
}) {
  const bindTooltip = useContext(TooltipContext);
  const buttonRef = useRef(null);
  useLayoutEffect(() => {
    if (action !== 'select' && action !== 'edit') return undefined;
    const own = buttonRef.current?.parentElement;
    if (!own || own.classList.contains('section-icon-actions__loadout')) return undefined;
    // A hub panel header ("+ New project ... [Select]"): the whole line is the
    // loadout, so the gold button leaving for the select row (and coming back
    // on Done) animates with it instead of popping (owner 2026-10-27).
    const head = own.parentElement;
    const parent = head?.classList.contains('hub-section-head') ? head : own;
    // Set up once the panel has painted. Its first snapshot reads styles and
    // boxes, and inside the commit that opened the panel each read forced a
    // fresh style and layout pass of the whole new panel (~24 ms of a ~60 ms
    // frame on a rail panel toggle). After the paint the same reads are free.
    let undo = null;
    const attach = () => {
      if (!parent.isConnected) return;
      const layer = document.createElement('span');
      layer.className = 'section-icon-actions__ghosts';
      layer.setAttribute('data-loadout-ignore', '');
      layer.setAttribute('aria-hidden', 'true');
      const oldPosition = parent.style.position;
      if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
      parent.appendChild(layer);
      const detach = attachLoadoutTransition(parent, layer);
      undo = () => { detach?.(); layer.remove(); parent.style.position = oldPosition; };
    };
    const cancel = afterPaint(attach);
    return () => { cancel(); undo?.(); };
  }, [action]);
  // The phone header gives its search row to the select actions (hub.css,
  // SELECT MODE). The row now leaves and comes back the way the tool bar's
  // row 2 does - it sinks and fades as the actions grow in, and comes back
  // down into place on Done as they shrink out - instead of vanishing and
  // popping back (owner 2026-10-27). Rows marked data-select-reveal in the
  // data-select-reveal-host around this toggle; only the ones select mode
  // hides.
  const revealRef = useRef({ shown: [], hidden: [] });
  useLayoutEffect(() => {
    if (action !== 'select' && action !== 'edit') return undefined;
    const button = buttonRef.current;
    const host = button?.closest('[data-select-reveal-host]');
    if (!host) return undefined;
    const rows = () => [...host.querySelectorAll('[data-select-reveal]')];
    const state = revealRef.current;
    if (active) {
      const hidden = rows().filter((row) => !row.getClientRects().length);
      state.hidden = hidden;
      const seen = state.shown.filter((entry) => hidden.includes(entry.row));
      state.shown = [];
      if (!prefersReducedMotion()) seen.forEach((entry) => playRevealRowLeave(entry, host));
      return undefined;
    }
    const back = state.hidden.filter((row) => row.isConnected && row.getClientRects().length);
    state.hidden = [];
    if (!prefersReducedMotion()) {
      for (const row of back) {
        row.animate?.([{ opacity: 0, translate: `0px ${-ROW_MOTION.inTravelPx}px` }, { opacity: 1, translate: '0px 0px' }], {
          // A beat after the actions start shrinking, so the two rows hardly
          // overlap.
          duration: ROW_MOTION.inMs, delay: LOADOUT_MOTION.durationMs / 2, easing: ROW_MOTION.inEasing, fill: 'backwards',
        });
      }
    }
    // Where each row is drawn, for the copy that leaves when Select is
    // pressed (measured again as the press starts, in case it moved).
    const measure = () => { state.shown = rows().map(measureRevealRow).filter(Boolean); };
    measure();
    button.addEventListener('pointerdown', measure, true);
    button.addEventListener('keydown', measure, true);
    return () => {
      button.removeEventListener('pointerdown', measure, true);
      button.removeEventListener('keydown', measure, true);
    };
  }, [action, active]);
  const empty = Boolean(nothingToSelect) && !active;
  const tip = empty
    ? (typeof nothingToSelect === 'string' ? nothingToSelect : 'Nothing to select')
    : (tooltip || label);
  const tipProps = bindTooltip ? bindTooltip(tip, tooltipPlacement) : { title: tip };
  const size = phone ? SECTION_ICON_SIZES.phone : SECTION_ICON_SIZES.desktop;
  return (
    <button
      ref={buttonRef}
      type="button"
      data-glyph-only=""
      data-section-action={action}
      data-morph-icon={word ? undefined : (active ? SECTION_DONE_ICON : (icon || SECTION_ACTION_ICONS[action]))}
      aria-label={label}
      className={`section-icon-btn${word ? ' is-word' : ''}${phone ? ' is-phone' : ''}${active ? ' is-active' : ''}${className ? ` ${className}` : ''}`}
      {...tipProps}
      {...rest}
      {...(empty ? { disabled: true, onClick: undefined } : null)}
    >
      {word
        ? <span className="section-icon-btn__word">{word}</span>
        : <Icon name={active ? SECTION_DONE_ICON : (icon || SECTION_ACTION_ICONS[action] || 'plus')} size={size.glyph} color="currentColor" />}
    </button>
  );
}

/** The right-aligned row that holds a header's icons, [Select] then [Add]. */
export function SectionIconActions({ phone = false, className = '', children, ...rest }) {
  const [slot, setSlot] = useState(null);
  const [layer, setLayer] = useState(null);
  useLoadoutTransition(slot, layer);
  return (
    <span className={`section-icon-actions${phone ? ' is-phone' : ''}${className ? ` ${className}` : ''}`} {...rest}>
      <span ref={setSlot} className="section-icon-actions__loadout">{children}</span>
      <span ref={setLayer} className="section-icon-actions__ghosts" aria-hidden="true" data-loadout-ignore="" />
    </span>
  );
}

/**
 * The select-mode action row (owner 2026-10-02): once Select is on, a list
 * header shows, in this order and nowhere else defined,
 *
 *   [All] [Duplicate] [Move] [Copy] [Share] [Delete] ... then the caller's Done
 *
 * every one a SectionIconButton - same box, glyph, ink and hover / press as
 * Select / Add / Done. "All" stays a word (it reads "None" once everything is
 * picked). An action whose handler is not passed is left out (a template
 * list cannot be moved; a project list has no Move / Copy).
 *
 * Owner 2026-10-06: with nothing selected the actions are DISABLED and look it
 * (states.css section 6: --disabled-ink, no hover, no press, not-allowed), and
 * their tooltip says what is missing ("Select something to delete"). `can`
 * turns one action off for a selection that does not support it - false, or
 * the reason as a string ({ share: 'Share one project at a time' }). "All"
 * stays enabled whenever there is something to pick (`total`, optional).
 * The rules are src/utils/disabledActions.js.
 */
export const SELECT_MODE_ACTIONS = Object.freeze([
  { key: 'duplicate', label: 'Duplicate', handler: 'onDuplicate' },
  { key: 'move', label: 'Move', handler: 'onMove' },
  { key: 'copy', label: 'Copy', handler: 'onCopy' },
  { key: 'share', label: 'Share', handler: 'onShare' },
  { key: 'restore', label: 'Restore', handler: 'onRestore' },
  { key: 'delete', label: 'Delete', handler: 'onDelete' },
]);

export function SelectModeButtons({
  phone = false,
  count = 0,
  total,
  allSelected = false,
  onToggleAll,
  can = {},
  tooltipPlacement = 'below',
  deleteProps,
  ...handlers
}) {
  const all = selectAllState({ total, allSelected });
  return (
    <>
      {onToggleAll ? (
        <SectionIconButton
          phone={phone}
          action="all"
          word={allSelected ? 'None' : 'All'}
          label={allSelected ? 'Select none' : 'Select all'}
          tooltip={all.tooltip}
          tooltipPlacement={tooltipPlacement}
          disabled={!all.enabled}
          onClick={() => { if (all.enabled) onToggleAll(); }}
        />
      ) : null}
      {SELECT_MODE_ACTIONS.map(({ key, label, handler }) => {
        if (typeof handlers[handler] !== 'function') return null;
        const state = selectModeActionState(key, label, { count, can: can[key] });
        // Off for a permission reason (a string `can`): still tappable, so a
        // phone user gets the reason as a toast instead of a hover tip.
        const reasoned = !state.enabled && count > 0 && typeof can[key] === 'string' && Boolean(can[key]);
        return (
          <SectionIconButton
            key={key}
            phone={phone}
            action={key}
            label={label}
            tooltip={state.tooltip}
            disabled={!state.enabled && !reasoned}
            aria-disabled={reasoned ? true : undefined}
            className={key === 'delete' ? 'is-danger' : ''}
            tooltipPlacement={tooltipPlacement}
            onClick={() => { if (state.enabled || reasoned) activateOrExplain(reasoned ? state.tooltip : null, handlers[handler]); }}
            {...(key === 'delete' ? deleteProps : null)}
          />
        );
      })}
    </>
  );
}
