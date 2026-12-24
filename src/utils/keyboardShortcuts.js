/**
 * keyboardShortcuts.js — what the keyboard shortcuts sheet lists, and the key
 * that opens it.
 *
 * Intended UX (KAL-444): the sheet is the one place a person can read every
 * key the app answers to, and it opens from wherever they are — Home or a
 * document — with "?" (Shift+/), Cmd/Ctrl+/, or the keyboard button. A help
 * sheet that lists keys that do nothing (it used to promise Home, End, the
 * arrow keys for pages, and Ctrl+W / Ctrl+Tab for tabs) teaches people the
 * app is broken, so every row here is checked against the real key handlers
 * by tests/keyboardShortcutsSheet.test.mjs, and a new handler with no row
 * fails that test too.
 *
 * Data only — no React, no DOM — so the sheet, the tests and the
 * click-every-control walkthrough read one list. Tool letters are not retyped
 * here: they come from src/utils/toolShortcuts.js, the map the keyboard
 * handler and the tool tooltips already obey.
 *
 * A chord is written lowercase, joined by '+': modifiers first ('mod' is Cmd
 * on a Mac and Ctrl elsewhere; 'shift'; 'alt'), then the key ('f', '0', '[',
 * '?' — Shift+/ on most layouts — or a name: 'space', 'enter', 'escape',
 * 'delete', 'backspace', 'arrows', 'click', 'drag', 'scroll').
 */
import { TOOL_SHORTCUTS } from './toolShortcuts.js';
import { isFeatureOn } from '../featureFlags.js';

/** A tool binding from toolShortcuts.js written as a chord. */
export const toolChord = (shortcut) => [
  shortcut.alt ? 'alt' : '',
  shortcut.shift ? 'shift' : '',
  shortcut.key,
].filter(Boolean).join('+');

/**
 * The sheet, top to bottom. Each item: `chords` (one row may answer to more
 * than one chord — shown as "A or B"), `label`, and `desktopAppOnly` for keys
 * that only the installed desktop app's menu provides (a browser keeps those
 * keys for itself, so the web sheet does not offer them).
 */
