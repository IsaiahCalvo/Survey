/* Projects: Issues and Tasks (flag `project-issues`, Drawboard Projects
   parity). Pure helpers, no React and no network, so tests/projectItems.test.mjs
   can run them. The data hook is projectItemsData.js; the screen is
   ProjectItemsPanel.jsx; the tables are migration
   20261110172000_project_items.sql. */

import { daysApart } from '../utils/dateWords.js';
import { searchKey } from '../utils/searchText.js';

export const ITEM_KINDS = Object.freeze({
  issue: Object.freeze({ key: 'issue', one: 'Issue', many: 'Issues', prefix: 'ISS' }),
  task: Object.freeze({ key: 'task', one: 'Task', many: 'Tasks', prefix: 'TSK' }),
});

/* Drawboard's statuses and its three groups. Draft is where a new item
   starts. Issues and Tasks each have their own list (statusesFor): only a
   Task can be On Hold, only an Issue Approved or Rejected. `tone` picks the
   dot colour (projectItems.css). */
export const ITEM_STATUSES = Object.freeze([
  { key: 'draft', label: 'Draft', group: 'unstarted', tone: 'muted' },
  { key: 'open', label: 'Open', group: 'started', tone: 'info' },
  { key: 'pending', label: 'Pending', group: 'started', tone: 'warning' },
  { key: 'in_review', label: 'In Review', group: 'started', tone: 'review' },
  { key: 'on_hold', label: 'On Hold', group: 'started', tone: 'hold' },
  { key: 'closed', label: 'Closed', group: 'done', tone: 'done' },
  { key: 'approved', label: 'Approved', group: 'done', tone: 'success' },
  { key: 'rejected', label: 'Rejected', group: 'done', tone: 'danger' },
]);

export const STATUS_GROUPS = Object.freeze([
  { key: 'unstarted', label: 'Unstarted' },
  { key: 'started', label: 'Started' },
  { key: 'done', label: 'Done' },
]);

const KIND_STATUS_KEYS = Object.freeze({
  issue: ['draft', 'open', 'pending', 'in_review', 'closed', 'approved', 'rejected'],
  task: ['draft', 'open', 'pending', 'in_review', 'on_hold', 'closed'],
});
/** The statuses one kind of item can take, in Drawboard's order. */
export const statusesFor = (kind) => {
  const keys = KIND_STATUS_KEYS[kind] || KIND_STATUS_KEYS.issue;
  return ITEM_STATUSES.filter((s) => keys.includes(s.key));
};

const STATUS_BY_KEY = new Map(ITEM_STATUSES.map((s) => [s.key, s]));
export const statusInfo = (key) => STATUS_BY_KEY.get(key) || ITEM_STATUSES[0];
export const statusLabel = (key) => statusInfo(key).label;
export const isDone = (item) => statusInfo(item?.status).group === 'done';

export const DUE_SOON_DAYS = 7;

export function itemCode(kind, number) {
  const prefix = (ITEM_KINDS[kind] || ITEM_KINDS.issue).prefix;
  // An item made with no signal gets its number when it reaches the server.
  return Number(number) > 0 ? `${prefix}-${Number(number)}` : `${prefix}-new`;
}

/* Today as YYYY-MM-DD in the device's own time zone (due dates are plain
   dates, not moments). */
