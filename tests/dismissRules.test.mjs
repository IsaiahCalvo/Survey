// Behavioural tests for the owner's dismiss rules R1–R6 (2026-09-23):
// src/components/dismissRules.js, docs/DISMISS-RULES.md.
//
// One jsdom window for the whole file: the rules install their two
// window/capture guards once, at module load, exactly as in the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM(`<!doctype html><body>
  <div id="toolbar">
    <button id="width-trigger" aria-haspopup="dialog">2 pt</button>
    <button id="line-tool">Line</button>
    <button id="callout-tool" data-tool-switch="true">Callout</button>
    <button id="picker-trigger">Colour</button>
  </div>
  <div id="picker"><input id="hex" /><button id="swatch">Red</button></div>
  <div id="scroller" data-mobile-pdf-surface="false" data-interaction-mode="TextSelection">
    <div class="survey-pdfjs-page-div" id="v_pageDiv_0">
      <canvas id="page-canvas"></canvas>
      <svg id="layer"><g data-annotation-index="3"><rect id="anno" width="10" height="10"></rect></g></svg>
    </div>
  </div>
  <div id="editor" data-text-edit-overlay><div id="editable" contenteditable="true" tabindex="0">abc</div></div>
  <div data-rich-text-toolbar><button id="bold">B</button></div>