export const SHORTCUT_SECTIONS = [
  {
    title: 'Tools',
    items: [
      ...TOOL_SHORTCUTS.map((shortcut) => ({ chords: [toolChord(shortcut)], label: shortcut.label })),
      // Nightly ('link-tool'): shown only while the flag is on (LinkToolHost).
      { chords: ['shift+h'], label: 'Hyperlink', flag: 'link-tool' },
      { chords: ['n', 'shift+n'], label: 'Page comment (while it is on, M picks Comment, Issue or Task)', flag: 'comment-pins' },
      { chords: ['numbers'], label: 'Pick a pinned tool (0 picks the last)' },
      { chords: ['mod+k'], label: 'Pin a tool' },
    ],
  },
  {
    title: 'View',
    items: [
      { chords: ['mod+='], label: 'Zoom in' },
      { chords: ['mod+-'], label: 'Zoom out' },
      { chords: ['mod+0'], label: 'Fit page' },
      { chords: ['mod+1'], label: 'Fit width' },
      // Nightly ('focus-mode'): shown only while the flag is on.
      { chords: ['mod+shift+f'], label: 'Full screen', flag: 'focus-mode' },
      { chords: ['mod+2'], label: 'Fit height' },
      // UX: a fit mode re-fits whenever the window changes size; this keeps
      // the zoom where it is instead.
      { chords: ['mod+m'], label: 'Keep this zoom (stop fitting)' },
      // Nightly ('zoom-to-area'): shown only while the flag is on.
      { chords: ['mod+shift+drag'], label: 'Zoom to an area', flag: 'zoom-to-area' },
      { chords: ['mod+scroll'], label: 'Zoom at the pointer' },
      { chords: ['space'], label: 'Hold to pan' },
      // Drawboard canvas audit chunk 6: one view at a time, gliding.
      { chords: ['pageup'], label: 'Scroll up one screen' },
      { chords: ['pagedown'], label: 'Scroll down one screen' },
      // Launch polish 2026-11-02: first / last page, gliding.
      { chords: ['home'], label: 'First page' },
      { chords: ['end'], label: 'Last page' },
      { chords: ['arrowleft', 'arrowright', 'shift+arrowup', 'shift+arrowdown'], label: 'Previous or next page, with nothing selected', flag: 'page-turn-keys' },
      { chords: ['shift+arrowleft', 'shift+arrowright'], label: 'Previous or next sheet of a project, with nothing selected', flag: 'sheet-set-view' },
      // Owner 2026-10-22: snapping had no switch anyone could find.
      { chords: ['shift+s'], label: 'Turn snapping on or off' },
    ],
  },
  {
    title: 'Search',
    items: [
      { chords: ['mod+f'], label: 'Search text' },
      { chords: ['enter', 'mod+g', 'f3'], label: 'Next match' },
      { chords: ['shift+enter', 'mod+shift+g', 'shift+f3'], label: 'Previous match' },
    ],
  },
  {
    title: 'Edit',
    items: [
      { chords: ['mod+z'], label: 'Undo' },
      { chords: ['mod+shift+z', 'mod+y'], label: 'Redo' },
      { chords: ['mod+a'], label: 'Select all on page' },
      { chords: ['mod+c'], label: 'Copy' },
      { chords: ['mod+x'], label: 'Cut' },
      { chords: ['mod+v'], label: 'Paste at the pointer' },
      { chords: ['mod+shift+v'], label: 'Paste in place', flag: 'paste-in-place-key' },
      { chords: ['mod+d'], label: 'Duplicate' },
      // Visio: let go with the key still down and a copy lands there.
      { chords: ['mod+drag'], label: 'Drag a copy' },
      { chords: ['delete', 'backspace'], label: 'Delete' },
      { chords: ['arrows'], label: 'Nudge' },
      { chords: ['shift+arrows'], label: 'Nudge 10×' },
      { chords: ['mod+arrowleft', 'mod+arrowright'], label: 'Turn 1° left or right', flag: 'turn-scale-keys' },
      { chords: ['mod+shift+arrowleft', 'mod+shift+arrowright'], label: 'Turn 5° left or right', flag: 'turn-scale-keys' },
      { chords: ['mod+arrowup'], label: 'Make 10% bigger', flag: 'turn-scale-keys' },
      { chords: ['mod+arrowdown'], label: 'Make 10% smaller', flag: 'turn-scale-keys' },
      { chords: ['mod+]'], label: 'Bring forward' },
      { chords: ['mod+shift+]'], label: 'Bring to front' },
      { chords: ['mod+['], label: 'Send backward' },
      { chords: ['mod+shift+['], label: 'Send to back' },
      { chords: ['escape'], label: 'Deselect, or put the tool down' },
    ],
  },
  {
    title: 'Selecting',
    items: [
      { chords: ['shift+click'], label: 'Add to the selection' },
      { chords: ['alt+click'], label: 'Remove from the selection' },
      // UX: was "Cycle Window, Crossing, and Fence" — Space has toggled only
      // Window and Crossing (for the box and the lasso alike) since Fence left.
      { chords: ['space'], label: 'While dragging: switch Window / Crossing' },
      { chords: ['mod+drag'], label: 'From an empty spot: pick with a lasso', flag: 'ctrl-lasso' },
      { chords: ['alt+drag'], label: 'Move, resize or turn without snapping' },
    ],
  },
  {
    // Photoshop's on-page brush drag (utils/brushAdjustGesture.js).
    title: 'Drawing',
    items: [
      { chords: ['alt+right-drag', 'ctrl+alt+drag'], label: 'Width (sideways) or opacity (up / down)' },
    ],
  },
  {
    // Nightly ('measure-keys'): shown only while the flag is on.
    title: 'Measure',
    items: [
      { chords: ['alt+shift+l'], label: 'Length', flag: 'measure-keys' },
      { chords: ['alt+shift+p'], label: 'Perimeter', flag: 'measure-keys' },
      { chords: ['alt+shift+a'], label: 'Area', flag: 'measure-keys' },
      { chords: ['alt+shift+q'], label: 'Polylength', flag: 'measure-depth' },
      { chords: ['alt+shift+v'], label: 'Volume', flag: 'measure-depth' },
    ],
  },
  {
    // UX: these keys only act while a polygon or polyline is being placed —
    // listed separately so they read as part of that flow.
    title: 'Polygon & Polyline',
    items: [
      { chords: ['click'], label: 'Place the next point' },
      { chords: ['shift+click'], label: 'Lock the next segment to 15°, 45° or 90° (set in Settings)' },
      { chords: ['backspace'], label: 'Take back the last point', flag: 'poly-back-step' },
      { chords: ['enter'], label: 'Finish the shape' },
      { chords: ['escape'], label: 'Discard the unfinished shape' },
    ],
  },
  {
    // UX: these act while the Pages panel is the last thing clicked.
    title: 'Pages panel',
    items: [
      { chords: ['mod+a'], label: 'Select every page' },
    ],
  },
  {
    title: 'Document',
    items: [
      { chords: ['mod+s'], label: 'Save' },
      { chords: ['mod+p'], label: 'Print' },
      // Both print the annotations; Shift prints them from a temporary
      // flattened PDF instead of from the page view.
      { chords: ['mod+shift+p'], label: 'Print a flattened copy' },
      { chords: ['mod+o'], label: 'Open a PDF', desktopAppOnly: true },
      { chords: ['mod+shift+e'], label: 'Export annotated PDF', desktopAppOnly: true },
      // Nightly ('tab-keys'): shown only while the flag is on.
      { chords: ['alt+shift+]'], label: 'Next open document', flag: 'tab-keys' },
      { chords: ['alt+shift+['], label: 'Previous open document', flag: 'tab-keys' },
      { chords: ['alt+o'], label: 'Next version of the document', flag: 'drawboard-keys' },
      { chords: ['alt+u'], label: 'Previous version of the document', flag: 'drawboard-keys' },
    ],
  },
  {
    title: 'Help',
    items: [
      { chords: ['?', 'mod+/'], label: 'Show or hide this list' },
    ],
  },
];