export function localDay(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseYmd(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!Number.isInteger(y) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return [y, m, d];
}

function dayDiff(fromDay, toDay) {
  const from = parseYmd(fromDay);
  const to = parseYmd(toDay);
  if (!from || !to) return NaN;
  const a = Date.UTC(from[0], from[1] - 1, from[2]);
  const b = Date.UTC(to[0], to[1] - 1, to[2]);
  return Math.round((b - a) / 86400000);
}

export function isOverdue(item, today) {
  if (!item?.due_date || isDone(item)) return false;
  const diff = dayDiff(today, item.due_date);
  return Number.isFinite(diff) && diff < 0;
}

export function isDueSoon(item, today) {
  if (!item?.due_date || isDone(item)) return false;
  const left = dayDiff(today, item.due_date);
  return Number.isFinite(left) && left >= 0 && left <= DUE_SOON_DAYS;
}

/* "Nov 12" this year, "Nov 12, 2027" another year. */
export function formatDue(day, today) {
  const parts = parseYmd(day);
  if (!parts) return '';
  const [y, m, d] = parts;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const base = `${months[m - 1]} ${d}`;
  return typeof today === 'string' && today.slice(0, 4) === String(y) ? base : `${base}, ${y}`;
}

/* Comma separated tags, trimmed, 1 to 40 characters, no repeats (any case). */
export function parseItemTags(text) {
  const out = [];
  for (const raw of String(text || '').split(',')) {
    const tag = raw.trim().slice(0, 40).trim();
    if (tag && !out.some((t) => t.toLowerCase() === tag.toLowerCase())) out.push(tag);
  }
  return out;
}

/** The people an assignee list offers. Two people with one name each get
    their email as a second line, or nobody can tell them apart (#2605). */
export function assigneeOptions(members, userId = null, assigneeId = null) {
  const key = (m) => String(m.name || 'Teammate').trim().toLowerCase();
  const count = new Map();
  for (const m of members) count.set(key(m), (count.get(key(m)) || 0) + 1);
  const list = members.map((m) => ({
    value: m.id,
    label: `${m.name || 'Teammate'}${m.id === userId ? ' (you)' : ''}`,
    ...(count.get(key(m)) > 1 && m.email ? { detail: m.email } : {}),
  }));
  // Someone who has since left the project keeps their place, as on a Survey Marker.
  if (assigneeId && members.length && !members.some((m) => m.id === assigneeId)) list.push({ value: assigneeId, label: 'Former member' });
  return list;
}

export const QUICK_FILTERS = Object.freeze([
  { key: 'created', label: 'Created by me' },
  { key: 'assigned', label: 'Assigned to me' },
  { key: 'due-soon', label: 'Due soon' },
  { key: 'overdue', label: 'Overdue' },
]);

/* The list's filters, all at once (an item must pass every one that is set):
   q          title or ID, any case, accents ignored, any part ("hinge",
              "12"); a whole ID that exists ("iss-10") finds only that one
   quick      Set of QUICK_FILTERS keys
   groups     Set of status group keys (empty = every group)
   tags       Set of tags (an item with any of them passes)
   assignees  Set of user ids ('none' = nobody assigned)
   archived   true = only archived items, false = only live ones */
export function filterItems(items, {
  q = '', quick = new Set(), groups = new Set(), tags = new Set(), assignees = new Set(),
  archived = false, userId = null, today = localDay(),
} = {}) {
  const needle = searchKey(q).trim();
  // A whole ID ("ISS-10") finds that one, not ISS-100 to ISS-109 too (#2529).
  const wholeId = Boolean(needle) && (items || []).some((i) => (
    i && typeof i === 'object' && Boolean(i.archived_at) === Boolean(archived) && itemCode(i.kind, i.number).toLowerCase() === needle
  ));
  const tagKeys = new Set([...tags].map((t) => String(t).toLowerCase()));
  return (items || []).filter((item) => {
    if (!item || typeof item !== 'object') return false;
    if (Boolean(item.archived_at) !== Boolean(archived)) return false;
    if (needle) {
      const code = itemCode(item.kind, item.number).toLowerCase();
      if (!(wholeId ? code === needle : code.includes(needle)) && !searchKey(item.title).includes(needle)) return false;
    }
    if (quick.has('created') && item.created_by !== userId) return false;
    if (quick.has('assigned') && item.assignee_id !== userId) return false;
    if (quick.has('due-soon') && !isDueSoon(item, today)) return false;
    if (quick.has('overdue') && !isOverdue(item, today)) return false;
    if (groups.size && !groups.has(statusInfo(item.status).group)) return false;
    const itemTags = Array.isArray(item.tags) ? item.tags : [];
    if (tagKeys.size && !itemTags.some((t) => tagKeys.has(String(t).toLowerCase()))) return false;
    if (assignees.size && !assignees.has(item.assignee_id || 'none')) return false;
    return true;
  });
}

export const ITEM_SORTS = Object.freeze([
  { key: 'number', label: 'ID' },
  { key: 'title', label: 'Summary' },
  { key: 'status', label: 'Status' },
  { key: 'assignee', label: 'Assignee' },
  { key: 'due', label: 'Due' },
]);

const STATUS_ORDER = new Map(ITEM_STATUSES.map((s, i) => [s.key, i]));

/* #2611: the picked order of an items list, kept on this device. */
export const ITEMS_SORT_KEY = 'survey.items.sort';
const ITEMS_SORTS = ['number', 'title', 'status', 'assignee', 'due'];

export function readItemsSort(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem(ITEMS_SORT_KEY) || 'null');
    if (ITEMS_SORTS.includes(parsed?.key) && (parsed.dir === 'asc' || parsed.dir === 'desc')) {
      return { key: parsed.key, dir: parsed.dir };
    }
  } catch { /* private mode, or not our JSON */ }
  return { key: 'number', dir: 'desc' };
}

