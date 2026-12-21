// KAL-954: a render-loop crash (React #185) names what kept updating.
// src/utils/updateLoopTrace.js watches React's commits through the DevTools
// hook; crashLog.js adds its note to a #185 report and crashReporter.js keeps
// it inside the 1,500 characters the server stores.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  PENDING_LANES, SAMPLE_AT, installUpdateLoopTrace, noteCommitOutcome, pendingOwners,
  readUpdateLoopTrace, __resetUpdateLoopTraceForTests,
} from '../src/utils/updateLoopTrace.js';
import { loopTraceFor, recordReactCrash, formatCrashReports } from '../src/utils/crashLog.js';
import { toReport } from '../src/utils/crashReporter.js';

// A small fiber tree: AppShell > ValueSelect > button, AppShell > Toolbar.
function tree({ buttonLanes = 0, toolbarLanes = 0 } = {}) {
  function AppShell() {}
  function ValueSelect() {}
  function Toolbar() {}
  const root = { type: null, lanes: 0 };
  const shell = { type: AppShell, lanes: 0, return: root };
  const select = { type: ValueSelect, lanes: 0, return: shell };
  const button = { type: 'button', lanes: buttonLanes, return: select };
  const toolbar = { type: Toolbar, lanes: toolbarLanes, return: shell };
  root.child = shell;
  shell.child = select;
  select.child = button;
  select.sibling = toolbar;
  return { current: root, pendingLanes: (buttonLanes | toolbarLanes) & PENDING_LANES };
}

test('pendingOwners names the components holding waiting updates, asked-for ones first', () => {
  const owners = pendingOwners(tree({ buttonLanes: 32, toolbarLanes: 2 }));
  assert.deepEqual(owners, [
    ['Toolbar < AppShell', { n: 1, sync: 1 }],
    ['button < ValueSelect < AppShell', { n: 1, sync: 0 }],
  ]);
  assert.deepEqual(pendingOwners(tree({ buttonLanes: 128 })), [], 'transition work is not what React counts');
});

test("an alternate's leftover lanes are not waiting work", () => {
  const t = tree();
  t.current.child.child.alternate = { lanes: 2 };
  assert.deepEqual(pendingOwners(t), []);
});

test('a long run of nested commits leaves a note on who asked and who waited', () => {
  let now = 1000;
  __resetUpdateLoopTraceForTests({ now: () => now });
  const busy = tree({ toolbarLanes: 2, buttonLanes: 32 });
  for (let i = 0; i < SAMPLE_AT - 1; i += 1) noteCommitOutcome(busy);
  assert.match(readUpdateLoopTrace(), /^19 commits in a row; waiting updates in: Toolbar < AppShell \(asked in 1 of 1\)/, 'under the threshold: only what is waiting now');
  for (let i = 0; i < 30; i += 1) noteCommitOutcome(busy);
  assert.equal(readUpdateLoopTrace(),
    '49 commits in a row; waiting updates in: Toolbar < AppShell (asked in 30 of 30); button < ValueSelect < AppShell (waiting 30)');
  // The run ends (React threw, or the work settled): the note stays a while
  // for the crash screen, then goes.
  noteCommitOutcome(tree());
  assert.ok(readUpdateLoopTrace());
  now += 16000;
  assert.equal(readUpdateLoopTrace(), 'at the crash; waiting updates in: none found', 'an old note gives way to what is waiting now');
});

test('the hook counts a sync commit after its passive effects, as React does', async () => {
  __resetUpdateLoopTraceForTests();
  const win = {};
  assert.equal(installUpdateLoopTrace({ win }), true);
  const hook = win.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  assert.equal(hook.supportsFiber, true);
  assert.equal(typeof hook.inject(), 'number');
  // Nothing pending at commit time, but the commit's sync passive effects
  // queue an update before React counts it: that commit counts.
  const root = tree();
  for (let i = 0; i < SAMPLE_AT; i += 1) {
    hook.onCommitFiberRoot(1, root);
    root.current.child.child.sibling.lanes = 32;
    root.pendingLanes = 32;
    hook.onPostCommitFiberRoot(1, root);
    root.pendingLanes = 0;
  }
  await Promise.resolve();
  assert.match(readUpdateLoopTrace() || '', /^20 commits in a row; waiting updates in: Toolbar < AppShell \(waiting 1\)/);
});

