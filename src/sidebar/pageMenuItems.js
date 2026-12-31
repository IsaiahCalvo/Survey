// The page menu's one list (owner 2026-10-07): the Pages tab's page menu
// (right-click a thumbnail, or its "..." button) and the viewer's page menu
// (right-click / long-press a page with Pan or Select) are built from THIS
// list and run THIS dispatcher, so the two can never drift.
//
// Pure: no React, no DOM. sidebar/PageActionsMenu.jsx draws the entries.

/**
 * @param {object} o
 * @param {number} o.pageNumber     the page the menu acts on
 * @param {number[]} [o.pageNumbers] several selected pages the menu acts on
 *                                  (owner 2026-10-07, multi-select): title
 *                                  "3 pages", only the actions that apply to
 *                                  a selection (cut, copy, paste, duplicate,
 *                                  rotate, delete)
 * @param {boolean} [o.select]      adds "Select" (the phone Pages sheet:
 *                                  starts picking several pages)
 * @param {number} o.pageCount      pages in the document
 * @param {number|null} o.clipboardPage  page on the page clipboard
 * @param {'cut'|'copy'|null} o.clipboardType
 * @param {boolean} o.hasTransform  the page has a mirror (Reset has work to do)
 * @param {object|null} o.move      { canUp, canDown } adds Move up / down (the
 *                                  phone Pages sheet: one step at a time, next
 *                                  to hold-and-drag)
 * @param {object} o.available      { [handler]: false } hides the items of a
 *                                  page operation the host does not have
 *                                  (availableActions below)
 * @param {boolean} [o.compact]     the phone (owner 2026-10-07: "it's massive
 *                                  on mobile, and it requires one scroll to get
 *                                  to the delete button"): the less-used rows
 *                                  (blank pages, mirror, reset, move up /
 *                                  down) sit under one "More" row, so the menu
 *                                  fits a 375x667 iPhone SE with 44px rows.
 *                                  That row is { key: 'more', more: [...] }.
 * @param {boolean} [o.readOnly]   read-only document / viewer role: no
 *                                  page operation is offered
 * @returns {Array<{key:string,label?:string,icon?:string,disabled?:boolean,danger?:boolean,separator?:boolean,header?:boolean}>}
 */