</body>`, { pretendToBeVisual: true, url: 'http://localhost/' });

globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.Element = dom.window.Element;

const {
  swallowRestOfPress,
  isBarePagePress,
  recentPressedControl,
  registerBarePageProbe,
  registerLightPopover,
  watchLightPopover,
  searchBoxPasses,
  mousePressesButton,
} = await import('../src/components/dismissRules.js');

const $ = (id) => document.getElementById(id);

/** A full press: pointerdown then click, like a mouse or a tap. */
function pointer(type, el, { button = 0, pointerType = 'mouse', isPrimary = true } = {}) {
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, button, clientX: 5, clientY: 5 });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  Object.defineProperty(event, 'isPrimary', { value: isPrimary });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  el.dispatchEvent(event);
  return event;
}

/** A full press: pointerdown, pointerup, click — like a mouse click or a tap. */
function press(el, options = {}) {
  const down = pointer('pointerdown', el, options);
  const up = pointer('pointerup', el, options);
  const click = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: options.button ?? 0 });
  el.dispatchEvent(click);
  return { down, up, click };
}

function escape() {
  const event = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  return event;
}

/** Counts what reaches the "canvas" and the buttons. */
function spies() {
  const seen = { canvasDown: 0, clicks: [] };
  const onCanvas = () => { seen.canvasDown += 1; };
  const onClick = (event) => { seen.clicks.push(event.target.id); };
  $('layer').addEventListener('pointerdown', onCanvas);
  document.body.addEventListener('click', onClick);
  return {
    seen,
    stop: () => {
      $('layer').removeEventListener('pointerdown', onCanvas);
      document.body.removeEventListener('click', onClick);
    },
  };
}

const openPicker = () => {
  const closed = [];
  const stop = watchLightPopover({
    contains: (target) => $('picker').contains(target),
    close: (_event, reason) => closed.push(reason),
  });
  return { closed, stop };
};

test('R1: picker open, press the Line tool -> picker closes AND the tool button still gets its press', () => {
  const s = spies();
  const picker = openPicker();
  try {
    const { down, click } = press($('line-tool'));
    assert.deepEqual(picker.closed, ['outside']);
    assert.equal(down.defaultPrevented, false);
    assert.equal(click.defaultPrevented, false);
    assert.deepEqual(s.seen.clicks, ['line-tool']);
  } finally { picker.stop(); s.stop(); }
});

test('R1/R6: picker open, press the width trigger -> picker closes and the trigger opens in the same press', () => {
  const s = spies();
  const picker = openPicker();
  try {
    press($('width-trigger'));
    assert.deepEqual(picker.closed, ['outside']);
    assert.deepEqual(s.seen.clicks, ['width-trigger']);
  } finally { picker.stop(); s.stop(); }
});

test('R1: picker open, press an annotation -> the press reaches the canvas (it selects), picker closes', () => {
  const s = spies();
  const picker = openPicker();
  try {
    const { down } = press($('anno'));
    assert.equal(down.defaultPrevented, false);
    assert.equal(s.seen.canvasDown, 1);
    assert.deepEqual(picker.closed, ['outside']);
  } finally { picker.stop(); s.stop(); }
});

test('R2: picker open, press the bare page -> only closes; no pointerdown and no click reach the page', () => {
  const s = spies();
  const picker = openPicker();
  try {
    const { down, click } = press($('layer'));
    assert.equal(down.defaultPrevented, true);
    assert.equal(s.seen.canvasDown, 0, 'no stroke / shape / text box can start');
    assert.equal(click.defaultPrevented, true);
    assert.deepEqual(s.seen.clicks, []);
    assert.deepEqual(picker.closed, ['bare-page']);
  } finally { picker.stop(); s.stop(); }
});

test('R2 control: nothing open -> a bare-page press is the page\'s as always', () => {
  const s = spies();
  try {
    const { down } = press($('layer'));
    assert.equal(down.defaultPrevented, false);
    assert.equal(s.seen.canvasDown, 1);
  } finally { s.stop(); }
});

test('R2: Pan keeps panning, right-click keeps its menu, a second finger keeps its pinch', () => {
  const s = spies();
  const picker = openPicker();
  try {
    $('scroller').setAttribute('data-interaction-mode', 'Pan');
    assert.equal(press($('layer')).down.defaultPrevented, false);
    $('scroller').setAttribute('data-interaction-mode', 'TextSelection');
    picker.closed.length = 0;
    assert.equal(press($('layer'), { button: 2 }).down.defaultPrevented, false);
    assert.equal(press($('layer'), { pointerType: 'touch', isPrimary: false }).down.defaultPrevented, false);
  } finally {
    $('scroller').setAttribute('data-interaction-mode', 'TextSelection');
    picker.stop(); s.stop();
  }
});

test('isBarePagePress: page canvas and SVG root are bare; annotations, form fields and outside the viewer are not', () => {
  const at = (el) => ({ target: el, clientX: 1, clientY: 1 });
  assert.equal(isBarePagePress(at($('page-canvas'))), true);
  assert.equal(isBarePagePress(at($('layer'))), true);
  assert.equal(isBarePagePress(at($('anno'))), false);
  assert.equal(isBarePagePress(at($('line-tool'))), false);
});

test('registerBarePageProbe: a press a probe claims is not bare; a probe that throws is skipped; the cleanup ends it', () => {
  const at = { target: $('layer'), clientX: 1, clientY: 1 };
  const stopBad = registerBarePageProbe(() => { throw new Error('bad probe'); });
  assert.equal(isBarePagePress(at), true);
  const stop = registerBarePageProbe((event, el) => el.id === 'layer' && event.clientX === 1);
  assert.equal(isBarePagePress(at), false);
  stop(); stopBad();
  assert.equal(isBarePagePress(at), true);
});

// DELIBERATE ASSERTION CHANGE (2026-10-04, owner): a real TOOL button
// (data-tool-switch) now commits AND switches (next test); this one keeps the
// rule for any other toolbar control, which only ends the typing.
test('R3: typing in the text editor, press a toolbar button that is not a tool -> only ends the typing (commit), nothing else', () => {
  const s = spies();
  const ended = [];
  $('editable').focus();
  const stop = registerLightPopover({
    kind: 'typing',
    close: () => ended.push('close'),
    contains: (target) => Boolean(target.closest('[data-text-edit-overlay]')),
    typingField: () => $('editable'),
    endTyping: () => ended.push('commit'),
    passes: (target) => Boolean(target.closest('[data-rich-text-toolbar]')),
    escape: false,
  });
  try {
    const tool = press($('line-tool'));
    assert.equal(tool.down.defaultPrevented, true);
    assert.equal(tool.click.defaultPrevented, true);
    assert.deepEqual(ended, ['commit']);
    assert.deepEqual(s.seen.clicks, []);

    // Pressing the page while typing: commit only, no new mark.
    ended.length = 0;
    press($('layer'));
    assert.deepEqual(ended, ['commit']);
    assert.equal(s.seen.canvasDown, 0);

    // Exceptions work at once: formatting control, another popover opener,
    // another text field, and the editor itself.
    ended.length = 0;
    for (const id of ['bold', 'width-trigger', 'hex', 'editable']) {
      assert.equal(press($(id)).down.defaultPrevented, false, id);
    }
    assert.deepEqual(ended, []);
  } finally { stop(); s.stop(); }
});

test('R3 with a finger: the typing ends as the finger lifts, and two fingers that zoom end nothing', () => {
  let ended = 0;
  const stop = registerLightPopover({
    kind: 'typing', close: () => {}, contains: (el) => Boolean(el.closest('[data-text-edit-overlay]')),
    typingField: () => $('editable'), keepsTypingInPinch: true, endTyping: () => { ended += 1; },
  });
  const finger = { pointerType: 'touch' };
  try {
    pointer('pointerdown', $('page-canvas'), finger);
    assert.equal(ended, 0, 'the finger may be the first of two');
    window.dispatchEvent(new window.Event('survey-pdfjs-pinch-start'));
    pointer('pointerup', $('page-canvas'), finger);
    $('page-canvas').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(ended, 0, 'a zoom keeps the typing');
    press($('page-canvas'), finger);
    assert.equal(ended, 1, 'a tap ends it');
    press($('page-canvas'));
    assert.equal(ended, 2, 'a mouse press ends it at once');
  } finally { stop(); }
});

test('R3 exception (owner 2026-10-04): typing, press a TOOL button -> the press goes through (the editor commits on its own outside press, the click arms the tool)', () => {
  const s = spies();
  const ended = [];
  $('editable').focus();
  const stop = registerLightPopover({
    kind: 'typing',
    close: () => ended.push('close'),
    contains: (target) => Boolean(target.closest('[data-text-edit-overlay]')),
    typingField: () => $('editable'),
    endTyping: () => ended.push('commit'),
    escape: false,
  });
  // The editor's own outside-press commit (TextEditOverlay onDocPointerDown).
  const editorOutsideCommit = (event) => { if (!event.target.closest('[data-text-edit-overlay]')) ended.push('editor-commit'); };
  document.addEventListener('pointerdown', editorOutsideCommit, true);
  try {
    const tool = press($('callout-tool'));
    assert.equal(tool.down.defaultPrevented, false);
    assert.equal(tool.click.defaultPrevented, false);
    assert.deepEqual(s.seen.clicks, ['callout-tool'], 'the tool button gets its click in the same press');
    assert.deepEqual(ended, ['editor-commit'], 'and the text is committed by that same press');
  } finally {
    document.removeEventListener('pointerdown', editorOutsideCommit, true);
    stop(); s.stop();
  }
});

test('every tool button carries data-tool-switch (desktop bar and phone rail)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const appShell = src('AppShell.jsx');
  const viewer = src('PDFViewer.jsx');
  const phone = src('mobile/MobilePdfViewerChrome.jsx');
  // Pan / Select and the Draw / Shapes / Survey / Text group buttons, plus
  // Measure / Insert (Nightly 'tool-groups-five', 2026-11-26)
  assert.equal((appShell.match(/data-tool-group="true"\s*data-tool-switch="true"/g) || []).length, 7);
  // the Measure row's tools (Nightly 'tool-groups-five')
  assert.match(viewer, /data-morph-icon=\{m\.iconName\}\s*data-tool-switch="true"/);
  // Select's Box / Lasso / Text modes
  assert.match(appShell, /data-morph-icon=\{getSelectModeIconName\(opt\.mode\)\}\s*data-tool-switch="true"/);
  // the tools inside each group (Draw, Shapes, Text rows), plus the Ruler's
  // switch in the Measure row (Nightly 'suite-match', 2026-11-29)
  assert.equal((viewer.match(/data-morph-icon=\{t\.iconName\}\s*data-tool-switch="true"/g) || []).length, 4);
  // phone: Pan, Select, the group buttons, each group's tools, the Shapes strip (Cloud / Measure)
  assert.equal((phone.match(/data-tool-switch="true"/g) || []).length, 5);
});

test('R5: Escape closes only the topmost popover; a surface that owns Escape keeps it', () => {
  const closed = [];
  const stopA = registerLightPopover({ close: () => closed.push('A') });
  const stopB = registerLightPopover({ close: () => closed.push('B') });
  try {
    const event = escape();
    assert.deepEqual(closed, ['B']);
    assert.equal(event.defaultPrevented, true);
    stopB();
    const stopC = registerLightPopover({ close: () => closed.push('C'), escape: false });
    closed.length = 0;
    const second = escape();
    assert.deepEqual(closed, [], 'the owner of Escape on top handles it itself');
    assert.equal(second.defaultPrevented, false);
    stopC();
  } finally { stopA(); stopB(); }
});

test('toggle: the control whose press opened a popover is remembered as its opener', () => {
  press($('picker-trigger'));
  assert.equal(recentPressedControl(), $('picker-trigger'));
});

test('R2 is for open popovers only: a typing surface that is no longer typing never swallows the page', () => {
  const s = spies();
  const stop = registerLightPopover({ kind: 'typing', close: () => {}, typingField: () => null });
  try {
    const { down } = press($('layer'));
    assert.equal(down.defaultPrevented, false);
    assert.equal(s.seen.canvasDown, 1);
  } finally { stop(); s.stop(); }
});

test('swallowRestOfPress: a press held a long time still has its click swallowed (no timer while held)', async () => {
  const down = pointer('pointerdown', $('line-tool'));
  swallowRestOfPress(down);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const up = pointer('pointerup', $('line-tool'));
  const click = new window.MouseEvent('click', { bubbles: true, cancelable: true });
  $('line-tool').dispatchEvent(click);
  assert.equal(up.defaultPrevented, true);
  assert.equal(click.defaultPrevented, true);
});

test('swallowRestOfPress: a drag that never clicks leaves no blocker for the next tap', async () => {
  const down = pointer('pointerdown', $('line-tool'));
  swallowRestOfPress(down);
  pointer('pointermove', $('line-tool'));
  pointer('pointerup', $('line-tool'));
  await new Promise((resolve) => setTimeout(resolve, 350));
  const next = press($('line-tool'));
  assert.equal(next.down.defaultPrevented, false);
  assert.equal(next.click.defaultPrevented, false);
});

test('R3 ends the typing AND closes a popover left open beside it (its own close never sees the consumed press)', () => {
  const log = [];
  $('editable').focus();
  const picker = registerLightPopover({ close: (_e, reason) => log.push(`picker:${reason}`), contains: (t) => $('picker').contains(t) });
  const editor = registerLightPopover({
    kind: 'typing',
    close: () => log.push('editor:close'),
    contains: (t) => Boolean(t.closest('[data-text-edit-overlay]')),
    typingField: () => $('editable'),
    endTyping: () => log.push('editor:commit'),
    escape: false,
  });
  try {
    press($('layer'));
    assert.deepEqual(log, ['editor:commit', 'picker:typing-ended']);
  } finally { editor(); picker(); }
});

test('R2: a Space-held temporary pan is exempt like the Pan tool', () => {
  const picker = openPicker();
  try {
    $('scroller').setAttribute('data-space-pan', 'armed');
    assert.equal(press($('layer')).down.defaultPrevented, false);
    $('scroller').setAttribute('data-space-pan', 'off');
    assert.equal(press($('layer')).down.defaultPrevented, true);
  } finally { $('scroller').removeAttribute('data-space-pan'); picker.stop(); }
});

test('toggle: a right-click forgets the last pressed control, so a context menu has no opener', () => {
  press($('picker-trigger'));
  press($('line-tool'), { button: 2 });
  assert.equal(recentPressedControl(), null);
});

test('KAL-1065: typing in an open menu, press a side panel button -> the menu closes AND the panel opens in the same press', async () => {
  const s = spies();
  const rail = document.createElement('button');
  rail.id = 'layers-tab';
  rail.setAttribute('data-dismiss-opener', 'true');
  document.body.append(rail);
  const closed = [];
  $('hex').focus();
  const stop = registerLightPopover({
    kind: 'popover',
    contains: (target) => Boolean(target.closest('#picker')),
    typingField: () => (document.activeElement === $('hex') ? $('hex') : null),
    close: () => closed.push('menu'),
  });
  // The menu's own outside press (DismissBarrier) closes it.
  const outside = (event) => { if (!event.target.closest('#picker')) closed.push('menu'); };
  document.addEventListener('pointerdown', outside, true);
  try {
    const { down, click } = press(rail);
    assert.equal(down.defaultPrevented, false);
    assert.equal(click.defaultPrevented, false);
    assert.deepEqual(closed, ['menu']);
  } finally { document.removeEventListener('pointerdown', outside, true); stop(); s.stop(); rail.remove(); }
  const { readFileSync } = await import('node:fs');
  const sidebar = readFileSync(new URL('../src/PDFSidebar.jsx', import.meta.url), 'utf8');
  assert.match(sidebar, /aria-label=\{tab\.label\}[\s\S]{0,600}data-dismiss-opener="true"/, 'each rail tab carries it');
});

test('KAL-1065 R2: every menu is on the shared list, so a press on the bare page only closes it', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const root = new URL('../src/', import.meta.url);
  // Not menus: the page itself, its own tools, a card on it and a modal editor.
  const own = new Set(['PageAnnotationLayer.jsx', 'RegionSelectionTool.jsx', 'components/pins/PagePinsHost.jsx', 'components/SurveyAgentPanel.jsx', 'components/SurveyMarkerNotes.jsx', 'components/PdfjsViewerContainer.jsx', 'components/PdfjsRedactionMarkLayer.jsx']);
  const files = readdirSync(root, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.jsx') && !f.startsWith('prototype/'));
  assert.ok(files.length > 200);
  const alone = files.filter((f) => {
    if (own.has(f)) return false;
    const src = readFileSync(new URL(f, root), 'utf8');
    return /document\.addEventListener\('(?:pointerdown|mousedown)'/.test(src) && !/(?:watch|register)LightPopover|<DismissBarrier/.test(src);
  });
  assert.deepEqual(alone, [], 'closes on its own outside press: use watchLightPopover');
  const dropdown = readFileSync(new URL('components/AnnotationDropdown.jsx', root), 'utf8');
  assert.match(dropdown, /registerLightPopover\(\{[\s\S]*?escape: false,\s*\}\);\s*\}, \[open\]\);/);
});

test('R3 in a search box: a mouse press does its own job at once, a finger only ends the typing (KAL-1053)', () => {
  const win = (mouse) => ({ matchMedia: () => ({ matches: mouse }) });
  assert.equal(searchBoxPasses('.export', win(true)), '*');
  assert.equal(searchBoxPasses('.export', win(false)), '[data-clear-search], .export');
  assert.equal(searchBoxPasses(), '[data-clear-search]');
});

test('R3 in a field: a mouse press on a button presses it at once; on the page, or with a finger, it only ends the typing (KAL-1053)', () => {
  const dom = new JSDOM('<button><i id="in"></i></button><div id="page"></div>');
  const at = (id) => dom.window.document.getElementById(id);
  const win = (mouse) => ({ matchMedia: () => ({ matches: mouse }) });
  assert.equal(mousePressesButton(at('in'), win(true)), true);
  assert.equal(mousePressesButton(at('page'), win(true)), false);
  assert.equal(mousePressesButton(at('in'), win(false)), false);
});
