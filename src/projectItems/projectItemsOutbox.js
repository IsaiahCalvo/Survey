/* Issues and Tasks made or changed with no signal (#2481, #2457) stay on this
   device and go to the server when the signal is back (every app works
   offline and syncs later). Before this a save with no signal toasted
   "Failed to fetch", the field snapped back and the text was gone.

   One queue (the outbox) per person and project, in localStorage, with the
   last list read from the server, so the Issues list still opens with no
   signal. An item has at most one waiting change: a new item that never
   reached the server keeps its later edits in its own insert, and an edit
   waiting on a server item takes later edits in, keeping the value each
   field had before the first one (its base).

   Sending a waiting edit reads the server's row first. A field nobody else
   changed since is sent. A field someone else changed too is a clash: the
   server's value stays, and the clash is handed back with both values so the
   screen can offer "Keep mine" instead of either side being lost.

   Items made here get their id here, so an insert whose answer was lost is
   harmless to send again (the server already has that id).

   Pure: storage and the Supabase client are passed in, so the Node tests
   drive this file with a fake server. */
import { itemCode, statusesFor } from './projectItems.js';

export const OUTBOX_PREFIX = 'survey.projectItems.outbox.v1:';

// What an insert may carry. The server sets number, who made it and when.
const INSERT_FIELDS = ['id', 'project_id', 'kind', 'title', 'description', 'status', 'assignee_id', 'due_date', 'tags', 'links'];

export function outboxKey(projectId, userId) {
  return `${OUTBOX_PREFIX}${userId || 'anon'}:${projectId}`;
}

export function safeStorage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** { ops, rows }: rows is the last list read from the server (null if none). */
export function readOutbox(storage, key) {
  try {
    const raw = storage?.getItem?.(key);
    if (!raw) return { ops: [], rows: null };
    const saved = JSON.parse(raw);
    return {
      ops: Array.isArray(saved?.ops) ? saved.ops.filter((op) => op && op.id && ['create', 'update', 'comment'].includes(op.type)) : [],
      rows: Array.isArray(saved?.rows) ? saved.rows.filter(Boolean) : null,
    };
  } catch {
    return { ops: [], rows: null };
  }
}

/** Saves the queue (and the server list, when given). False when storage is full or blocked. */
export function writeOutbox(storage, key, { ops, rows }) {
  if (!storage) return false;
  const prev = readOutbox(storage, key);
  const next = { ops: ops ?? prev.ops, rows: rows === undefined ? prev.rows : rows };
  try {
    if (!next.ops.length && !next.rows) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(next));
    return true;
  } catch {
    // Full: the queue matters more than the cached list.
    try { storage.setItem(key, JSON.stringify({ ops: next.ops, rows: null })); return true; } catch { return false; }
  }
}

function deviceOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

/**
 * True when a save failed for want of a signal, so it should wait on the
 * device. A server answer with an error code (not allowed, a broken rule) is
 * not kept: it would fail the same way later.
 */
export function isWaitForSignalError(error, { online = deviceOnline() } = {}) {
  if (!error) return false;
  const code = String(error.code || '');
  if (code === 'NO_EDIT_ACCESS' || /^(PGRST\d+|[0-9A-Z]{5})$/.test(code)) return false;
  if (online === false) return true;
  // No code: the request never got a database answer (no signal, a dropped
  // or aborted request, a gateway hiccup). Like the Library outbox, it waits.
  return true;
}

/** updated_at only moves forward: an older copy never replaces a newer one.
   True when `row` is as new as `known` or newer (or either has no time). The
   one rule for which copy of an item wins: list reads, sends, saves and live
   changes (projectLiveSync.js) all use it against the newest server copy. */
export function newerOrSame(row, known) {
  return !known?.updated_at || !row?.updated_at
    || Date.parse(row.updated_at) >= Date.parse(known.updated_at);
}

