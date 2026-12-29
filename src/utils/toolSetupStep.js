// Nightly 'suite-match' (owner 2026-11-29): tools that ask something before
// they can be used (a setup step), and what the tool groups do around them.
//
// Owner: "the last annotation that was selected gets selected again as I go
// back into [the measuring] tool group, which was wall area. And if I don't
// want to use wall area and I just close it or hit cancel, it dismisses that
// tool group and I can never go back into it without just going into it."
//
// Root cause (PDFViewer.jsx, before this change):
//   1. The Measure group button (armToolGroup('measure')) always re-armed the
//      last measure kind. Wall area and Volume open the depth card as soon as
//      they are armed, so going back into the group opened the card again.
//   2. The card's Cancel / Close / Esc armed Pan. Pan closes every tool row
//      (the "close secondary toolbar when pan" effect), so the Measure row
//      went away - and the next press on Measure re-armed Wall area, which
//      opened the card again: a loop with no way to pick another measure.
//
// With the flag:
//   - going back into a group never starts a tool with a setup step; the row
//     opens with nothing armed (Pan underneath) and the last kind is only
//     remembered, so its setup opens when it is picked;
//   - cancelling or closing a setup step keeps the row open, with nothing
//     armed, so another tool can be picked ("holding" the row);
//   - the hold ends as soon as a tool is armed, another row is opened, or Pan
//     / Select is pressed.
// Flag off: exactly the old behaviour.
//
// Pure, so tests can drive it (tests/toolSetupStep.test.mjs).

import { DEPTH_MEASURE_KINDS, MEASURE_KINDS } from './measure/measureScale.js';

/** Measure kinds that open a card on activation (the depth card). Page scale
 * is a card too, but it is never armed, so it never re-opens by itself. */
export const SETUP_STEP_MEASURE_KINDS = DEPTH_MEASURE_KINDS;

/** Whether arming this measure kind opens a setup card first. */
export function measureKindHasSetup(kind) {
  return SETUP_STEP_MEASURE_KINDS.includes(kind);
}

/**
 * What the Measure group button arms.
 *   { kind }                 - arm this measure kind (as before);
 *   { kind: null, lastUsed } - flag on and the last kind has a setup step:
 *                              open the row with nothing armed.
 */
export function planMeasureGroupArm({ lastMeasureKind = null, suiteMatch = false } = {}) {
  const last = MEASURE_KINDS.includes(lastMeasureKind) ? lastMeasureKind : 'length';
  if (suiteMatch && measureKindHasSetup(last)) return { kind: null, lastUsed: last };
  return { kind: last, lastUsed: last };
}

/**
 * What cancelling or closing a tool's setup card does. `activeCategoryDropdown`
 * is the row open while the card was up ('measure' with five groups, 'shape'
 * when the measure came from the Shapes row's Measure menu).
 *   holdRow - the row to keep open with nothing armed, or null (flag off: the
 *             old Pan, which closes the row).
 */
export function planSetupCancel({ suiteMatch = false, activeCategoryDropdown = null } = {}) {
  return {
    activeTool: 'pan',
    measureMode: null,
    holdRow: suiteMatch && activeCategoryDropdown ? activeCategoryDropdown : null,
  };
}

export const RESTING_TOOLS = Object.freeze(['pan', 'select', 'text-select']);

/**
 * The "close secondary toolbar when Pan or Select is active" rule, with the
 * held row left open. Without a hold this is the old rule exactly.
 */
export function shouldCloseToolRow({
  activeTool, activeCategoryDropdown = null, showSurveyPanel = false, toolRowHold = null,
} = {}) {
  if (!RESTING_TOOLS.includes(activeTool)) return false;
  if (showSurveyPanel && activeCategoryDropdown === 'survey') return false;
  if (toolRowHold && activeCategoryDropdown === toolRowHold) return false;
  return true;
}

/** Whether a held row stops being held: a tool is armed, another row (or
 * none) is open, or a mark is picked (its own group's row then shows, as for
 * any Pan or Select pick). */
export function toolRowHoldEnds({ toolRowHold = null, activeCategoryDropdown = null, activeTool = 'pan', hasPick = false } = {}) {
  if (!toolRowHold) return false;
  return Boolean(hasPick) || activeCategoryDropdown !== toolRowHold || !RESTING_TOOLS.includes(activeTool);
}

/** Whether a group button shows lit: as before, or its row is held open. */
export function isGroupButtonLit({ pressed = false, group, toolRowHold = null, toolBarGroup = null } = {}) {
  return Boolean(pressed) || Boolean(toolRowHold && toolRowHold === group && toolBarGroup === group);
}

/** The phone rail group for a held desktop row. In the legacy layout,
 * measures live in the Shapes strip's Measure menu. */
export function phoneGroupForHeldRow(toolRowHold, toolGroupsFive = false) {
  if (toolRowHold === 'measure') return toolGroupsFive ? 'measure' : 'shape';
  if (toolRowHold === 'shape') return 'shape';
  if (toolRowHold === 'draw' || toolRowHold === 'review' || toolRowHold === 'insert') return toolRowHold;
  return null;
}
