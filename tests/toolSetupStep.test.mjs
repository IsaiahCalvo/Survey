import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SETUP_STEP_MEASURE_KINDS, isGroupButtonLit, measureKindHasSetup, phoneGroupForHeldRow,
  planMeasureGroupArm, planSetupCancel, shouldCloseToolRow, toolRowHoldEnds,
} from '../src/utils/toolSetupStep.js';
import { DEPTH_MEASURE_KINDS, MEASURE_KINDS, measureBaseTool } from '../src/utils/measure/measureScale.js';
import { resolveToolBarGroup } from '../src/utils/toolbarRows.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('Wall area and Volume are the measure kinds with a setup card', () => {
  assert.deepEqual([...SETUP_STEP_MEASURE_KINDS], [...DEPTH_MEASURE_KINDS]);
  assert.equal(measureKindHasSetup('wallArea'), true);
  assert.equal(measureKindHasSetup('volume'), true);
  for (const kind of ['length', 'area', 'perimeter', 'polylength', 'angle']) assert.equal(measureKindHasSetup(kind), false);
});

test('flag off: the Measure group re-arms the last kind, as before', () => {
  for (const kind of MEASURE_KINDS) {
    assert.deepEqual(planMeasureGroupArm({ lastMeasureKind: kind, suiteMatch: false }), { kind, lastUsed: kind });
  }
  assert.equal(planMeasureGroupArm({ lastMeasureKind: 'bogus' }).kind, 'length');
  assert.equal(planMeasureGroupArm({}).kind, 'length');
});

test('flag on: going back into Measure never starts a kind with a setup card', () => {
  assert.deepEqual(planMeasureGroupArm({ lastMeasureKind: 'wallArea', suiteMatch: true }), { kind: null, lastUsed: 'wallArea' });
  assert.deepEqual(planMeasureGroupArm({ lastMeasureKind: 'volume', suiteMatch: true }), { kind: null, lastUsed: 'volume' });
  // Kinds with no card still come back armed.
  assert.deepEqual(planMeasureGroupArm({ lastMeasureKind: 'area', suiteMatch: true }), { kind: 'area', lastUsed: 'area' });
  assert.equal(planMeasureGroupArm({ lastMeasureKind: null, suiteMatch: true }).kind, 'length');
});

test('cancelling a setup card: flag off arms Pan with no hold; flag on holds the row it came from', () => {
  assert.deepEqual(planSetupCancel({ suiteMatch: false, activeCategoryDropdown: 'measure' }), { activeTool: 'pan', measureMode: null, holdRow: null });
  assert.deepEqual(planSetupCancel({ suiteMatch: true, activeCategoryDropdown: 'measure' }), { activeTool: 'pan', measureMode: null, holdRow: 'measure' });
  assert.equal(planSetupCancel({ suiteMatch: true, activeCategoryDropdown: 'shape' }).holdRow, 'shape');
  assert.equal(planSetupCancel({ suiteMatch: true, activeCategoryDropdown: null }).holdRow, null);
});

test('with no hold, the close-row rule is the old one exactly', () => {
  const old = ({ activeTool, activeCategoryDropdown, showSurveyPanel }) => (
    (activeTool === 'pan' || activeTool === 'select' || activeTool === 'text-select')
    && !(showSurveyPanel && activeCategoryDropdown === 'survey'));
  for (const activeTool of ['pan', 'select', 'text-select', 'pen', 'line', 'counter']) {
    for (const activeCategoryDropdown of [null, 'draw', 'shape', 'measure', 'survey', 'insert']) {
      for (const showSurveyPanel of [false, true]) {
        const args = { activeTool, activeCategoryDropdown, showSurveyPanel };
        assert.equal(shouldCloseToolRow({ ...args, toolRowHold: null }), old(args), JSON.stringify(args));
      }
    }
  }
  // The held row stays; another row still closes.
  assert.equal(shouldCloseToolRow({ activeTool: 'pan', activeCategoryDropdown: 'measure', toolRowHold: 'measure' }), false);
  assert.equal(shouldCloseToolRow({ activeTool: 'pan', activeCategoryDropdown: 'draw', toolRowHold: 'measure' }), true);
});