/** Every chord the sheet promises, for the tests. */
export const documentedChords = (sections = SHORTCUT_SECTIONS) => [
  ...new Set(sections.flatMap((section) => section.items.flatMap((item) => item.chords))),
];

const NAMED_KEYS = {
  space: 'Space',
  enter: 'Enter',
  escape: 'Esc',
  delete: 'Delete',
  backspace: 'Backspace',
  arrows: 'Arrow keys',
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
  pageup: 'Page Up',
  pagedown: 'Page Down',
  home: 'Home',
  end: 'End',
  numbers: '1 to 9',
  f3: 'F3',
  click: 'Click',
  drag: 'Drag',
  scroll: 'Scroll',
  'right-drag': 'Right-drag',
  '=': '+',
};

/**
 * The keycaps for one chord. `isMac` turns 'mod' into ⌘; elsewhere it is
 * Ctrl. Alt stays "Alt" on every platform because the tool tooltips print
 * "Alt+V" and the sheet must say the same thing they do.
 */
export function chordKeycaps(chord, { isMac = false } = {}) {
  const parts = String(chord).split('+');
  // A chord ending in '+' itself is not used; '=' stands for the plus key.
  const key = parts.pop();
  const caps = parts.map((part) => {
    if (part === 'mod') return isMac ? '⌘' : 'Ctrl';
    if (part === 'shift') return 'Shift';
    if (part === 'alt') return 'Alt';
    if (part === 'ctrl') return 'Ctrl';
    return part;
  });
  caps.push(NAMED_KEYS[key] || (key.length === 1 ? key.toUpperCase() : key));
  return caps;
}

/** The sheet for one platform: desktop-app-only rows dropped on the web. */
export function shortcutSectionsFor({ isDesktopApp = false } = {}) {
  return SHORTCUT_SECTIONS
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => (isDesktopApp || !item.desktopAppOnly)
        && (!item.flag || isFeatureOn(item.flag))),
    }))
    .filter((section) => section.items.length > 0);
}

/**
 * Does this keydown open (or close) the sheet? "?" — Shift+/ on most
 * layouts, its own key on others — or Cmd/Ctrl+/. Never with Alt, which
 * types other characters on many layouts.
 */
export function isShortcutsSheetKey(event) {
  if (!event || event.altKey) return false;
  const mod = Boolean(event.metaKey || event.ctrlKey);
  if (event.key === '?' && !mod) return true;
  return mod && !event.shiftKey && (event.key === '/' || event.code === 'Slash');
}

/**
 * Does this keydown flip snapping on or off? Shift+S, with no Cmd / Ctrl /
 * Alt (SnappingToggle.jsx useSnappingShortcut). By key code, so a layout that
 * types another letter there still has it.
 */
export function isSnappingToggleKey(event) {
  if (!event || !event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || event.repeat) return false;
  return event.code === 'KeyS' || event.key === 'S';
}

/** Window event the sheet listens for; anything can open it with this. */
export const OPEN_SHORTCUTS_EVENT = 'survey:open-keyboard-shortcuts';

export function openKeyboardShortcuts() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_SHORTCUTS_EVENT));
}