export function writeItemsSort(storage, { key, dir }) {
  try { storage?.setItem(ITEMS_SORT_KEY, JSON.stringify({ key, dir })); } catch { /* private mode */ }
}

/* Newest first by ID is the list's default. Items with no due date or no
   assignee always sort last, both ways. */
export function sortItems(items, key = 'number', dir = 'desc', { memberName = () => '' } = {}) {
  const sign = dir === 'asc' ? 1 : -1;
  const value = (item) => {
    switch (key) {
      case 'status': return STATUS_ORDER.get(item?.status) ?? 0;
      case 'assignee': return item?.assignee_id ? String(memberName(item.assignee_id) || '').toLowerCase() : null;
      case 'due': return item?.due_date || null;
      default: return Number(item?.number) || 0;
    }
  };
  return [...(items || []).filter(Boolean)].sort((a, b) => {
    // Numbers as numbers (Sheet 2 before Sheet 10), as Documents sorts (#2587).
    if (key === 'title') {
      return sign * String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base', numeric: true })
        || (Number(b.number) || 0) - (Number(a.number) || 0);
    }
    const va = value(a);
    const vb = value(b);
    if (va == null && vb == null) return (Number(b.number) || 0) - (Number(a.number) || 0);
    if (va == null) return 1;
    if (vb == null) return -1;
    if (va < vb) return -sign;
    if (va > vb) return sign;
    return (Number(b.number) || 0) - (Number(a.number) || 0);
  });
}

