// src/services/rowNotes.js
//
// "This row changed", told by the database (KAL-985).
//
// Screens used to listen through Realtime `postgres_changes`. While even one
// person listens that way, Realtime asks the database for changes twice a
// second, whether or not anything changed. Now each table posts a short note
// on a PRIVATE Broadcast topic (supabase/migrations/*_kal_985_row_notes.sql):
//
//   rows:document:<id>   rows:project:<id>   rows:user:<id>
//
// A note is { table, op, rows } and its rows carry keys, not content. The
// screen reads the changed row itself, so the table's own rules still decide
// who sees it. Nothing on the client sends here.
//
// One channel per topic and client, shared by every listener on this page: a
// join makes the database check the topic's rules, so five listeners on one
// document must not cost five joins.

export const ROW_NOTES_EVENT = 'rows';

// A refused join is asked again, ever more slowly: access may come back, or
// the sign-in may only just have landed.
const REFUSED_RETRY_MS = 2_000;
const REFUSED_RETRY_MAX_MS = 10 * 60_000;
const READ_GATHER_MS = 60;
const READ_CHUNK = 100;
const READ_RETRY_MS = [1_000, 4_000];

const registries = new WeakMap(); // client -> Map(topic -> entry)

// Signed out elsewhere (a changed password), every ask is refused and the next
// one waits up to ten minutes. A new sign-in ends that wait: without this the
// document said "Saving" for as long, with all of it saved.
function askAgainOnSignIn(client, byTopic) {
  let token = null;
  client.auth?.onAuthStateChange?.((event, session) => {
    if (event === 'SIGNED_OUT') { token = null; return; }
    const next = session?.access_token;
    if (!next || next === token) return; // a tab that comes back says SIGNED_IN too
    token = next;
    // Not inside the call: Realtime reads the same sign-in, which is held here.
    setTimeout(async () => {
      // An ask still on its way went out as the old sign-in: refused, it waits the short time.
      for (const entry of byTopic.values()) entry.refusals = 0;
      const refused = [...byTopic].filter(([, entry]) => entry.retryTimer);
      if (!refused.length) return;
      try { await client.realtime?.setAuth?.(); } catch { /* the join says so */ }
      for (const [topic, entry] of refused) {
        if (!entry.retryTimer) continue;
        clearTimeout(entry.retryTimer);
        entry.retryTimer = null;
        try { join(client, topic, entry, true); } catch (error) {
          leave(client, entry);
          console.warn('[rowNotes] could not join', error?.message);
        }
      }
    }, 0);
  });
}

// A join takes a second or two; after this long the notes are not coming.
const BEHIND_AFTER_MS = 8_000;

export function rowNotesTopic(scope, id) {
  return `rows:${scope}:${id}`;
}

export const isRefused = (error) => /unauthori|permission|forbidden|denied|not allowed/i
  .test(String(error?.message || error || ''));

function eachListener(entry, call) {
  return Promise.all([...entry.listeners].map(async (listener) => {
    try { await call(listener); } catch (error) {
      console.warn('[rowNotes] a listener threw', error?.message);
    }
  }));
}

function leave(client, entry) {
  const { channel } = entry;
  entry.channel = null;
  entry.joined = false;
  if (!channel) return;
  entry.leaving = Promise.resolve()
    .then(() => client.removeChannel?.(channel))
    .catch(() => {})
    .finally(() => { entry.leaving = null; });
}

function join(client, topic, entry, asked = false) {
  if (entry.channel || !entry.listeners.size) return;
  // supabase.channel(topic) hands back the channel that is still leaving.
  if (entry.leaving) {
    void entry.leaving.then(() => join(client, topic, entry));
    return;
  }
  // A page that has just loaded can get here before Realtime has read the saved
  // sign-in. That join goes out as a stranger's, is refused after seconds, and
  // the document shows "Sync error" until the next ask.
  const { realtime } = client;
  if (!asked && realtime && !realtime.accessTokenValue && typeof realtime.setAuth === 'function') {
    entry.asking ||= Promise.resolve()
      .then(() => realtime.setAuth())
      .catch(() => {})
      .then(() => { entry.asking = null; join(client, topic, entry, true); })
      .catch((error) => { leave(client, entry); console.warn('[rowNotes] could not join', error?.message); });
    return;
  }
  const channel = client.channel(topic, {
    config: { private: true, broadcast: { self: false, ack: false } },
  });
  entry.channel = channel;
  channel.on('broadcast', { event: ROW_NOTES_EVENT }, (message) => {
    const note = message?.payload;
    if (entry.channel !== channel || !note?.table || !Array.isArray(note.rows)) return;
    eachListener(entry, (listener) => {
      if (listener.tables.includes(note.table)) listener.onNote?.(note);
    });
  });
  channel.subscribe((status, error) => {
    if (entry.channel !== channel) return;
    entry.joined = status === 'SUBSCRIBED';
    entry.downSince = entry.joined ? null : (entry.downSince ?? Date.now());
    if (entry.joined) entry.refusals = 0;
    const told = eachListener(entry, (listener) => {
      listener.told = true;
      return listener.onStatus?.(status, error);
    });
    // CLOSED here is the server's own: it shuts a topic when the sign-in behind
    // it ends, and Realtime never opens that channel again.
    if (status === 'CLOSED' || (status === 'CHANNEL_ERROR' && isRefused(error))) {
      // Realtime would ask again within seconds, each time at the database's cost.
      leave(client, entry);
      const wait = Math.min(REFUSED_RETRY_MAX_MS, REFUSED_RETRY_MS * (4 ** entry.refusals));
      entry.refusals += 1;
      entry.retryTimer = setTimeout(() => {
        entry.retryTimer = null;
        join(client, topic, entry);
      }, wait);
    }
    return told;
  });
}