export function buildPageMenuItems({
  pageNumber,
  pageNumbers = null,
  pageCount,
  clipboardPage = null,
  clipboardType = null,
  hasTransform = false,
  move = null,
  select = false,
  available = {},
  compact = false,
  readOnly = false,
} = {}) {
  // Read-only / viewer role: every page operation edits the document.
  const has = (key) => !readOnly && available[key] !== false;
  // The clipboard holds one page number or several (an array).
  const hasClipboard = Array.isArray(clipboardPage) ? clipboardPage.length > 0 : Boolean(clipboardPage);
  const many = Array.isArray(pageNumbers) && pageNumbers.length > 1 ? pageNumbers.length : 0;
  if (many) {
    return joinGroups([
      [{ key: 'header', header: true, label: `${many} pages` }],
      [
        has('cut') && { key: 'cut', label: 'Cut', icon: 'scissors' },
        has('copy') && { key: 'copy', label: 'Copy', icon: 'copy' },
        has('paste') && { key: 'pasteAbove', label: 'Paste above', icon: 'paste', disabled: !hasClipboard },
        has('paste') && { key: 'pasteBelow', label: 'Paste below', icon: 'paste', disabled: !hasClipboard },
        has('duplicate') && { key: 'duplicate', label: 'Duplicate', icon: 'duplicate' },
      ],
      [
        has('rotate') && { key: 'rotateLeft', label: 'Rotate left', icon: 'rotateCcw' },
        has('rotate') && { key: 'rotateRight', label: 'Rotate right', icon: 'rotateCw' },
      ],
      [
        // A document keeps at least one page.
        has('delete') && { key: 'delete', label: 'Delete', icon: 'trash', danger: true, disabled: !(pageCount > many) },
      ],
    ]);
  }
  // Pasting a cut page onto itself would do nothing.
  const pasteIsNoop = clipboardType === 'cut' && clipboardPage === pageNumber;
  const pasteOff = !hasClipboard || pasteIsNoop;
  if (compact) {
    const more = joinGroups([
      [
        has('insertBlank') && { key: 'insertAbove', label: 'Blank page above', icon: 'pageAbove' },
        has('insertBlank') && { key: 'insertBelow', label: 'Blank page below', icon: 'pageBelow' },
        !readOnly && available.insertSized === true && { key: 'insertSized', label: 'Blank page, pick size…', icon: 'pageSize' },
        // Nightly 'page-templates': only when the host passes its handler.
        !readOnly && available.insertTemplate === true && { key: 'insertTemplate', label: 'Template page below', icon: 'pageTemplate' },
      ],
      [
        has('mirror') && { key: 'mirrorH', label: 'Mirror horizontally', icon: 'flipHorizontal' },
        has('mirror') && { key: 'mirrorV', label: 'Mirror vertically', icon: 'flipVertical' },
        has('reset') && { key: 'reset', label: 'Reset', icon: 'reset', disabled: !hasTransform },
      ],
      move ? [
        { key: 'moveUp', label: 'Move up', icon: 'chevronUp', disabled: !move.canUp },
        { key: 'moveDown', label: 'Move down', icon: 'chevronDown', disabled: !move.canDown },
      ] : [],
    ]);
    const moreRows = more.filter((item) => !item.separator);
    return joinGroups([
      [{ key: 'header', header: true, label: `Page ${pageNumber}` }],
      select ? [{ key: 'select', label: 'Select', icon: 'listChecks' }] : [],
      [
        has('cut') && { key: 'cut', label: 'Cut', icon: 'scissors' },
        has('copy') && { key: 'copy', label: 'Copy', icon: 'copy' },
        has('paste') && { key: 'pasteAbove', label: 'Paste above', icon: 'paste', disabled: pasteOff },
        has('paste') && { key: 'pasteBelow', label: 'Paste below', icon: 'paste', disabled: pasteOff },
        has('duplicate') && { key: 'duplicate', label: 'Duplicate', icon: 'duplicate' },
      ],
      [
        has('rotate') && { key: 'rotateLeft', label: 'Rotate left', icon: 'rotateCcw' },
        has('rotate') && { key: 'rotateRight', label: 'Rotate right', icon: 'rotateCw' },
        // One leftover row is shown as itself, not behind "More".
        ...(moreRows.length > 1
          ? [{ key: 'more', label: 'More', icon: 'moreHorizontal', more, backLabel: `Page ${pageNumber}` }]
          : moreRows),
      ],
      [
        has('delete') && { key: 'delete', label: 'Delete', icon: 'trash', danger: true, disabled: !(pageCount > 1) },
      ],
    ]);
  }
  return joinGroups([
    [{ key: 'header', header: true, label: `Page ${pageNumber}` }],
    select ? [{ key: 'select', label: 'Select', icon: 'listChecks' }] : [],
    move ? [
      { key: 'moveUp', label: 'Move up', icon: 'chevronUp', disabled: !move.canUp },
      { key: 'moveDown', label: 'Move down', icon: 'chevronDown', disabled: !move.canDown },
    ] : [],
    [
      has('cut') && { key: 'cut', label: 'Cut', icon: 'scissors' },
      has('copy') && { key: 'copy', label: 'Copy', icon: 'copy' },
      has('paste') && { key: 'pasteAbove', label: 'Paste above', icon: 'paste', disabled: pasteOff },
      has('paste') && { key: 'pasteBelow', label: 'Paste below', icon: 'paste', disabled: pasteOff },
      has('duplicate') && { key: 'duplicate', label: 'Duplicate', icon: 'duplicate' },
    ],
    [
      has('insertBlank') && { key: 'insertAbove', label: 'Blank page above', icon: 'pageAbove' },
      has('insertBlank') && { key: 'insertBelow', label: 'Blank page below', icon: 'pageBelow' },
      !readOnly && available.insertSized === true && { key: 'insertSized', label: 'Blank page, pick size…', icon: 'pageSize' },
      !readOnly && available.insertTemplate === true && { key: 'insertTemplate', label: 'Template page below', icon: 'pageTemplate' },
    ],
    [
      has('rotate') && { key: 'rotateLeft', label: 'Rotate left', icon: 'rotateCcw' },
      has('rotate') && { key: 'rotateRight', label: 'Rotate right', icon: 'rotateCw' },
      has('mirror') && { key: 'mirrorH', label: 'Mirror horizontally', icon: 'flipHorizontal' },
      has('mirror') && { key: 'mirrorV', label: 'Mirror vertically', icon: 'flipVertical' },
      // Owner 2026-10-06: an item with nothing to act on is disabled.
      has('reset') && { key: 'reset', label: 'Reset', icon: 'reset', disabled: !hasTransform },
    ],
    [
      // A document cannot have zero pages.
      has('delete') && { key: 'delete', label: 'Delete', icon: 'trash', danger: true, disabled: !(pageCount > 1) },
    ],
  ]);
}