test('React DevTools keeps its own hook: the trace wraps it', () => {
  __resetUpdateLoopTraceForTests();
  const calls = [];
  const existing = {
    supportsFiber: true,
    onCommitFiberRoot: (id) => { calls.push(['commit', id]); return 'kept'; },
    onPostCommitFiberRoot: (id) => { calls.push(['post', id]); },
  };
  const win = { __REACT_DEVTOOLS_GLOBAL_HOOK__: existing };
  installUpdateLoopTrace({ win });
  assert.equal(win.__REACT_DEVTOOLS_GLOBAL_HOOK__, existing);
  assert.equal(existing.onCommitFiberRoot(7, tree()), 'kept');
  existing.onPostCommitFiberRoot(7, tree());
  assert.deepEqual(calls, [['commit', 7], ['post', 7]]);
});

test('a #185 crash record carries the note; other crashes do not', () => {
  const trace = () => '42 commits in a row; waiting updates in: Toolbar < AppShell (3)';
  const loop = recordReactCrash(new Error('Minified React error #185; visit https://react.dev/errors/185'), 'at Boe', { updateTrace: trace });
  assert.equal(loop.updateTrace, trace());
  assert.match(formatCrashReports([loop]), /Updating: 42 commits in a row/);
  const other = recordReactCrash(new Error('x is undefined'), 'at Boe', { updateTrace: trace });
  assert.equal(other.updateTrace, undefined);
});

test('short of the run height, the note names what is waiting at the crash', () => {
  __resetUpdateLoopTraceForTests();
  assert.equal(readUpdateLoopTrace(), null, 'React never seen: no note');
  noteCommitOutcome(tree({ buttonLanes: 32 }));
  assert.match(readUpdateLoopTrace(), /^1 commits in a row; waiting updates in: button < ValueSelect < AppShell \(waiting 1\)$/);
  noteCommitOutcome(tree());
  assert.equal(readUpdateLoopTrace(), 'at the crash; waiting updates in: none found');
});

test('an uncaught update loop (thrown from a frame callback) gets the note too', () => {
  const trace = () => 'at the crash; waiting updates in: AppShell (1)';
  assert.equal(loopTraceFor(new Error('Uncaught Error: Minified React error #185; visit'), trace), trace());
  assert.equal(loopTraceFor('Uncaught Error: Minified React error #185', trace), trace());
  assert.equal(loopTraceFor(new Error('Cannot read properties of null'), trace), null);
  const src = readFileSync(new URL('../src/utils/crashLog.js', import.meta.url), 'utf8');
  assert.match(src, /const trace = loopTraceFor\(event\.error \|\| event\.message\);\n\s+recordCrash\(\{ kind: 'error'.*updateTrace: trace/);
});

test('the report keeps the note inside the 1,500 characters the server stores', () => {
  const frames = Array.from({ length: 6 }, (_, i) => `at fn${i} (https://survey-nightly.kalvoe.com/assets/main-BcPcMj8f.js:9:${28272 + i})`);
  const record = {
    kind: 'react',
    message: 'Minified React error #185',
    stack: ['Error: Minified React error #185; visit https://react.dev/errors/185 for the full message', ...frames].join('\n'),
    componentStack: 'at Boe (https://survey-nightly.kalvoe.com/assets/PDFViewer-eDxggxwB.js:271:69514)\nat Suspense (<anonymous>)',
    updateTrace: `48 commits in a row; waiting updates in: ${'Toolbar < AppShell (3); '.repeat(20)}`.slice(0, 600),
    at: '2026-12-18T03:17:23.589Z',
    id: 'abc',
  };
  const report = toReport(record, { userAgent: 'Chrome/157', robot: true });
  assert.ok(report.p_stack.length <= 1500);
  assert.match(report.p_stack, /Updating: 48 commits in a row/);
  assert.match(report.p_stack, /fn5/, 'the last frame (who called setState) stays');
  assert.doesNotMatch(report.p_stack, /fn1 /, "React's own frames go");
});

test('main.jsx starts the trace before anything can load react-dom', () => {
  const main = readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  const firstImport = main.split('\n').find((line) => line.startsWith('import '));
  assert.equal(firstImport, "import './utils/updateLoopTraceBoot';");
  const boot = readFileSync(new URL('../src/utils/updateLoopTraceBoot.js', import.meta.url), 'utf8');
  assert.match(boot, /VITE_RELEASE_CHANNEL === 'nightly'/);
  assert.match(boot, /navigator\.webdriver === true/);
});