test('a hold ends when a tool is armed or another row opens', () => {
  assert.equal(toolRowHoldEnds({ toolRowHold: null, activeCategoryDropdown: 'measure', activeTool: 'line' }), false);
  assert.equal(toolRowHoldEnds({ toolRowHold: 'measure', activeCategoryDropdown: 'measure', activeTool: 'pan' }), false);
  assert.equal(toolRowHoldEnds({ toolRowHold: 'measure', activeCategoryDropdown: 'measure', activeTool: 'line' }), true);
  assert.equal(toolRowHoldEnds({ toolRowHold: 'measure', activeCategoryDropdown: 'draw', activeTool: 'pan' }), true);
  assert.equal(toolRowHoldEnds({ toolRowHold: 'measure', activeCategoryDropdown: null, activeTool: 'pan' }), true);
  assert.equal(toolRowHoldEnds({ toolRowHold: 'measure', activeCategoryDropdown: 'measure', activeTool: 'pan', hasPick: true }), true);
});

test('the held row shows in the tool bar and its group button stays lit', () => {
  // Pan with the Measure row held: the bar still shows the Measure tools.
  assert.equal(resolveToolBarGroup({ activeTool: 'pan', activeCategoryDropdown: 'measure', toolGroupsFive: true }), 'measure');
  assert.equal(isGroupButtonLit({ pressed: false, group: 'measure', toolRowHold: 'measure', toolBarGroup: 'measure' }), true);
  assert.equal(isGroupButtonLit({ pressed: false, group: 'draw', toolRowHold: 'measure', toolBarGroup: 'measure' }), false);
  assert.equal(isGroupButtonLit({ pressed: false, group: 'measure', toolRowHold: null, toolBarGroup: 'measure' }), false);
  assert.equal(isGroupButtonLit({ pressed: true, group: 'draw', toolRowHold: null, toolBarGroup: 'draw' }), true);
});

test('on the phone a held Measure row uses the Measure strip when five groups are shown', () => {
  assert.equal(phoneGroupForHeldRow('measure', true), 'measure');
  assert.equal(phoneGroupForHeldRow('measure'), 'shape');
  assert.equal(phoneGroupForHeldRow('shape'), 'shape');
  assert.equal(phoneGroupForHeldRow('insert', true), 'insert');
  assert.equal(phoneGroupForHeldRow(null), null);
  assert.equal(phoneGroupForHeldRow('survey'), null);
});

// A small model of the viewer's measure state (PDFViewer.jsx: handleArmToolGroup,
// the depth card's onCancel, the "close secondary toolbar" effect, the hold
// effect, the depth-card effect on a new measureMode). It replays the owner's
// steps: pick Wall area, cancel, go back into Measure.
function viewerModel(suiteMatch) {
  const s = { activeTool: 'pan', measureMode: null, dropdown: null, hold: null, depthCard: false, lastMeasureKind: 'length' };
  const settle = (prevMode) => {
    if (s.measureMode && s.measureMode !== prevMode && DEPTH_MEASURE_KINDS.includes(s.measureMode)) s.depthCard = true;
    if (s.measureMode && MEASURE_KINDS.includes(s.measureMode)) s.lastMeasureKind = s.measureMode;
    if (s.measureMode) s.dropdown = 'measure';
    if (toolRowHoldEnds({ toolRowHold: s.hold, activeCategoryDropdown: s.dropdown, activeTool: s.activeTool })) s.hold = null;
    if (shouldCloseToolRow({ activeTool: s.activeTool, activeCategoryDropdown: s.dropdown, toolRowHold: s.hold })) s.dropdown = null;
  };
  return {
    state: s,
    pickMeasure(kind) { // a press on a Measure row button (setActiveToolLogged ends a hold)
      const prev = s.measureMode; s.hold = null; s.activeTool = measureBaseTool(kind); s.measureMode = kind; settle(prev);
    },
    pressMeasureGroup() { // AppShell's Measure button
      if (s.dropdown === 'measure' && resolveToolBarGroup({ activeTool: s.activeTool, activeCategoryDropdown: s.dropdown, toolGroupsFive: true, measureMode: s.measureMode }) === 'measure') return;
      const prev = s.measureMode;
      s.dropdown = 'measure';
      const { kind } = planMeasureGroupArm({ lastMeasureKind: s.lastMeasureKind, suiteMatch });
      if (!kind) { s.measureMode = null; s.activeTool = 'pan'; s.hold = 'measure'; } else { s.hold = null; s.activeTool = measureBaseTool(kind); s.measureMode = kind; }
      settle(prev);
    },
    cancelDepthCard() {
      const prev = s.measureMode;
      const next = planSetupCancel({ suiteMatch, activeCategoryDropdown: s.dropdown });
      s.depthCard = false; s.measureMode = next.measureMode; s.activeTool = next.activeTool;
      if (next.holdRow) s.hold = next.holdRow;
      settle(prev);
    },
    pressPan() { const prev = s.measureMode; s.hold = null; s.activeTool = 'pan'; s.measureMode = null; settle(prev); },
  };
}