/**
 * The viewer's extra rows for a right-click on bare page space (Drawboard
 * gap #16), put above the page operations: Select all markups on this page,
 * Paste in place (the copied marks at their original spot), Set page scale
 * (the measure scale dialog). Read-only keeps only Select all.
 * @param {object} o
 * @param {object} [o.available]        { [handler]: false } as above
 * @param {boolean} [o.canPasteInPlace] something is on the marks clipboard
 * @param {boolean} [o.hasMarks]        the page has a mark to pick
 * @param {boolean} [o.readOnly]
 */
export function buildCanvasPageItems({ available = {}, canPasteInPlace = false, canUnlockAll = false, hasMarks = true, readOnly = false } = {}) {
  const has = (key) => available[key] !== false;
  return joinGroups([[
    has('selectAll') && { key: 'selectAllMarks', label: 'Select all on page', icon: 'selectGroup', disabled: !hasMarks },
    // Nightly 'page-menu-extras' (the host passes these handlers only then).
    has('selectText') && { key: 'selectAllText', label: 'Select all text', icon: 'textSelect' },
    !readOnly && has('unlockAll') && { key: 'unlockAll', label: 'Unlock all', icon: 'lock', disabled: !canUnlockAll },
    !readOnly && has('pasteInPlace') && { key: 'pasteInPlace', label: 'Paste in place', icon: 'paste', disabled: !canPasteInPlace },
    !readOnly && has('setScale') && { key: 'setScale', label: 'Set page scale', icon: 'measureScale' },
  ]]);
}

function joinGroups(rawGroups) {
  const groups = rawGroups.map((group) => group.filter(Boolean)).filter((group) => group.length > 0);
  const items = [];
  groups.forEach((group, index) => {
    if (index > 0) items.push({ key: `sep-${index}`, separator: true });
    items.push(...group);
  });
  return items;
}

/**
 * Runs a page menu item. `handlers` are the page operations
 * (hooks/usePageOperations.js through the host's props). `pageNumber` is one
 * page, or an array for a selection (the handlers then act on them all):
 *   cut(page) copy(page) paste(targetPage, position) duplicate(page)
 *   insertBlank(afterPage) rotate(page, delta) mirror(page, direction)
 *   reset(page) delete(page) move(page, offset)
 *   selectAll(page) pasteInPlace(page) setScale(page)  (viewer page menu)
 *   selectText(page) unlockAll(page)                    (Nightly page-menu-extras)
 *   insertSized(page)                                   (asks for a paper size)
 *   insertTemplate(afterPage)                           (Nightly page-templates)
 * Returns true when it ran something.
 */
export function runPageMenuAction(key, pageNumber, handlers = {}) {
  const call = (name, ...args) => {
    const fn = handlers[name];
    if (typeof fn !== 'function') return false;
    fn(...args);
    return true;
  };
  switch (key) {
    case 'select': return call('select', pageNumber);
    case 'moveUp': return call('move', pageNumber, -1);
    case 'moveDown': return call('move', pageNumber, 1);
    case 'cut': return call('cut', pageNumber);
    case 'copy': return call('copy', pageNumber);
    case 'pasteAbove': return call('paste', pageNumber, 'above');
    case 'pasteBelow': return call('paste', pageNumber, 'below');
    case 'duplicate': return call('duplicate', pageNumber);
    // A blank page goes after the page above it: above page n = after n - 1
    // (0 = the very top).
    case 'insertAbove': return call('insertBlank', pageNumber - 1);
    case 'insertBelow': return call('insertBlank', pageNumber);
    case 'insertSized': return call('insertSized', pageNumber);
    case 'insertTemplate': return call('insertTemplate', pageNumber);
    case 'rotateLeft': return call('rotate', pageNumber, -90);
    case 'rotateRight': return call('rotate', pageNumber, 90);
    case 'mirrorH': return call('mirror', pageNumber, 'horizontal');
    case 'mirrorV': return call('mirror', pageNumber, 'vertical');
    case 'reset': return call('reset', pageNumber);
    case 'delete': return call('delete', pageNumber);
    case 'selectAllMarks': return call('selectAll', pageNumber);
    case 'pasteInPlace': return call('pasteInPlace', pageNumber);
    case 'setScale': return call('setScale', pageNumber);
    case 'selectAllText': return call('selectText', pageNumber);
    case 'unlockAll': return call('unlockAll', pageNumber);
    default: return false;
  }
}