export function sameValue(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function newOpId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Adds a new item made here. `row` carries its id (made here) and fields. */
export function queueCreate(ops, row, { now = () => new Date().toISOString() } = {}) {
  const at = now();
  return [...ops.filter((op) => op.id !== row.id), { opId: newOpId(), type: 'create', id: row.id, row: { ...row }, queuedAt: at }];
}

/**
 * Adds an edit. `before` is the item as shown before this edit. A new item
 * still waiting takes the edit into its insert; a waiting edit takes it in
 * and keeps each field's first base.
 */
export function queueUpdate(ops, { id, patch, before }, { now = () => new Date().toISOString() } = {}) {
  const at = now();
  const c = ops.findIndex((op) => op.id === id && op.type === 'create');
  if (c >= 0) {
    // A new assignee goes as an edit after the insert, so the server logs
    // an assignment (the "Assigned to you" email reads that log).
    // The insert then carries no assignee (not even one copied by
    // Duplicate), so the wrong person is never assigned in between.
    const { assignee_id: assignee, ...rest } = patch;
    let next = [...ops];
    const row = { ...ops[c].row, ...rest };
    if ('assignee_id' in patch) delete row.assignee_id;
    if (Object.keys(rest).length || 'assignee_id' in patch) {
      // A new opId: a send already under way with the older copy never
      // counts this one as sent.
      next[c] = { ...ops[c], opId: newOpId(), row };
    }
    if ('assignee_id' in patch) {
      const u = next.findIndex((op) => op.id === id && op.type === 'update');
      if (u >= 0) next[u] = { ...next[u], opId: newOpId(), patch: { ...next[u].patch, assignee_id: assignee }, queuedAt: at };
      else {
        next = [...next, {
          opId: newOpId(), type: 'update', id, patch: { assignee_id: assignee },
          base: { assignee_id: null }, baseUpdatedAt: null, queuedAt: at,
        }];
      }
    }
    return next;
  }
  const i = ops.findIndex((op) => op.id === id);
  if (i >= 0) {
    const cur = ops[i];
    const base = { ...cur.base };
    for (const f of Object.keys(patch)) if (!(f in base)) base[f] = before?.[f] ?? null;
    const next = [...ops];
    next[i] = { ...cur, opId: newOpId(), patch: { ...cur.patch, ...patch }, base, queuedAt: at };
    return next;
  }
  const base = {};
  for (const f of Object.keys(patch)) base[f] = before?.[f] ?? null;
  return [...ops, { opId: newOpId(), type: 'update', id, patch: { ...patch }, base, baseUpdatedAt: before?.updated_at || null, queuedAt: at }];
}

/** Adds a comment written with no signal (KAL-1018). `id` is the comment's own, made here. */
export function queueComment(ops, { id, itemId, body, authorId }, { now = () => new Date().toISOString() } = {}) {
  return [...ops, { opId: newOpId(), type: 'comment', id, itemId, body, authorId, queuedAt: now() }];
}

/** An item's comments still waiting on this device, as its thread shows them. */
export function waitingComments(ops, itemId) {
  return (ops || []).filter((op) => op.type === 'comment' && op.itemId === itemId)
    .map((op) => ({ id: op.id, author_id: op.authorId, body: op.body, created_at: op.queuedAt, waiting: true }));
}

/** The server's list with this device's waiting work laid over it. */
export function applyOutbox(rows, ops) {
  const list = Array.isArray(rows) ? rows.filter(Boolean) : [];
  const byId = new Map(list.map((r) => [r.id, r]));
  const added = [];
  for (const op of ops || []) {
    if (op.type === 'create') {
      if (byId.has(op.id)) byId.set(op.id, { ...byId.get(op.id), ...op.row, number: byId.get(op.id).number });
      else {
        added.push(op.id);
        byId.set(op.id, { number: 0, archived_at: null, created_at: op.queuedAt, updated_at: op.queuedAt, tags: [], links: [], description: '', status: 'draft', assignee_id: null, due_date: null, ...op.row });
      }
    } else if (byId.has(op.id)) {
      byId.set(op.id, { ...byId.get(op.id), ...op.patch });
    }
  }
  return [...added.reverse(), ...list.map((r) => r.id)].map((id) => byId.get(id));
}

function insertRow(row) {
  const out = {};
  for (const f of INSERT_FIELDS) if (row[f] !== undefined) out[f] = row[f];
  return out;
}

async function run(promiseLike) {
  try {
    const res = await promiseLike;
    return { data: res?.data ?? null, error: res?.error ?? null };
  } catch (error) {
    return { data: null, error };
  }
}

/**
 * Sends the waiting work in order. Stops at the first save that fails for
 * want of a signal and keeps it and everything after it. A "no" counts only
 * while there is a sign-in: with it gone the server answers a stranger, to
 * whom every item is "not there" (KAL-1052).
 *
 * Returns { remaining, sent: [{ op, item, written? }], conflicts: [{ op, item, fields: [{ field, mine, theirs }], written }],
 * refused: [{ op, error }], waiting }.
 */
export async function flushOutbox({ client, ops, columns, online }) {
  const out = { remaining: [], sent: [], conflicts: [], refused: [], waiting: false };
  const list = [...(ops || [])];
  const wait = (error) => isWaitForSignalError(error, online === undefined ? {} : { online });
  const signInGone = async () => {
    const answer = await client.auth?.getSession?.();
    return Boolean(answer) && !answer.data?.session;
  };
  if (list.length && await signInGone()) { out.waiting = true; out.remaining = list; return out; }
  for (let i = 0; i < list.length; i += 1) {
    const op = list[i];
    if (op.type === 'create') {
      const ins = await run(client.from('project_items').insert(insertRow(op.row)).select(columns).single());
      if (!ins.error) { out.sent.push({ op, item: ins.data }); continue; }
      if (wait(ins.error)) { out.waiting = true; out.remaining = list.slice(i); return out; }
      if (String(ins.error.code) === '23505') {
        // Sent before, but its answer was lost: the server has it already.
        const got = await run(client.from('project_items').select(columns).eq('id', op.id).maybeSingle());
        if (got.error && wait(got.error)) { out.waiting = true; out.remaining = list.slice(i); return out; }
        if (got.data) { out.sent.push({ op, item: got.data }); continue; }
      }
      if (await signInGone()) { out.waiting = true; out.remaining = list.slice(i); return out; }
      out.refused.push({ op, error: ins.error });
      continue;
    }
    if (op.type === 'comment') {
      const ins = await run(client.from('project_item_comments').insert({ id: op.id, item_id: op.itemId, body: op.body }));
      // 23505: sent before, but its answer was lost.
      if (!ins.error || String(ins.error.code) === '23505') { out.sent.push({ op }); continue; }
      if (wait(ins.error) || await signInGone()) { out.waiting = true; out.remaining = list.slice(i); return out; }
      out.refused.push({ op, error: ins.error });
      continue;
    }
    // An edit: read the server's row to see what changed while away.
    const got = await run(client.from('project_items').select(columns).eq('id', op.id).maybeSingle());
    if (got.error) {
      if (wait(got.error)) { out.waiting = true; out.remaining = list.slice(i); return out; }
      if (await signInGone()) { out.waiting = true; out.remaining = list.slice(i); return out; }
      out.refused.push({ op, error: got.error });
      continue;
    }
    if (!got.data) {
      if (await signInGone()) { out.waiting = true; out.remaining = list.slice(i); return out; }
      out.refused.push({ op, error: { message: 'It was deleted, or you no longer have access to it.' } });
      continue;
    }
    const server = got.data;
    const clean = {};
    const clashes = [];
    for (const [field, mine] of Object.entries(op.patch || {})) {
      const theirs = server[field];
      if (sameValue(theirs, mine)) continue;
      if (sameValue(theirs, op.base?.[field])) clean[field] = mine;
      else clashes.push({ field, mine, theirs });
    }
    let item = server;
    if (Object.keys(clean).length) {
      const upd = await run(client.from('project_items').update(clean).eq('id', op.id).select(columns).single());
      if (upd.error) {
        if (wait(upd.error)) { out.waiting = true; out.remaining = list.slice(i); return out; }
        if (await signInGone()) { out.waiting = true; out.remaining = list.slice(i); return out; }
        out.refused.push({ op, error: upd.error });
        continue;
      }
      item = upd.data;
    }
    // written: the fields this send changed on the server.
    const written = Object.keys(clean);
    if (clashes.length) out.conflicts.push({ op, item, fields: clashes, written });
    else out.sent.push({ op, item, written });
  }
  return out;
}

/**
 * The queue after a send: `ops` is the queue as saved now (it may have taken
 * new work while the send was under way). Whatever the send finished goes;
 * a new item that reached the server while it took more edits keeps those
 * edits as a plain edit of the server's row.
 */
export function settleOutbox(ops, result) {
  const done = new Set([...result.sent, ...result.conflicts, ...result.refused].map((x) => x.op.opId));
  const created = new Map(result.sent.filter((x) => x.op.type === 'create' && x.item).map((x) => [x.op.id, x.item]));
  // What this device knows it put on the server, per item: an edit that came
  // in while the send was under way builds on that, not on the value before
  // the send. Only this device's own writes count, never a whole row an edit
  // brought back: that row can already carry someone else's change, and
  // taking it as the base would overwrite theirs with no clash.
  //   An item this send inserted was this device's alone until then (its
  // insert may even have landed on an earlier try whose answer was lost), so
  // every field starts from the row the insert gave back; an edit sent after
  // it in the same send adds only the fields it wrote.
  const known = new Map();
  for (const [id, item] of created) known.set(id, { row: { ...item }, all: true });
  for (const x of [...result.sent, ...result.conflicts]) {
    if (!x.item || x.op.type !== 'update') continue;
    const cur = known.get(x.op.id) || { row: {}, all: false };
    for (const f of x.written || []) cur.row[f] = x.item[f];
    known.set(x.op.id, cur);
  }
  const next = [];
  for (const op of ops || []) {
    if (done.has(op.opId)) continue;
    if (op.type === 'update' && known.has(op.id)) {
      const { row, all } = known.get(op.id);
      const base = { ...op.base };
      for (const f of Object.keys(op.patch || {})) if (all || f in row) base[f] = row[f] ?? null;
      next.push({ ...op, base });
      continue;
    }
    const item = op.type === 'create' && created.has(op.id) ? known.get(op.id).row : null;
    if (!item) { next.push(op); continue; }
    const patch = {};
    const base = {};
    for (const [f, v] of Object.entries(op.row || {})) {
      if (f === 'id' || f === 'project_id' || f === 'kind' || f === 'created_by') continue;
      if (!sameValue(item[f], v)) { patch[f] = v; base[f] = item[f] ?? null; }
    }
    if (Object.keys(patch).length) {
      next.push({ opId: op.opId, type: 'update', id: op.id, patch, base, baseUpdatedAt: item.updated_at || null, queuedAt: op.queuedAt });
    }
  }
  return next;
}

/** The server's saved list with what a send brought back in it. */
export function mergeSentRows(rows, result) {
  if (!Array.isArray(rows)) return rows;
  const fresh = new Map([...result.sent, ...result.conflicts].filter((x) => x.item).map((x) => [x.item.id, x.item]));
  if (!fresh.size) return rows;
  const have = new Set(rows.map((r) => r.id));
  const added = [...fresh.values()].filter((r) => !have.has(r.id));
  return [...added, ...rows.map((r) => fresh.get(r.id) || r)];
}

const FIELD_WORDS = {
  title: 'summary',
  description: 'description',
  status: 'status',
  assignee_id: 'assignee',
  due_date: 'due date',
  tags: 'tags',
  links: 'linked documents',
};

function valueWords(field, value, { kind, memberName }) {
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return 'nothing';
  if (field === 'status') return (statusesFor(kind).find((s) => s.key === value)?.label) || String(value);
  if (field === 'assignee_id') return (memberName && memberName(value)) || 'a teammate';
  if (field === 'tags') return value.join(', ');
  if (field === 'links') return `${value.length} document${value.length === 1 ? '' : 's'}`;
  const text = String(value);
  return `"${text.length > 80 ? `${text.slice(0, 79)}…` : text}"`;
}

/** The toast for one clash: whose value stayed and what "Keep mine" puts back. */
export function clashToastText(conflict, clash, { memberName } = {}) {
  const item = conflict.item || {};
  const kind = item.kind || conflict.op?.row?.kind || 'issue';
  const words = FIELD_WORDS[clash.field] || clash.field;
  return `Someone else changed the ${words} of ${itemCode(kind, item.number)} while you were offline. `
    + `Theirs is kept: ${valueWords(clash.field, clash.theirs, { kind, memberName })}. `
    + `Yours was ${valueWords(clash.field, clash.mine, { kind, memberName })}.`;
}

/** Online: a save that replaced text which arrived while this person typed. */
export function typedOverToastText(item, field, theirs) {
  return `The ${FIELD_WORDS[field] || field} of ${itemCode(item?.kind || 'issue', item?.number)} changed on another screen while you typed. `
    + `Yours is saved. The other one was ${valueWords(field, theirs, {})}.`;
}