test('model, flag off: the reported loop (cancel closes Measure; Measure re-opens the card)', () => {
  const v = viewerModel(false);
  v.pressMeasureGroup();
  v.pickMeasure('wallArea');
  assert.equal(v.state.depthCard, true);
  v.cancelDepthCard();
  assert.equal(v.state.dropdown, null, 'the Measure row is gone');
  v.pressMeasureGroup();
  assert.equal(v.state.depthCard, true, 'going back in opens the Wall area card again');
});

test('model, flag on: cancel keeps Measure open with nothing armed; going back in opens no card', () => {
  const v = viewerModel(true);
  v.pressMeasureGroup();
  v.pickMeasure('wallArea');
  assert.equal(v.state.depthCard, true);
  v.cancelDepthCard();
  assert.equal(v.state.dropdown, 'measure', 'the Measure row stays');
  assert.equal(v.state.activeTool, 'pan');
  assert.equal(v.state.measureMode, null);
  assert.equal(v.state.hold, 'measure');
  // He picks another measure from the row that stayed.
  v.pickMeasure('length');
  assert.equal(v.state.hold, null);
  assert.equal(v.state.dropdown, 'measure');
  assert.equal(v.state.depthCard, false);
  // Wall area again, cancel, leave with Pan, come back: no card, row open.
  v.pickMeasure('wallArea');
  v.cancelDepthCard();
  v.pressPan();
  assert.equal(v.state.dropdown, null, 'Pan closes the held row');
  v.pressMeasureGroup();
  assert.equal(v.state.depthCard, false, 'going back in does not open the Wall area card');
  assert.equal(v.state.dropdown, 'measure');
  assert.equal(v.state.measureMode, null);
  // Picking Wall area on purpose still asks for the depth.
  v.pickMeasure('wallArea');
  assert.equal(v.state.depthCard, true);
});

test('the viewer and the bar are wired to the helpers (source)', () => {
  const viewer = read('src/PDFViewer.jsx');
  assert.match(viewer, /const \{ kind \} = planMeasureGroupArm\(\{ lastMeasureKind, suiteMatch: suiteMatchOn \}\);/);
  assert.match(viewer, /const next = planSetupCancel\(\{ suiteMatch: suiteMatchOn, activeCategoryDropdown \}\);/);
  assert.match(viewer, /if \(next\.holdRow\) setToolRowHold\(next\.holdRow\);/);
  assert.match(viewer, /shouldCloseToolRow\(\{ activeTool, activeCategoryDropdown, toolRowHold \}\) &&\s*!\(showSurveyPanel && activeCategoryDropdown === 'survey'\)/);
  assert.match(viewer, /if \(toolRowHoldEnds\(\{ toolRowHold, activeCategoryDropdown, activeTool, hasPick: newPick && Boolean\(toolRowHold\) \}\)\) setToolRowHold\(null\);/);
  // Every tool press ends a hold; the hold is published to the bar.
  const logged = viewer.slice(viewer.indexOf('const setActiveToolLogged = useCallback('), viewer.indexOf('const spaceTapSavedToolRef'));
  assert.match(logged, /setToolRowHold\(null\);/);
  // The phone keeps the row name for both groups that can be held with nothing
  // armed: clearing it ended the hold and shut Insert at once (only Stamp on).
  const phone = read('src/mobile/MobilePdfViewerChrome.jsx');
  assert.match(phone, /groupId !== 'measure' && groupId !== 'insert'\) bottomToolbarApi\?\.setActiveCategoryDropdown\?\.\(null\)/);
  assert.match(viewer, /armToolGroup: handleArmToolGroup,\n\s*\/\/[^\n]*\n\s*toolRowHold,/);
  const shell = read('src/AppShell.jsx');
  assert.match(shell, /\|\| isGroupButtonLit\(\{ group, toolRowHold: bottomToolbarApi\.toolRowHold, toolBarGroup \}\);/);
  assert.match(phone, /const heldRailGroup = phoneGroupForHeldRow\(bottomToolbarApi\?\.toolRowHold, toolGroupsFiveOn && Boolean\(railGroupsBase\.measure\)\);/);
  assert.match(phone, /\} else if \(heldRailGroup\) \{\s*setOpenCategory\(heldRailGroup\);\s*\} else \{\s*setOpenCategory\(null\);/);
});
