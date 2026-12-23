// The database's "this row changed" notes, for tests (KAL-985,
// supabase/migrations/*_kal_985_row_notes.sql). A note carries a row's keys,
// never its content.
export const rowNote = (table, op, rows) => ({ payload: { table, op, rows: [].concat(rows) } });

export const logRowNote = (row) => rowNote('annotation_updates', 'INSERT', {
  seq: row.seq, client_id: row.client_id, client_seq: row.client_seq,
});

export const afterReads = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A stand-in for supabase-js with channels a test can fire and tables whose
 * rows are read by id. `channels` are all ever opened, `removed` those closed.
 */
export function fakeNotesClient({ tables = {} } = {}) {
  const channels = [];
  const removed = [];
  const reads = [];
  return {
    channels,
    removed,
    reads,
    tables,
    failReads: null,
    channel(topic, options) {
      const channel = {
        topic,
        options,
        handler: null,
        status: null,
        on(type, filter, callback) { this.type = type; this.filter = filter; this.handler = callback; return this; },
        subscribe(callback) { this.status = callback; return this; },
        note(table, op, rows) { this.handler(rowNote(table, op, rows)); },
      };
      channels.push(channel);
      return channel;
    },
    removeChannel(channel) { removed.push(channel); return Promise.resolve('ok'); },
    from(table) {
      const read = { table, columns: null, ids: [] };
      return {
        select(columns) { read.columns = columns; return this; },
        in(_column, ids) { read.ids = ids; return this; },
        then: (resolve, reject) => {
          reads.push(read);
          const error = this.failReads;
          const data = error ? null : (tables[table] || []).filter((row) => read.ids.includes(row.id));
          return Promise.resolve({ data, error }).then(resolve, reject);
        },
      };
    },
  };
}
