// Pure helpers for action menus (components/MenuRows.jsx draws the rows).
// No React here, so node tests can import it.

// First match wins, so the longer phrases come before the single words.
const ICON_BY_LABEL = [
  [/^move\b/i, 'moveTo'],
  [/^copy to\b/i, 'moveTo'],
  // A link, as Get link: Copy link and Copy text sat together on one icon.
  [/^copy link\b/i, 'hyperlink'],
  [/^duplicate\b/i, 'duplicate'],
  [/^copy\b/i, 'copy'],
  [/^cut\b/i, 'scissors'],
  [/^paste\b/i, 'paste'],
  [/^rename\b/i, 'edit'],
  // Phone pass (KAL-652): these rows sat bare among rows with icons.
  [/^edit details\b/i, 'editList'],
  [/^details\b/i, 'infoCircle'],
  // The app the file goes to (SUITE-RULES, "One icon for one thing").
  [/^send to walkthru\b/i, 'sendToWalkthru'],
  [/^send (back )?to plot\b/i, 'sendToPlot'],
  [/^add from walkthru\b/i, 'sendToWalkthru'],
  [/^(add|edit) labels?\b/i, 'tag'],
  [/^pdf tools\b/i, 'document'],
  [/^merge\b/i, 'pages'],
  [/^(un)?lock\b/i, 'lock'],
  [/^share\b|^invite people\b/i, 'share'],
  [/^get link\b/i, 'hyperlink'],
  [/^add member\b/i, 'userPlus'],
  // "Manage team" opens the list of people; "Project settings" has the gear.
  [/^manage team\b/i, 'users'],
  [/^project settings\b/i, 'settings'],
  [/^manage\b/i, 'settings'],
  [/^close\b/i, 'lock'],
  [/^reopen\b/i, 'undo'],
  [/^resolve\b/i, 'check'],
  [/^leave\b/i, 'signout'],
  [/^(make|making) available offline\b/i, 'availableOffline'],
  // KAL-907 round 5 (audit S5): a device file's Open and Save to my account
  // rows sat bare among rows with icons.
  [/^open\b/i, 'document'],
  [/^(save to|sign in to save)\b/i, 'upload'],
  [/^upload\b/i, 'upload'],
  [/^download\b|^export\b/i, 'download'],
  [/^restore\b/i, 'undo'],
  [/^make (owner|editor|commenter|viewer)\b|^change role\b/i, 'userRole'],
  [/^resend\b/i, 'mail'],
  [/^invite\b/i, 'users'],
  [/^view activity\b/i, 'history'],
  [/^delete\b|^remove\b|^revoke\b/i, 'trash'],
];

export function menuIconFor(label) {
  const text = String(label || '').trim();
  const hit = ICON_BY_LABEL.find(([pattern]) => pattern.test(text));
  return hit ? hit[1] : null;
}

/** Danger rows last, behind one separator; the other rows keep their order. */
// A caller may put { separator: true, key } between groups of rows. A line
// never starts or ends a group of rows or sits next to another line, so a
// group that comes out empty (a row that only shows for some people) leaves
// no stray line.
function tidySeparators(rows) {
  const out = [];
  for (const row of rows) {
    if (row.separator && (!out.length || out[out.length - 1].separator)) continue;
    out.push(row);
  }
  while (out.length && out[out.length - 1].separator) out.pop();
  return out;
}

export function arrangeMenuItems(items = []) {
  const list = items.filter(Boolean);
  const safe = tidySeparators(list.filter((item) => !item.danger));
  const danger = list.filter((item) => item.danger);
  if (!danger.length) return safe;
  if (!safe.some((item) => !item.separator)) return danger;
  return [...safe, { separator: true, key: 'danger-separator' }, ...danger];
}

// Where an action menu opened from a row's More button goes: under the button,
// its right edge on the button's, flipped above when it would run off the
// bottom. Fixed to the window, so a scrolling list (the access lists) never
// clips it. `rect` is the button's getBoundingClientRect().
export function menuAtButton(rect, { width = 180, height = 160, gap = 4, margin = 8, viewport = { width: 1024, height: 768 } } = {}) {
  const left = Math.max(margin, Math.min(rect.right - width, viewport.width - width - margin));
  const below = rect.bottom + gap;
  const top = below + height <= viewport.height - margin ? below : Math.max(margin, rect.top - gap - height);
  return { left, top };
}

// A menu row is 28px on a mouse and 44px on a touch screen (hub.css), which
// menuAtButton needs to know before the menu is drawn.
export function menuRowHeight() {
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse), (hover: none)').matches ? 44 : 28;
}

// The rows' words are 16px on a touch screen, so the card is wider there: at
// 180px "Remove from team" ran into the card's edge.
export function menuCardWidth() {
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse), (hover: none)').matches ? 216 : 180;
}
