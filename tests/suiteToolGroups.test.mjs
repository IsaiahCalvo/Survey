import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SUITE_DRAW_ORDER, arrangeDrawTools, arrangeToolGroups, placeRuler, rulerGroup,
} from '../src/utils/suiteToolGroups.js';
import { FEATURE_FLAGS } from '../src/featureFlags.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const ids = (tools) => tools.map((t) => t.id ?? t.key);

// The desktop Draw row as PDFViewer builds it (every Nightly tool on).
const DESKTOP_DRAW = [
  { id: 'pen' }, { id: 'highlighter' }, { id: 'tape' }, { id: 'laser' }, { id: 'eraser' },
  { id: 'ruler', toggle: true },
];

test('suite-match is a stable (rollout) flag', () => {
  assert.equal(FEATURE_FLAGS['suite-match']?.stage, 'rollout');
});

test('flag off: the Draw row comes back as given, less the Ruler when there is a Measure group', () => {
  assert.equal(arrangeDrawTools(DESKTOP_DRAW, { suiteMatch: false, measureGroup: false }), DESKTOP_DRAW);
  assert.equal(rulerGroup({ suiteMatch: false, measureGroup: false }), 'draw');
  // Owner 2026-12-08: "The ruler tool should go into the measure tool group",
  // for everyone, not only with 'suite-match'.
  assert.equal(rulerGroup({ suiteMatch: false, measureGroup: true }), 'measure');
  assert.deepEqual(ids(arrangeDrawTools(DESKTOP_DRAW, { suiteMatch: false, measureGroup: true })),
    ['pen', 'highlighter', 'tape', 'laser', 'eraser']);
  const noRuler = [{ id: 'pen' }, { id: 'eraser' }];
  assert.equal(arrangeDrawTools(noRuler, { suiteMatch: false, measureGroup: true }), noRuler);
});

test('flag off with five groups: the phone Ruler goes last in Measure', () => {
  const groups = {
    draw: { label: 'Draw', tools: [{ id: 'pen' }, { id: 'eraser' }, { id: 'ruler', flag: 'ruler-tool', toggle: true }] },
    shape: { label: 'Shapes', tools: [{ id: 'rect' }] },
    measure: { label: 'Measure', tools: [{ id: 'measure-length' }, { id: 'counter' }] },
  };
  const next = arrangeToolGroups(groups, { suiteMatch: false, measureGroup: true });
  assert.deepEqual(ids(next.draw.tools), ['pen', 'eraser']);
  assert.deepEqual(ids(next.measure.tools), ['measure-length', 'counter', 'ruler']);
  assert.equal(next.shape, groups.shape);
  // No Measure group: nothing moves.
  const three = { draw: groups.draw, shape: groups.shape };
  assert.equal(arrangeToolGroups(three, { suiteMatch: false, measureGroup: true }), three);
});

test('flag on: Pen, Highlighter, Eraser, Tape, Laser pointer', () => {
  assert.deepEqual([...SUITE_DRAW_ORDER], ['pen', 'highlighter', 'eraser', 'tape', 'laser']);
  assert.deepEqual(ids(arrangeDrawTools(DESKTOP_DRAW, { suiteMatch: true, measureGroup: true })),
    ['pen', 'highlighter', 'eraser', 'tape', 'laser']);
  assert.deepEqual(ids(arrangeDrawTools(DESKTOP_DRAW, { suiteMatch: true, measureGroup: false })),
    ['pen', 'highlighter', 'eraser', 'tape', 'laser']);
  // Tape / Laser off (their own Nightly flags): the rest keep the order.
  assert.deepEqual(ids(arrangeDrawTools([{ id: 'pen' }, { id: 'highlighter' }, { id: 'eraser' }], { suiteMatch: true })),
    ['pen', 'highlighter', 'eraser']);
  // The same objects come back (handlers and flags ride along), in a new array.
  const out = arrangeDrawTools(DESKTOP_DRAW, { suiteMatch: true });
  assert.notEqual(out, DESKTOP_DRAW);
  assert.equal(out[0], DESKTOP_DRAW[0]);
});

test('the Ruler leaves Draw: last in Measure with five groups, else beside Measure in Shapes', () => {
  assert.equal(rulerGroup({ suiteMatch: true, measureGroup: true }), 'measure');
  assert.equal(rulerGroup({ suiteMatch: true, measureGroup: false }), 'shape');
  // Desktop: no room in the Shapes row, so the Ruler stays in Draw.
  assert.equal(rulerGroup({ suiteMatch: true, measureGroup: false, shapeFallback: false }), 'draw');
  assert.deepEqual(
    arrangeDrawTools([{ id: 'ruler' }, { id: 'pen' }], { suiteMatch: true, measureGroup: false, shapeFallback: false }).map((t) => t.id),
    ['pen', 'ruler'],
  );
  const ruler = { id: 'ruler', toggle: true };
  assert.deepEqual(ids(placeRuler([{ key: 'length' }, { key: 'counter' }], ruler)), ['length', 'counter', 'ruler']);
  assert.deepEqual(ids(placeRuler([{ id: 'arrow' }, { id: 'counter' }, { id: 'measure' }, { id: 'x' }], ruler, 'measure')),
    ['arrow', 'counter', 'measure', 'ruler', 'x']);
  // Never twice.
  const once = [{ id: 'ruler' }];
  assert.equal(placeRuler(once, ruler), once);
});