/** { [handler name]: boolean } for buildPageMenuItems' `available`. */
export function availableActions(handlers = {}) {
  return Object.fromEntries(
    ['cut', 'copy', 'paste', 'duplicate', 'insertBlank', 'rotate', 'mirror', 'reset', 'delete', 'selectAll', 'pasteInPlace', 'setScale', 'selectText', 'unlockAll', 'move', 'insertTemplate', 'insertSized']
      .map((name) => [name, typeof handlers[name] === 'function']),
  );
}

// KAL-793 (owner 2026-11-17: "the massive context menu just extends past the
// screen... some things should be condensed into submenus"). The viewer's
// desktop page menu keeps the everyday rows on top and folds the page
// operations into three submenus. Same items and keys as the flat list, so
// runPageMenuAction runs them unchanged; only the order and nesting differ.
const PAGE_SUBMENUS = Object.freeze([
  { key: 'insertPage', label: 'Insert page', icon: 'plus', keys: ['insertAbove', 'insertBelow', 'insertSized', 'insertTemplate'] },
  { key: 'copyMovePage', label: 'Copy or move page', icon: 'copy', keys: ['cut', 'copy', 'pasteAbove', 'pasteBelow', 'duplicate', 'moveUp', 'moveDown'] },
  { key: 'rotatePage', label: 'Rotate or mirror page', icon: 'rotateCw', keys: ['rotateLeft', 'rotateRight', 'mirrorH', 'mirrorV', 'reset'] },
]);
const PAGE_TOP_KEYS = Object.freeze(['pasteMarks', 'pasteInPlace', 'selectAllMarks', 'selectAllText', 'unlockAll', 'setScale']);

/**
 * Sort the flat page menu (the canvas rows + buildPageMenuItems) into
 *   Page 3                       (title)
 *   Paste, Paste in place, Select all, Unlock all, Set page scale
 *   ──
 *   Insert page ›   Copy or move page ›   Rotate or mirror page ›
 *   ──
 *   Delete page
 * A submenu with one item shows that item as a plain row; one with none is
 * left out. "Select all on page" and "Select all text" share a "Select all ›"
 * when both are there. Rows it does not know stay in the top group.
 * @returns {Array<object>} rows; a submenu row is { key, label, icon, submenu, disabled }
 */
export function nestPageMenuItems(flat = []) {
  const items = (Array.isArray(flat) ? flat : []).filter((it) => it && !it.separator);
  const header = items.find((it) => it.header) || null;
  const byKey = new Map(items.filter((it) => !it.header).map((it) => [it.key, it]));
  const submenuKeys = new Set(PAGE_SUBMENUS.flatMap((group) => group.keys));
  const asRow = (group, list) => (list.length === 1
    ? list[0]
    : { key: group.key, label: group.label, icon: group.icon, submenu: list, disabled: list.every((it) => it.disabled) });

  const top = [];
  PAGE_TOP_KEYS.forEach((key) => {
    if (key === 'selectAllText') return;
    const it = byKey.get(key);
    if (!it) return;
    if (key === 'selectAllMarks' && byKey.has('selectAllText')) {
      top.push(asRow({ key: 'selectAll', label: 'Select all', icon: 'selectGroup' }, [
        { ...it, label: 'Marks on this page' },
        { ...byKey.get('selectAllText'), label: 'Text on this page' },
      ]));
      return;
    }
    top.push(it);
  });
  if (!byKey.has('selectAllMarks') && byKey.has('selectAllText')) top.push(byKey.get('selectAllText'));
  byKey.forEach((it, key) => {
    if (!PAGE_TOP_KEYS.includes(key) && !submenuKeys.has(key) && key !== 'delete') top.push(it);
  });

  const middle = PAGE_SUBMENUS
    .map((group) => [group, group.keys.map((key) => byKey.get(key)).filter(Boolean)])
    .filter(([, list]) => list.length > 0)
    .map(([group, list]) => asRow(group, list));
  const del = byKey.get('delete');

  const rows = header ? [header] : [];
  [top, middle, del ? [{ ...del, label: 'Delete page' }] : []]
    .filter((group) => group.length > 0)
    .forEach((group, index) => {
      if (index > 0) rows.push({ key: `sep-nest-${index}`, separator: true });
      rows.push(...group);
    });
  return rows;
}