/**
 * Hear every note about `tables` on one topic. `onStatus` gets the channel's
 * status, as `channel.subscribe` gives it; a listener that comes to a channel
 * already joined is told SUBSCRIBED too. Returns a stop function, with
 * `behind()`: notes have not come for a while, though nobody refused them (a
 * company network that shuts live updates), so the caller should read by itself.
 */
export function listenToRowNotes(client, { scope, id, tables, onNote, onStatus } = {}) {
  if (!scope || !id || !tables?.length || typeof client?.channel !== 'function') return () => {};
  let byTopic = registries.get(client);
  if (!byTopic) {
    byTopic = new Map();
    registries.set(client, byTopic);
    askAgainOnSignIn(client, byTopic);
  }
  const topic = rowNotesTopic(scope, id);
  let entry = byTopic.get(topic);
  if (!entry) {
    entry = { listeners: new Set(), channel: null, joined: false, downSince: Date.now(), leaving: null, refusals: 0, retryTimer: null, closeTimer: null };
    byTopic.set(topic, entry);
  }
  clearTimeout(entry.closeTimer);
  const listener = { tables, onNote, onStatus, told: false };
  entry.listeners.add(listener);
  if (entry.joined) {
    queueMicrotask(() => {
      if (listener.told || !entry.joined || !entry.listeners.has(listener)) return;
      listener.told = true;
      listener.onStatus?.('SUBSCRIBED');
    });
  } else if (!entry.retryTimer) {
    try { join(client, topic, entry); } catch (error) {
      entry.listeners.delete(listener);
      leave(client, entry);
      throw error;
    }
  }
  const stop = () => {
    if (!entry.listeners.delete(listener) || entry.listeners.size) return;
    // Not at once: a screen that swaps one listener for another keeps the channel.
    entry.closeTimer = setTimeout(() => {
      clearTimeout(entry.retryTimer);
      entry.retryTimer = null;
      leave(client, entry);
      void Promise.resolve(entry.leaving).then(() => {
        if (!entry.listeners.size && byTopic.get(topic) === entry) byTopic.delete(topic);
      });
    }, 0);
  };
  stop.behind = () => !entry.joined && !entry.refusals && Date.now() - (entry.downSince ?? Date.now()) > BEHIND_AFTER_MS;
  return stop;
}

/**
 * The same, with the changed rows read for you. `onChange(table, payload)`
 * gets { eventType, new, old }, the shape `postgres_changes` gave.
 *
 * `tables` maps a table to the columns to read by `id` ('*' for all), or to
 * null when its notes carry the whole row. Notes that arrive together are read
 * in one call, so an import of 200 rows costs two. A row this person may not
 * see, or that is gone again, comes back as nothing and is left out.
 */
export function listenToRows(client, { scope, id, tables, onChange, onStatus, gatherMs = READ_GATHER_MS } = {}) {
  let stopped = false;
  const timers = new Set();
  const later = (run, ms) => {
    const timer = setTimeout(() => { timers.delete(timer); if (!stopped) run(); }, ms);
    timers.add(timer);
  };
  const waiting = new Map(); // table -> Map(row id -> eventType)
  // The latest note per row wins: a read that a delete, or a newer change,
  // overtook is not shown.
  const latest = new Map(); // `${table} ${row id}` -> number
  let count = 0;

  const read = async (table, wanted, attempt = 0) => {
    const { data, error } = await Promise.resolve(
      client.from(table).select(tables[table]).in('id', [...wanted.keys()]),
    ).catch((failure) => ({ data: null, error: failure }));
    if (stopped) return;
    if (error) {
      if (attempt < READ_RETRY_MS.length) later(() => { void read(table, wanted, attempt + 1); }, READ_RETRY_MS[attempt]);
      else console.warn(`[rowNotes] could not read changed rows of ${table}`, error?.message);
      return;
    }
    for (const row of data || []) {
      const note = wanted.get(row.id);
      if (note && latest.get(`${table} ${row.id}`) === note.n) {
        onChange?.(table, { eventType: note.eventType, new: row, old: {} });
      }
    }
    for (const [rowId, note] of wanted) {
      const key = `${table} ${rowId}`;
      if (latest.get(key) === note.n) latest.delete(key);
    }
  };

  const stop = listenToRowNotes(client, {
    scope,
    id,
    tables: Object.keys(tables || {}),
    onStatus,
    onNote: ({ table, op, rows }) => {
      for (const row of rows) {
        const key = `${table} ${row.id}`;
        if (op === 'DELETE') {
          latest.delete(key);
          waiting.get(table)?.delete(row.id);
          onChange?.(table, { eventType: op, new: {}, old: row });
        } else if (!tables[table]) {
          onChange?.(table, { eventType: op, new: row, old: {} });
        } else {
          let ids = waiting.get(table);
          if (!ids) {
            ids = new Map();
            waiting.set(table, ids);
            later(() => {
              waiting.delete(table);
              const all = [...ids];
              for (let at = 0; at < all.length; at += READ_CHUNK) void read(table, new Map(all.slice(at, at + READ_CHUNK)));
            }, gatherMs);
          }
          count += 1;
          latest.set(key, count);
          // Still new to this screen if it was made and changed at once.
          ids.set(row.id, { n: count, eventType: ids.get(row.id)?.eventType === 'INSERT' ? 'INSERT' : op });
        }
      }
    },
  });
  const stopAll = () => {
    stopped = true;
    for (const timer of timers) clearTimeout(timer);
    stop();
  };
  stopAll.behind = stop.behind;
  return stopAll;
}