test('phone rail groups: Draw reordered, the Ruler after the Shapes strip\'s Measure button', () => {
  const groups = {
    draw: { label: 'Draw', tools: [
      { id: 'pen' }, { id: 'highlighter' }, { id: 'tape', flag: 'tape-tool' }, { id: 'laser', flag: 'laser-pointer' },
      { id: 'eraser' }, { id: 'ruler', flag: 'ruler-tool', toggle: true },
    ] },
    shape: { label: 'Shapes', tools: [{ id: 'rect' }, { id: 'counter' }, { id: 'measure', measure: true }] },
    review: { label: 'Text', tools: [{ id: 'text' }] },
  };
  assert.equal(arrangeToolGroups(groups, { suiteMatch: false }), groups);
  const next = arrangeToolGroups(groups, { suiteMatch: true });
  assert.deepEqual(ids(next.draw.tools), ['pen', 'highlighter', 'eraser', 'tape', 'laser']);
  assert.deepEqual(ids(next.shape.tools), ['rect', 'counter', 'measure', 'ruler']);
  // The moved Ruler keeps its flag and toggle, so it still hides with 'ruler-tool' off.
  assert.deepEqual(next.shape.tools[3], { id: 'ruler', flag: 'ruler-tool', toggle: true });
  assert.equal(next.review, groups.review);
  assert.equal(next.draw.label, 'Draw');
  // The input is not changed.
  assert.equal(groups.draw.tools.length, 6);
});

test('desktop and phone are wired to the helpers behind the flag (source)', () => {
  const viewer = read('src/PDFViewer.jsx');
  assert.match(viewer, /const \[suiteMatchOn\] = useState\(\(\) => isFeatureOn\('suite-match'\)\);/);
  assert.match(viewer, /\{arrangeDrawTools\(\[\n\s*\{ id: 'pen', label: 'Pen', iconName: 'pen' \},/);
  assert.match(viewer, /\], \{ suiteMatch: suiteMatchOn, measureGroup: toolGroupsFiveOn, shapeFallback: false \}\)\.map\(t => \{/);
  // The Measure row (five groups) takes the Ruler's switch; the desktop Shapes row never does.
  assert.match(viewer, /rulerGroup\(\{ suiteMatch: suiteMatchOn, measureGroup: toolGroupsFiveOn \}\) === 'measure' \? \[\{ key: 'ruler', id: 'ruler', label: 'Ruler', iconName: 'ruler', toggle: true \}\]/);
  assert.doesNotMatch(viewer, /=== 'shape' \? \[\{ id: 'ruler'/);
  assert.match(viewer, /if \(m\.toggle\) return rulerSwitchButton\(m\);/);
  // The switch is the shared tooltip chip, never title=.
  const switchBlock = viewer.slice(viewer.indexOf('const rulerSwitchButton = (t) => ('), viewer.indexOf('const renderSubRow = '));
  assert.match(switchBlock, /\{\.\.\.chromeTip\(t\.label, 'below'\)\}/);
  assert.match(switchBlock, /onClick=\{\(e\) => \{ e\.stopPropagation\(\); toggleRuler\(\); \}\}/);
  assert.doesNotMatch(switchBlock, /\btitle=/);

  const phone = read('src/mobile/MobilePdfViewerChrome.jsx');
  // #1986: with Nightly 'tool-groups-five' the phone starts from the five
  // groups (mobileFiveGroups.js) and the Ruler goes to Measure.
  assert.match(phone, /const railToolGroups = useMemo\(\(\) => arrangeToolGroups\(railGroupsBase, \{ suiteMatch: suiteMatchOn, measureGroup: toolGroupsFiveOn \}\), \[railGroupsBase, suiteMatchOn, toolGroupsFiveOn\]\);/);
  assert.match(phone, /\(railToolGroups\[openCategory\]\?\.tools \|\| \[\]\)/);
  // The Ruler in the Shapes strip takes the switch branch, not a shape pick.
  assert.match(phone, /\(openCategory === 'shape' \|\| openCategory === 'measure'\) && !tool\.toggle \? \(/);
});

test('tool ids are unchanged, so shortcuts and pinned tools still find them', () => {
  const pinned = read('src/pinnedTools/pinnedTools.js');
  for (const id of ['pen', 'highlighter', 'eraser']) {
    assert.match(pinned, new RegExp(`\\{ id: '${id}', tool: '${id}'`));
  }
  // Every tool id the arrangement can return is one it was given.
  const out = arrangeDrawTools(DESKTOP_DRAW, { suiteMatch: true, measureGroup: false });
  for (const tool of out) assert.ok(DESKTOP_DRAW.includes(tool));
});