export function allItemTags(items) {
  const seen = new Map();
  for (const item of items || []) {
    if (!Array.isArray(item?.tags)) continue;
    for (const tag of item.tags) {
      if (typeof tag !== 'string' || !tag.trim()) continue;
      const k = tag.toLowerCase();
      if (!seen.has(k)) seen.set(k, tag);
    }
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/* "<project> - Issues Register - 2026-11-10 05-33.csv", as Drawboard names
   it (local 24-hour time, a hyphen for the colon). */
export function registerFileName(projectName, kind, now = new Date()) {
  const many = (ITEM_KINDS[kind] || ITEM_KINDS.issue).many;
  const safe = String(projectName || 'Project').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Project';
  const pad = (n) => String(n).padStart(2, '0');
  return `${safe} - ${many} Register - ${localDay(now)} ${pad(now.getHours())}-${pad(now.getMinutes())}.csv`;
}

/* Every field in double quotes, empty ones too, as Drawboard writes it. A
   cell that starts with = + - @ gets a ' first so Excel never runs it as a
   formula (Drawboard does not do this; Survey does). */
function csvCell(value) {
  const text = value == null ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/* "2026-11-10T01:08": UTC, minutes, no seconds, no Z. */
function utcMinute(iso) {
  const at = Date.parse(iso || '');
  return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 16) : '';
}

/* Drawboard's 14 columns, in its order. */
export const REGISTER_COLUMNS = Object.freeze([
  'ID', 'AssetLinks', 'Summary', 'Description', 'Due date', 'Created at (UTC)', 'Last updated at (UTC)',
  'Status', 'Drawings', 'Documents', 'Assigned to', 'Created by', 'Most recent comment', 'Tags',
]);

/* The register, one row per item. Survey's project files are drawings, so
   linked files go under Drawings; Documents and AssetLinks stay empty until
   Survey has those kinds of link. */
export function itemsCsv(items, {
  memberName = () => '', docName = () => '', lastComment = () => '',
} = {}) {
  const rows = [REGISTER_COLUMNS];
  for (const item of items || []) {
    if (!item || typeof item !== 'object') continue;
    const links = Array.isArray(item.links) ? item.links : [];
    const tags = Array.isArray(item.tags) ? item.tags.filter((t) => typeof t === 'string') : [];
    rows.push([
      itemCode(item.kind, item.number),
      '',
      item.title || '',
      item.description || '',
      item.due_date || '',
      utcMinute(item.created_at),
      utcMinute(item.updated_at),
      statusLabel(item.status),
      links.filter((l) => l && l.document_id != null).map((l) => docName(l.document_id)).filter(Boolean).join(', '),
      '',
      item.assignee_id ? memberName(item.assignee_id) || '' : '',
      item.created_by ? memberName(item.created_by) || '' : '',
      lastComment(item.id) || '',
      tags.join(', '),
    ]);
  }
  return `\ufeff${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/* One line of the Activity tab, Drawboard's words: "changed the status from
   'Draft' to 'Open'". */
export function describeEvent(event, { memberName = () => '', kind = 'issue' } = {}) {
  const q = (v) => `'${v}'`;
  const one = (ITEM_KINDS[kind] || ITEM_KINDS.issue).one.toLowerCase();
  switch (event?.action) {
    case 'created': return `created the ${one}`;
    case 'title': return `changed the summary from ${q(event.from_value || '')} to ${q(event.to_value || '')}`;
    case 'description': return 'edited the description';
    case 'status': return `changed the status from ${q(statusLabel(event.from_value))} to ${q(statusLabel(event.to_value))}`;
    case 'assignee':
      if (!event.to_value) return 'removed the assignee';
      return `assigned it to ${memberName(event.to_value) || 'a teammate'}`;
    case 'due':
      if (!event.to_value) return 'removed the due date';
      return event.from_value
        ? `changed the due date from ${q(formatDue(event.from_value, localDay()))} to ${q(formatDue(event.to_value, localDay()))}`
        : `set the due date to ${q(formatDue(event.to_value, localDay()))}`;
    case 'tags': return event.to_value ? `changed the labels to ${q(event.to_value)}` : 'removed the labels';
    case 'links': {
      const before = Number(event.from_value) || 0;
      const after = Number(event.to_value) || 0;
      return after > before ? 'linked a document' : 'unlinked a document';
    }
    // Nightly 'project-photos' (migration 20261114120000).
    case 'photo_added': return 'added a photo';
    case 'photo_removed': return 'removed a photo';
    case 'archived': return `archived the ${one}`;
    case 'unarchived': return `unarchived the ${one}`;
    default: return 'made a change';
  }
}

/* Fields a duplicate keeps (Drawboard: title as-is, status, due date,
   assignee, description, links). It gets a new ID; comments and history stay
   with the original. */
export function duplicateFields(item) {
  const links = Array.isArray(item?.links) ? item.links.filter((l) => l && l.document_id != null) : [];
  const tags = Array.isArray(item?.tags) ? item.tags.filter((t) => typeof t === 'string') : [];
  return {
    kind: item?.kind || 'issue',
    status: item?.status || 'draft',
    title: item?.title || '',
    description: item?.description || '',
    assignee_id: item?.assignee_id || null,
    due_date: item?.due_date || null,
    tags: [...tags],
    links: links.map((l) => ({ document_id: l.document_id })),
  };
}

/* Counts for the status-group chips, over the live (not archived) items. */
/* Counts for the list you are looking at: open by default, archived when the
   archived list is showing, so a chip never says 0 over rows it would find. */
export function groupCounts(items, { archived = false } = {}) {
  const counts = { unstarted: 0, started: 0, done: 0 };
  for (const item of items || []) {
    if (!item || typeof item !== 'object') continue;
    if (Boolean(item.archived_at) !== Boolean(archived)) continue;
    counts[statusInfo(item.status).group] += 1;
  }
  return counts;
}

/* "Just now", "5 mins ago", "3 hours ago", "Yesterday", "4 days ago", or the
   date once it is more than a week old. */
export function timeAgo(iso, now = Date.now()) {
  const at = typeof iso === 'number' ? iso : Date.parse(iso || '');
  if (!at) return '';
  const mins = Math.floor((now - at) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} ${mins === 1 ? 'min' : 'mins'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = daysApart(at, now);
  if (days <= 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return formatDue(localDay(new Date(at)), localDay(new Date(now)));
}
